import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function resolveOnnxWasmBundle() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, 'node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs'),
    path.join(
      here,
      'node_modules/@huggingface/transformers/node_modules/onnxruntime-web/dist/ort.wasm.bundle.min.mjs'
    ),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  throw new Error(
    'Could not find ort.wasm.bundle.min.mjs; run npm ci from the repo root'
  );
}

/** @type {import('extension').ConfigFn} */
export default {
  config: (c) => {
    c.resolve = c.resolve || {};
    c.resolve.alias = {
      ...(c.resolve.alias || {}),
      'onnxruntime-web/webgpu': resolveOnnxWasmBundle(),
    };
    return c;
  },
};
