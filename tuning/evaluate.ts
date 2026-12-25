// The pass rule. A candidate has to win on the tuning sets, and then once more
// on sets that played no part in choosing it.
import { SCORE_TOLERANCE, type QualityChange } from '../bench/compare';
import type { SettingName, Settings, SettingsChange } from './settings';

/** Largest slowdown of a grouping cycle that still passes. */
export const MAX_SLOWDOWN = 0.1;

/** The benchmarking suite, as far as the pipeline needs it. */
export interface Suite {
  /** Compares each change with the current settings on the tuning sets. */
  tune(changes: SettingsChange[]): Promise<QualityChange[]>;
  /** Compares one change on the held-out sets, and times it. */
  confirm(
    change: SettingsChange
  ): Promise<{ quality: QualityChange; slower: string[] }>;
}

export interface Judged {
  change: SettingsChange;
  quality: QualityChange;
  /** Why it did not pass. Empty when it did. */
  problems: string[];
}

export interface Evaluation {
  tuned: Judged[];
  /** The one candidate checked on the held-out sets. */
  heldout?: Judged;
  /** The candidate that passed everything. */
  winner?: SettingsChange;
}

/**
 * Scores do not vary between runs, so the suite calls any change past its
 * tolerance. A pass needs the suite to call B-cubed F1 better and nothing worse.
 * Wrong tabs have no tolerance.
 */
export function judge(quality: QualityChange): string[] {
  const { base, head, better, worse, changed } = quality;
  const helped = changed.filter((browser) => browser.head > browser.base);
  const hurt = changed.filter((browser) => browser.head < browser.base);
  const problems: string[] = [];
  if (head.wrong > base.wrong) problems.push('more wrong tabs');
  if (!better.includes('bCubedF1')) problems.push('no clear gain');
  if (worse.length > 0) problems.push(`worse ${worse.join(', ')}`);
  if (helped.length <= hurt.length)
    problems.push('helps no more than it hurts');
  return problems;
}

const gain = ({ quality }: Judged) =>
  quality.head.bCubedF1 - quality.base.bCubedF1;

/** The best gain, or the smallest step among gains too close to tell apart. */
function choose(passed: Judged[], current: Settings): Judged {
  const step = ({ change }: Judged) =>
    Math.max(
      ...Object.entries(change).map(([name, value]) =>
        Math.abs(value - current[name as SettingName])
      )
    );
  const best = Math.max(...passed.map(gain));
  return passed
    .filter((judged) => gain(judged) >= best - SCORE_TOLERANCE)
    .sort((a, b) =>
      Math.abs(step(a) - step(b)) > 1e-9 ? step(a) - step(b) : gain(b) - gain(a)
    )[0];
}

export async function evaluate(
  candidates: SettingsChange[],
  current: Settings,
  suite: Suite
): Promise<Evaluation> {
  const qualities = await suite.tune(candidates);
  const tuned = candidates.map((change, i) => ({
    change,
    quality: qualities[i],
    problems: judge(qualities[i]),
  }));
  const passed = tuned.filter(({ problems }) => problems.length === 0);
  if (passed.length === 0) return { tuned };

  const { change } = choose(passed, current);
  const { quality, slower } = await suite.confirm(change);
  const problems = judge(quality);
  if (slower.length > 0) problems.push(`slower: ${slower.join(', ')}`);
  return {
    tuned,
    heldout: { change, quality, problems },
    // A second choice would turn the held-out sets into tuning sets.
    winner: problems.length === 0 ? change : undefined,
  };
}
