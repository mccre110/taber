import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { compareRuns } from './compare';
import { grid, PARAMS, parseOverrides, parseRange } from './params';
import { RESULTS } from './paths';
import type { Embeddings } from './production';
import { compareReport, runReport, sweepReport } from './report';
import {
  gitRef,
  MODES,
  modeOptions,
  runAll,
  startJob,
  workingTree,
  type Mode,
  type RunOptions,
  type RunResult,
} from './run';
import { STAGES, type Stage } from './speed';
import { runSweep } from './sweep';

const HELP = `Usage:
  npm run bench                          quick run with recorded MiniLM vectors
  npm run bench:full                     full run with the real MiniLM model
  npm run bench:compare -- --base main   compare the working tree with a git ref
  npm run bench:compare -- --base <file.json>
  npm run bench:sweep                    vary each parameter on its own

Options:
  --mode smoke|quick|full       sizes, rounds, and time per stage
  --embeddings recorded|minilm  saved vectors, or the real model
  --sizes 10,250,500x5,100+long tab counts, tabs x windows, one long title
  --stages cluster,cycle-warm   stages to time
  --rounds 5                    processes per timing
  --ref <git ref>               measure this ref instead of the working tree
  --set threshold=0.35          override a constant (repeatable)
  --save <name>                 write bench/results/<name>.json and .md
  --cpu-profile                 run: also write a .cpuprofile for one round
  --min-effect 10               compare: smallest change to call, in percent
  --param threshold=0.2:0.5:0.05  sweep: range or list. Repeat for a grid

Parameters: ${Object.keys(PARAMS).join(', ')}
Any other numeric constant works as file.CONSTANT, for example
similarity.DEFAULT_CONFIG.temporalWindow.`;

const { values: flags, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    base: { type: 'string' },
    'cpu-profile': { type: 'boolean' },
    embeddings: { type: 'string' },
    help: { type: 'boolean' },
    'min-effect': { type: 'string' },
    mode: { type: 'string' },
    param: { type: 'string', multiple: true },
    ref: { type: 'string' },
    rounds: { type: 'string' },
    save: { type: 'string' },
    set: { type: 'string', multiple: true },
    sizes: { type: 'string' },
    stages: { type: 'string' },
  },
});

const progress = (text: string) => process.stderr.write(`${text}\n`);

function oneOf<T extends string>(
  name: string,
  value: string,
  allowed: readonly T[]
): T {
  if (!allowed.includes(value as T)) {
    throw new Error(`--${name} must be one of ${allowed.join(', ')}.`);
  }
  return value as T;
}

function positive(name: string, value: string): number {
  const number = Number(value);
  if (!(number > 0)) throw new Error(`--${name} must be a positive number.`);
  return number;
}

function applyFlags(options: RunOptions): RunOptions {
  return {
    ...options,
    embeddings: flags.embeddings
      ? oneOf<Embeddings>('embeddings', flags.embeddings, [
          'recorded',
          'minilm',
        ])
      : options.embeddings,
    rounds: flags.rounds
      ? Math.ceil(positive('rounds', flags.rounds))
      : options.rounds,
    speed: {
      ...options.speed,
      sizes: flags.sizes?.split(',') ?? options.speed.sizes,
      stages:
        flags.stages
          ?.split(',')
          .map((stage) =>
            oneOf('stages', stage, Object.keys(STAGES) as Stage[])
          ) ?? options.speed.stages,
    },
  };
}

const mode = (): Mode => oneOf('mode', flags.mode ?? 'quick', MODES);

function chosenSource() {
  const overrides = parseOverrides(flags.set ?? []);
  return flags.ref ? gitRef(flags.ref, overrides) : workingTree(overrides);
}

function save(defaultName: string, data: unknown, report: string): void {
  const name = flags.save ?? defaultName;
  mkdirSync(RESULTS, { recursive: true });
  const file = path.join(RESULTS, name);
  writeFileSync(`${file}.json`, `${JSON.stringify(data)}\n`);
  writeFileSync(`${file}.md`, report);
  console.log(report);
  progress(`Saved ${path.relative(process.cwd(), file)}.json and .md`);
}

async function run(): Promise<void> {
  const options = applyFlags(modeOptions(mode()));
  const source = chosenSource();
  const [result] = await runAll([source], options, progress);
  if (flags['cpu-profile']) {
    progress('Profiling one round');
    mkdirSync(RESULTS, { recursive: true });
    await startJob(
      source,
      {
        embeddings: options.embeddings,
        splits: [],
        stability: false,
        speed: options.speed,
      },
      { cpuProfile: true }
    );
  }
  save('latest', result, runReport(result));
}

async function compare(): Promise<void> {
  if (!flags.base) throw new Error('Pass --base with a git ref or .json file.');
  const minEffect = positive('min-effect', flags['min-effect'] ?? '10') / 100;
  const head = chosenSource();

  let results: RunResult[];
  const saved = flags.base.endsWith('.json');
  if (saved) {
    if (!existsSync(flags.base)) throw new Error(`No file ${flags.base}.`);
    const fixed = ['mode', 'embeddings', 'sizes', 'stages', 'rounds'] as const;
    const extra = fixed.filter((name) => flags[name] !== undefined);
    if (extra.length > 0) {
      throw new Error(
        `A saved baseline sets --${extra.join(', --')} itself. Leave it out.`
      );
    }
    const base = JSON.parse(readFileSync(flags.base, 'utf8')) as RunResult;
    // The same settings as the baseline, or the timings would not compare.
    results = [base, ...(await runAll([head], base.options, progress))];
  } else {
    const defaults = modeOptions(mode());
    results = await runAll(
      [gitRef(flags.base), head],
      applyFlags({ ...defaults, rounds: Math.max(5, defaults.rounds) }),
      progress
    );
  }
  const [base, measured] = results;
  const judging = { paired: !saved, minEffect };
  let comparison = compareRuns(base, measured, judging);
  const changed = [...comparison.slower, ...comparison.faster];
  if (changed.length > 0) {
    progress(`Measuring ${changed.length} changed timings again`);
    const options: RunOptions = {
      ...base.options,
      splits: [],
      speed: {
        ...base.options.speed,
        sizes: [...new Set(changed.map(({ size }) => size))],
        stages: [...new Set(changed.map(({ stage }) => stage))],
      },
    };
    const again = saved
      ? [base, ...(await runAll([head], options, progress))]
      : await runAll([gitRef(flags.base), head], options, progress);
    comparison = compareRuns(base, measured, judging, {
      base: again[0],
      head: again[1],
    });
  }
  save(
    'compare',
    { base, head: measured, comparison },
    compareReport(base, measured, comparison)
  );
  if (comparison.regression) process.exitCode = 1;
}

async function sweep(): Promise<void> {
  const combinations = flags.param
    ? grid(flags.param.map(parseRange))
    : // One at a time shows what each parameter does without a huge grid.
      Object.entries(PARAMS).flatMap(([name, { values }]) =>
        grid([{ name, values }])
      );
  const result = await runSweep(
    chosenSource(),
    combinations,
    {
      embeddings: flags.embeddings
        ? oneOf<Embeddings>('embeddings', flags.embeddings, [
            'recorded',
            'minilm',
          ])
        : 'recorded',
      size: flags.sizes ?? '100',
      rounds: Math.ceil(positive('rounds', flags.rounds ?? '2')),
    },
    progress
  );
  save('sweep', result, sweepReport(result));
}

const commands: Record<string, () => Promise<void>> = { run, compare, sweep };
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
