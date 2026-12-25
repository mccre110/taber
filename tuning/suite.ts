// Runs candidates through bench/, using only what its own commands use.
import { compareRuns, type QualityChange } from '../bench/compare';
import { toOverrides } from '../bench/params';
import type { Embeddings } from '../bench/production';
import {
  modeOptions,
  runAll,
  workingTree,
  type RunOptions,
  type RunResult,
} from '../bench/run';
import { MAX_SLOWDOWN, type Suite } from './evaluate';
import type { SettingsChange } from './settings';

const JUDGING = { paired: true, minEffect: MAX_SLOWDOWN };
/** The suite always times something. This is the least it can do. */
const NO_TIMING: RunOptions['speed'] = {
  sizes: ['10'],
  stages: ['keywords'],
  budgetMs: 1,
  minSamples: 1,
};
const TIMING: RunOptions['speed'] = {
  sizes: ['100'],
  stages: ['cycle-warm'],
  budgetMs: 150,
  minSamples: 5,
};
const TIMING_ROUNDS = 5;

function qualityOn(
  split: 'tune' | 'heldout',
  base: RunResult,
  head: RunResult
): QualityChange {
  return compareRuns(base, head, JUDGING).quality.find(
    (change) => change.split === split
  )!;
}

/** `pretend` replaces current settings, for synthetic cases only. */
export function benchSuite(
  embeddings: Embeddings,
  pretend: SettingsChange,
  progress: (text: string) => void
): Suite {
  const source = (change: SettingsChange) =>
    workingTree(toOverrides({ ...pretend, ...change }));
  const options: RunOptions = { ...modeOptions('quick'), embeddings };

  return {
    async tune(changes) {
      progress(`Scoring ${changes.length} candidates on the tuning sets`);
      const [base, ...heads] = await runAll(
        [{}, ...changes].map(source),
        { ...options, splits: ['tune'], rounds: 1, speed: NO_TIMING },
        () => {}
      );
      return heads.map((head) => qualityOn('tune', base, head));
    },

    async confirm(change) {
      progress('Scoring the best candidate once on the held-out sets');
      const sources = [source({}), source(change)];
      const timed = { ...options, rounds: TIMING_ROUNDS, speed: TIMING };
      const [base, head] = await runAll(
        sources,
        { ...timed, splits: ['heldout'] },
        () => {}
      );
      let { slower } = compareRuns(base, head, JUDGING);
      if (slower.length > 0) {
        progress('Timing it again, because it looked slower');
        const [again, headAgain] = await runAll(
          sources,
          { ...timed, splits: [] },
          () => {}
        );
        ({ slower } = compareRuns(base, head, JUDGING, {
          base: again,
          head: headAgain,
        }));
      }
      return {
        quality: qualityOn('heldout', base, head),
        slower: slower.map(
          ({ size, stage, ratio }) =>
            `${stage} at ${size} tabs, ${Math.round((ratio - 1) * 100)}%`
        ),
      };
    },
  };
}
