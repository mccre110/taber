export function quantile(values: readonly number[], q: number): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

export const median = (values: readonly number[]) => quantile(values, 0.5);

export function mean(values: readonly number[]): number {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function variance(values: readonly number[]): number {
  if (values.length < 2) return 0;
  const average = mean(values);
  return (
    values.reduce((sum, value) => sum + (value - average) ** 2, 0) /
    (values.length - 1)
  );
}

/** Two-sided 95% critical values of Student's t, by degrees of freedom. */
const T_95 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201,
  2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086,
];

export function t95(degreesOfFreedom: number): number {
  if (degreesOfFreedom < 1) return Infinity;
  return T_95[Math.floor(degreesOfFreedom) - 1] ?? 2.0;
}

export type SpeedVerdict = 'faster' | 'slower' | 'same' | 'unclear';

export interface SpeedChange {
  /** Head time over base time. */
  ratio: number;
  low: number;
  high: number;
  verdict: SpeedVerdict;
}

/** A difference below this is too short to matter or to measure well. */
const MIN_DIFFERENCE_MS = 0.02;

/**
 * Compares one stage from the median of each round. Rounds are separate
 * processes, so their spread includes JIT and memory layout luck, which repeated
 * samples in one process hide.
 *
 * `paired` means round i of both sides ran back to back, which cancels slow
 * drift of the machine. `minEffect` is the smallest relative change to call.
 */
export function compareSpeed(
  base: readonly number[],
  head: readonly number[],
  options: { paired: boolean; minEffect: number }
): SpeedChange {
  const logBase = base.map(Math.log);
  const logHead = head.map(Math.log);
  let center: number;
  let margin: number;
  if (options.paired) {
    const differences = logHead.map((value, i) => value - logBase[i]);
    center = mean(differences);
    margin =
      t95(differences.length - 1) *
      Math.sqrt(variance(differences) / differences.length);
  } else {
    center = mean(logHead) - mean(logBase);
    const a = variance(logBase) / base.length;
    const b = variance(logHead) / head.length;
    // Welch-Satterthwaite.
    const degrees =
      a + b === 0
        ? base.length + head.length - 2
        : (a + b) ** 2 /
          (a ** 2 / (base.length - 1) + b ** 2 / (head.length - 1));
    margin = t95(degrees) * Math.sqrt(a + b);
  }

  const ratio = Math.exp(center);
  const low = Math.exp(center - margin);
  const high = Math.exp(center + margin);
  const limit = 1 + options.minEffect;
  const difference = Math.abs(ratio - 1) * median(base);

  let verdict: SpeedVerdict = 'unclear';
  if (difference < MIN_DIFFERENCE_MS) verdict = 'same';
  else if (low > 1 && ratio > limit) verdict = 'slower';
  else if (high < 1 && ratio < 1 / limit) verdict = 'faster';
  else if (high < limit && low > 1 / limit) verdict = 'same';
  return { ratio, low, high, verdict };
}
