// Lets plain Node run the TypeScript in bench/ and src/background/ with no
// build step. Production files are transpiled and nothing else, except for the
// constants that TABER_BENCH_SET overrides.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const ROOT = path.resolve(import.meta.dirname, '..');
const SOURCE_ROOT = path.join(
  process.env.TABER_BENCH_ROOT ?? ROOT,
  'src/background'
);
const TRANSFORMERS_WEB = path.join(
  ROOT,
  'node_modules/@huggingface/transformers/dist/transformers.web.js'
);
const ONNX_CPU = path.join(
  ROOT,
  'node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs'
);
const HAS_MODEL_PAGE = existsSync(
  path.join(SOURCE_ROOT, '../offscreen/main.ts')
);

/** Transpiled code by file. Worker restarts load the same files many times. */
const transpiled = new Map();

/** Maps "utils/keywords" to { "NAME" or "NAME.property": number }. */
const overrides = new Map();
for (const [key, value] of Object.entries(
  JSON.parse(process.env.TABER_BENCH_SET ?? '{}')
)) {
  const dot = key.indexOf('.');
  const file = key.slice(0, dot);
  if (!existsSync(path.join(SOURCE_ROOT, `${file}.ts`))) {
    throw new Error(`Cannot set ${key}: src/background/${file}.ts not found.`);
  }
  overrides.set(file, { ...overrides.get(file), [key.slice(dot + 1)]: value });
}

function findInitializer(source, name) {
  const [constant, ...properties] = name.split('.');
  let node;
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (declaration.name.getText(source) === constant) {
        node = declaration.initializer;
      }
    }
  }
  for (const property of properties) {
    node =
      node && ts.isObjectLiteralExpression(node)
        ? node.properties.find(
            (entry) =>
              ts.isPropertyAssignment(entry) &&
              entry.name.getText(source) === property
          )?.initializer
        : undefined;
  }
  return node;
}

function applyOverrides(filename, code) {
  const file = path
    .relative(SOURCE_ROOT, filename)
    .replaceAll(path.sep, '/')
    .replace(/\.ts$/, '');
  for (const [name, value] of Object.entries(overrides.get(file) ?? {})) {
    const source = ts.createSourceFile(
      filename,
      code,
      ts.ScriptTarget.Latest,
      true
    );
    const node = findInitializer(source, name);
    if (!node || !Number.isFinite(Number(node.getText(source)))) {
      throw new Error(
        `Cannot set ${file}.${name}: it is not a numeric top-level constant.`
      );
    }
    code =
      code.slice(0, node.getStart(source)) + value + code.slice(node.getEnd());
  }
  return code;
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    // The extension bundles the browser build, which runs the same WASM kernels
    // here. Node would otherwise pick a build with native kernels.
    if (specifier === '@huggingface/transformers') {
      return { url: pathToFileURL(TRANSFORMERS_WEB).href, shortCircuit: true };
    }
    // Sources that run the model in a page bundle the CPU-only runtime. Their
    // extension.config.js sets the same alias.
    if (specifier === 'onnxruntime-web/webgpu' && HAS_MODEL_PAGE) {
      return { url: pathToFileURL(ONNX_CPU).href, shortCircuit: true };
    }
    const parent = context.parentURL ? new URL(context.parentURL) : undefined;
    if (/^\.{1,2}\//.test(specifier) && parent?.pathname.endsWith('.ts')) {
      const target = new URL(specifier, parent);
      if (!existsSync(target) || statSync(target).isDirectory()) {
        target.pathname += '.ts';
      }
      // A query such as ?wake=1 on the entry file gives every file below it a
      // fresh copy, as a restarted service worker would have.
      target.search ||= parent.search;
      return { url: target.href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (!url.startsWith('file:') || !new URL(url).pathname.endsWith('.ts')) {
      return nextLoad(url, context);
    }
    const filename = fileURLToPath(url);
    let source = transpiled.get(filename);
    if (source === undefined) {
      source = ts.transpileModule(
        applyOverrides(filename, readFileSync(filename, 'utf8')),
        {
          fileName: filename,
          compilerOptions: {
            target: ts.ScriptTarget.ES2022,
            module: ts.ModuleKind.ESNext,
            inlineSourceMap: true,
          },
        }
      ).outputText;
      transpiled.set(filename, source);
    }
    return { format: 'module', source, shortCircuit: true };
  },
});
