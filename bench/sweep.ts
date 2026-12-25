import { averageScores } from './compare';
import type { Split } from './fixtures';
import type { Scores } from './metrics';
import { toOverrides } from './params';
import type { Embeddings } from './production';
import { startJob, type Source } from './run';
import { mean, median } from './stats';

export interface SweepPoint {
  /** Parameter values by name. Empty for the current code. */
  settings: Record<string, number>;
  tune: Scores;
  heldout?: Scores;
  cycleMs: number;
  /** No other point scores at least as well in less time. */
  frontier: boolean;
}

export interface SweepResult {
  source: string;
  embeddings: Embeddings;
  size: string;
  rounds: number;
  /** The current code comes first. */
  points: SweepPoint[];
}

/** How many of the best settings to check on the held-out sets. */
const CHECKED = 3;

export function markFrontier(points: SweepPoint[]): void {
  for (const point of points) {
    point.frontier = !points.some(
      (other) =>
        other.tune.bCubedF1 >= point.tune.bCubedF1 &&
        other.cycleMs <= point.cycleMs &&
        (other.tune.bCubedF1 > point.tune.bCubedF1 ||
          other.cycleMs < point.cycleMs)
    );
  }
}

export async function runSweep(
  source: Source,
  combinations: Array<Record<string, number>>,
  options: { embeddings: Embeddings; size: string; rounds: number },
  progress: (text: string) => void
): Promise<SweepResult> {
  const settings = [{}, ...combinations];
  const variants = settings.map((values) => ({
    ...source,
    overrides: { ...source.overrides, ...toOverrides(values) },
  }));
  const scoreSplit = async (i: number, split: Split) => {
    const { quality } = await startJob(variants[i], {
      embeddings: options.embeddings,
      splits: [split],
      stability: false,
    });
    return averageScores(quality[split]!.map(({ scores }) => scores));
  };

  const points: SweepPoint[] = [];
  for (let i = 0; i < variants.length; i++) {
    progress(`Scoring setting ${i + 1} of ${variants.length}`);
    points.push({
      settings: settings[i],
      tune: await scoreSplit(i, 'tune'),
      cycleMs: NaN,
      frontier: false,
    });
  }

  // Timed in separate passes, so each setting is sampled at different moments.
  const times = variants.map(() => [] as number[]);
  for (let round = 0; round < options.rounds; round++) {
    progress(`Timing round ${round + 1} of ${options.rounds}`);
    for (let i = 0; i < variants.length; i++) {
      const { speed } = await startJob(variants[i], {
        embeddings: options.embeddings,
        splits: [],
        stability: false,
        speed: {
          sizes: [options.size],
          stages: ['cycle-warm'],
          budgetMs: 150,
          minSamples: 5,
        },
      });
      times[i].push(median(speed!.sizes[options.size].samples['cycle-warm']!));
    }
  }
  points.forEach((point, i) => (point.cycleMs = mean(times[i])));
  markFrontier(points);

  progress('Checking the best settings on held-out sets');
  const best = points
    .map((point, i) => ({ i, score: point.tune.bCubedF1 }))
    .slice(1)
    .sort((a, b) => b.score - a.score)
    .slice(0, CHECKED)
    .map(({ i }) => i);
  for (const i of [0, ...best])
    points[i].heldout = await scoreSplit(i, 'heldout');

  return {
    source: `${source.name} (${source.commit.slice(0, 7)})`,
    embeddings: options.embeddings,
    size: options.size,
    rounds: options.rounds,
    points,
  };
}
