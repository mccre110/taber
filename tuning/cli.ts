import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { REPO } from '../bench/paths';
import type { Embeddings } from '../bench/production';
import { table } from '../bench/report';
import { runPipeline, type PipelineResult } from './pipeline';
import { pipelineReport, VERDICTS } from './report';
import {
  BOUNDS,
  editSettings,
  readTuning,
  type SettingName,
  type SettingsChange,
  type Tuning,
} from './settings';
import { benchSuite } from './suite';
import { CASES, type SyntheticCase } from './synthetic';
import { InvalidTotals, parseTotals } from './totals';

const RESULTS = path.join(import.meta.dirname, 'results');

const HELP = `Usage:
  npm run tune -- --totals <file.json>      test settings on real totals
  npm run tune -- --synthetic <case>        the same on made-up totals
  npm run tune:synthetic                    run every synthetic case and check it
  npm run tune:set -- threshold=0.325       write settings under the next version

Options:
  --apply                       write a passing change to the working tree
  --embeddings recorded|minilm  synthetic totals: saved title vectors (default),
                                or the real model. Real totals always use it
  --save <name>                 name of the files in tuning/results/

Synthetic cases:
${Object.entries(CASES)
  .map(([name, { about }]) => `  ${name.padEnd(22)}${about}`)
  .join('\n')}`;

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    apply: { type: 'boolean' },
    embeddings: { type: 'string' },
    help: { type: 'boolean' },
    save: { type: 'string' },
    synthetic: { type: 'string' },
    totals: { type: 'string' },
  },
});

const progress = (text: string) => process.stderr.write(`${text}\n`);
const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

/** Recorded vectors score a little differently, so they decide nothing real. */
function embeddingsFor(synthetic: boolean): Embeddings {
  const value = flags.embeddings ?? (synthetic ? 'recorded' : 'minilm');
  if (value !== 'recorded' && value !== 'minilm') {
    throw new Error('--embeddings must be recorded or minilm.');
  }
  if (value === 'recorded' && !synthetic) {
    throw new Error('Real totals need the real model. Leave out --embeddings.');
  }
  return value;
}

function syntheticCase(name: string): SyntheticCase {
  if (!Object.hasOwn(CASES, name)) {
    throw new Error(
      `No synthetic case "${name}". Use one of ${Object.keys(CASES).join(', ')}.`
    );
  }
  return CASES[name];
}

function readTotals(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    // The parser's own message quotes the file.
    throw new Error(`Cannot read ${file} as JSON.`);
  }
}

/** A diff that `git apply` takes, without touching the working tree. */
function patchFor(files: Map<string, string>): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'taber-tuning-'));
  try {
    for (const [file, text] of files) {
      const old = readFileSync(path.join(REPO, file), 'utf8');
      for (const [side, content] of [
        ['a', old],
        ['b', text],
      ]) {
        const target = path.join(directory, side, file);
        mkdirSync(path.dirname(target), { recursive: true });
        writeFileSync(target, content);
      }
    }
    execFileSync('git', ['diff', '--no-index', '--no-prefix', 'a', 'b'], {
      cwd: directory,
      encoding: 'utf8',
    });
    return '';
  } catch (error) {
    // Exit code 1 means that there are differences.
    const { status, stdout } = error as { status?: number; stdout?: string };
    if (status !== 1 || !stdout) throw error;
    return stdout;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function applyEdits(files: Map<string, string>): void {
  for (const [file, text] of files) {
    writeFileSync(path.join(REPO, file), text);
  }
  progress(`Changed ${[...files.keys()].join(', ')}`);
}

function describeCode(): string {
  const changed = git('status', '--porcelain', '--', 'src') !== '';
  return `${git('rev-parse', '--short', 'HEAD')}${changed ? ' with uncommitted changes in src' : ''}`;
}

async function evaluateTotals(
  input: unknown,
  pretend: SyntheticCase['pretend'] = {}
): Promise<{ result: PipelineResult; report: string }> {
  const file = parseTotals(input);
  const real = readTuning(REPO);
  const current: Tuning = {
    version: pretend.version ?? real.version,
    settings: { ...real.settings, ...pretend.settings },
  };
  const kind = embeddingsFor(file.source === 'synthetic');
  const result = await runPipeline(
    file,
    current,
    benchSuite(kind, pretend.settings ?? {}, progress)
  );
  const pretended = [
    ...(pretend.version ? [`tuning version ${pretend.version}`] : []),
    ...Object.entries(pretend.settings ?? {}).map(
      ([name, value]) =>
        `${name} ${value} instead of ${real.settings[name as SettingName]}`
    ),
  ].join(', ');
  const report = pipelineReport(result, {
    code: describeCode(),
    embeddings:
      kind === 'recorded'
        ? 'recorded from MiniLM'
        : 'the real MiniLM model that Taber ships',
    pretend: pretended,
  });
  return { result, report };
}

function refuseToApply(synthetic: boolean): void {
  if (flags.apply && synthetic) {
    throw new Error(
      'Refused: these totals are synthetic, so they can never change the settings.'
    );
  }
}

async function run(): Promise<void> {
  if ((flags.totals === undefined) === (flags.synthetic === undefined)) {
    throw new Error('Pass either --totals <file.json> or --synthetic <case>.');
  }
  const made = flags.synthetic ? syntheticCase(flags.synthetic) : undefined;
  const input = made ? made.build() : readTotals(flags.totals!);
  const synthetic = parseTotals(input).source === 'synthetic';
  refuseToApply(synthetic);
  if (!synthetic && git('status', '--porcelain', '--untracked-files=no')) {
    throw new Error(
      'Commit or stash your changes first, so that the result belongs to one commit.'
    );
  }

  const { result, report } = await evaluateTotals(input, made?.pretend);
  const name = flags.save ?? flags.synthetic ?? 'latest';
  mkdirSync(RESULTS, { recursive: true });
  const target = path.join(
    RESULTS,
    `${synthetic ? 'SYNTHETIC-' : ''}${path.basename(name)}`
  );
  // An old diff must not look like it came from this run.
  rmSync(`${target}.patch`, { force: true });
  writeFileSync(`${target}.md`, report);
  writeFileSync(`${target}.json`, `${JSON.stringify(result, null, 2)}\n`);
  if (made) {
    writeFileSync(`${target}.totals.json`, `${JSON.stringify(input)}\n`);
  }
  console.log(report);

  if (result.proposal && !synthetic) {
    const edits = editSettings(REPO, result.proposal.change);
    writeFileSync(`${target}.patch`, patchFor(edits));
    if (flags.apply) applyEdits(edits);
  }
  progress(`Saved ${path.relative(process.cwd(), target)}.md`);
}

async function checkSynthetic(): Promise<void> {
  refuseToApply(true);
  if (flags.embeddings) {
    throw new Error('The expected results only hold for recorded vectors.');
  }
  const rows: string[][] = [];
  for (const [name, { build, pretend, expected }] of Object.entries(CASES)) {
    progress(`Case ${name}`);
    let outcome: string;
    let detail: string;
    const input = build();
    try {
      const { result } = await evaluateTotals(input, pretend);
      outcome = result.outcome;
      detail = VERDICTS[result.outcome];
    } catch (error) {
      if (!(error instanceof InvalidTotals)) throw error;
      outcome = 'refused';
      detail = error.message;
    }
    rows.push([
      name,
      expected,
      outcome,
      outcome === expected ? 'yes' : 'NO',
      detail,
    ]);
  }
  console.log(
    [
      '# Synthetic cases',
      '',
      'All of this data is made up.',
      '',
      table(['Case', 'Expected', 'Got', 'As expected', 'Detail'], rows),
      '',
    ].join('\n')
  );
  if (rows.some((row) => row[3] === 'NO')) process.exitCode = 1;
}

async function set(): Promise<void> {
  const change: SettingsChange = Object.fromEntries(
    positionals.slice(1).map((text) => {
      const [name, value] = text.split('=');
      if (!Object.hasOwn(BOUNDS, name) || !value) {
        throw new Error(
          `Expected name=value with one of ${Object.keys(BOUNDS).join(', ')}.`
        );
      }
      return [name, Number(value)];
    })
  );
  if (Object.keys(change).length === 0) {
    throw new Error('Pass at least one setting, such as threshold=0.325.');
  }
  applyEdits(editSettings(REPO, change));
}

const commands: Record<string, () => Promise<void>> = {
  run,
  synthetic: checkSynthetic,
  set,
};
const command = commands[positionals[0] ?? 'run'];
if (flags.help || !command) {
  console.log(HELP);
  process.exitCode = flags.help ? 0 : 1;
} else {
  try {
    await command();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 2;
  }
}
