import { execFileSync, fork } from 'node:child_process';
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Split } from './fixtures';
import type { Job, JobResult } from './job';
import { REF_CACHE, REPO, RESULTS } from './paths';
import type { Overrides } from './params';
import type { Embeddings } from './production';
import type { ScenarioResult } from './quality';
import {
  STAGES,
  type SpeedOptions,
  type SpeedResult,
  type Stage,
} from './speed';

export interface RunOptions {
  embeddings: Embeddings;
  /** Separate processes that repeat every timing. */
  rounds: number;
  splits: Split[];
  stability: boolean;
  speed: SpeedOptions;
}

export const MODES = ['smoke', 'quick', 'full'] as const;
export type Mode = (typeof MODES)[number];

const ALL_STAGES = Object.keys(STAGES) as Stage[];

export function modeOptions(mode: Mode): RunOptions {
  const shared = {
    splits: ['tune', 'heldout'] as Split[],
    stability: true,
  };
  if (mode === 'smoke') {
    return {
      ...shared,
      embeddings: 'recorded',
      rounds: 1,
      speed: {
        sizes: ['10', '25'],
        stages: ALL_STAGES,
        budgetMs: 10,
        minSamples: 3,
      },
    };
  }
  if (mode === 'quick') {
    return {
      ...shared,
      embeddings: 'recorded',
      rounds: 3,
      speed: {
        sizes: ['10', '50', '100', '250'],
        stages: ALL_STAGES,
        budgetMs: 150,
        minSamples: 5,
      },
    };
  }
  return {
    ...shared,
    embeddings: 'minilm',
    rounds: 5,
    speed: {
      sizes: ['10', '50', '100', '250', '500x5', '100+long'],
      stages: ALL_STAGES,
      budgetMs: 400,
      minSamples: 5,
    },
  };
}

export interface Machine {
  cpu: string;
  cores: number;
  memoryGb: number;
  platform: string;
  node: string;
}

export interface Source {
  /** What was asked for: a git ref, or the working tree. */
  name: string;
  commit: string;
  /** Uncommitted changes in src/background. */
  modified: boolean;
  root: string;
  overrides: Overrides;
}

export interface RunResult {
  schema: 1;
  createdAt: string;
  source: Omit<Source, 'root'>;
  machine: Machine;
  options: RunOptions;
  fixtures: string;
  rounds: SpeedResult[];
  quality: Partial<Record<Split, ScenarioResult[]>>;
}

export function describeMachine(): Machine {
  const cpus = os.cpus();
  return {
    cpu: cpus[0]?.model.trim() ?? 'unknown',
    cores: cpus.length,
    memoryGb: Math.round(os.totalmem() / 2 ** 30),
    platform: `${os.platform()} ${os.arch()}`,
    node: process.version,
  };
}

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: REPO, encoding: 'utf8' }).trim();

export function workingTree(overrides: Overrides = {}): Source {
  return {
    name: 'working tree',
    commit: git('rev-parse', 'HEAD'),
    modified: git('status', '--porcelain', '--', 'src/background') !== '',
    root: REPO,
    overrides,
  };
}

/** Unpacks src/ from a git ref. Packages come from the current install. */
export function gitRef(ref: string, overrides: Overrides = {}): Source {
  let commit: string;
  try {
    commit = git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
  } catch {
    throw new Error(`"${ref}" is not a git ref here, or a .json result.`);
  }
  const root = path.join(REF_CACHE, commit);
  if (!existsSync(root)) {
    const partial = `${root}.partial`;
    rmSync(partial, { recursive: true, force: true });
    mkdirSync(partial, { recursive: true });
    const archive = execFileSync('git', ['archive', commit, 'src'], {
      cwd: REPO,
      maxBuffer: 2 ** 30,
    });
    execFileSync('tar', ['-x', '-C', partial], { input: archive });
    renameSync(partial, root);
  }
  return { name: ref, commit, modified: false, root, overrides };
}

export function startJob(
  source: Source,
  job: Omit<Job, 'root'>,
  options: { cpuProfile?: boolean } = {}
): Promise<JobResult> {
  return new Promise((resolve, reject) => {
    const child = fork(path.join(import.meta.dirname, 'job.ts'), {
      cwd: REPO,
      env: {
        ...process.env,
        TABER_BENCH_ROOT: source.root,
        TABER_BENCH_SET: JSON.stringify(source.overrides),
      },
      execArgv: [
        '--expose-gc',
        '--enable-source-maps',
        '--import',
        path.join(import.meta.dirname, 'register.mjs'),
        ...(options.cpuProfile
          ? ['--cpu-prof', `--cpu-prof-dir=${RESULTS}`]
          : []),
      ],
    });
    child.once('message', (message: { result?: JobResult; error?: string }) => {
      if (message.result) resolve(message.result);
      else reject(new Error(message.error));
    });
    child.once('error', reject);
    child.once('exit', (code) =>
      reject(new Error(`The benchmark process stopped with code ${code}.`))
    );
    child.send({ ...job, root: source.root } satisfies Job);
  });
}

/**
 * Runs the same benchmark on every source. Sources take turns within a round, in
 * alternating order, so that a slow spell of the machine hits all of them.
 */
export async function runAll(
  sources: Source[],
  options: RunOptions,
  progress: (text: string) => void
): Promise<RunResult[]> {
  const jobs = sources.map(() => [] as JobResult[]);
  for (let round = 0; round < options.rounds; round++) {
    const order = sources.map((_, i) => i);
    if (round % 2 === 1) order.reverse();
    for (const i of order) {
      progress(`Round ${round + 1} of ${options.rounds}: ${sources[i].name}`);
      jobs[i].push(
        await startJob(sources[i], {
          embeddings: options.embeddings,
          // Scores do not vary between rounds.
          splits: round === 0 ? options.splits : [],
          stability: options.stability,
          speed: options.speed,
        })
      );
    }
  }
  return sources.map(({ root: _root, ...source }, i) => ({
    schema: 1,
    createdAt: new Date().toISOString(),
    source,
    machine: describeMachine(),
    options,
    fixtures: jobs[i][0].fixtures,
    rounds: jobs[i].map((job) => job.speed!),
    quality: jobs[i][0].quality,
  }));
}
