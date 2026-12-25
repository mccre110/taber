// Runs in its own process, so each round and each variant starts with a fresh
// JIT and module state. run.ts starts it.
import { loadFixtures, type Split } from './fixtures';
import { FIXTURES } from './paths';
import { Worker, type Embeddings } from './production';
import { measureQuality, type ScenarioResult } from './quality';
import { measureSpeed, type SpeedOptions, type SpeedResult } from './speed';

export interface Job {
  root: string;
  embeddings: Embeddings;
  splits: Split[];
  stability: boolean;
  speed?: SpeedOptions;
}

export interface JobResult {
  fixtures: string;
  speed?: SpeedResult;
  quality: Partial<Record<Split, ScenarioResult[]>>;
}

async function runJob(job: Job): Promise<JobResult> {
  const fixtures = loadFixtures(FIXTURES);
  const worker = await Worker.start(job.root, job.embeddings);
  const result: JobResult = { fixtures: fixtures.hash, quality: {} };
  if (job.speed) {
    result.speed = await measureSpeed(
      worker,
      job.speed.sizes.map(fixtures.scale),
      job.speed,
      job.embeddings
    );
  }
  for (const split of job.splits) {
    result.quality[split] = await measureQuality(
      worker,
      fixtures[split],
      job.stability
    );
  }
  return result;
}

const reply = (message: object, code: number) =>
  process.send!(message, undefined, undefined, () => process.exit(code));

process.once('message', (job: Job) => {
  runJob(job).then(
    (result) => reply({ result }, 0),
    (error: Error) => reply({ error: error.message }, 1)
  );
});
