/** A partition gives each item, by position, the name of its group. */
export type Partition = ReadonlyArray<string | number>;

const choose2 = (n: number) => (n * (n - 1)) / 2;

function contingency(a: Partition, b: Partition) {
  if (a.length !== b.length) throw new Error('Partitions differ in length.');
  const rows = new Map<string | number, number>();
  const columns = new Map<string | number, number>();
  const cells = new Map<string | number, Map<string | number, number>>();
  a.forEach((row, i) => {
    const column = b[i];
    rows.set(row, (rows.get(row) ?? 0) + 1);
    columns.set(column, (columns.get(column) ?? 0) + 1);
    const cellRow = cells.get(row) ?? new Map<string | number, number>();
    cellRow.set(column, (cellRow.get(column) ?? 0) + 1);
    cells.set(row, cellRow);
  });
  const flat = [...cells].flatMap(([row, cellRow]) =>
    [...cellRow].map(([column, count]) => ({ row, column, count }))
  );
  return { rows, columns, cells: flat };
}

const ratio = (part: number, whole: number) => (whole === 0 ? 1 : part / whole);
const f1 = (precision: number, recall: number) =>
  precision + recall === 0
    ? 0
    : (2 * precision * recall) / (precision + recall);

/** Adjusted Rand index: 1 for identical partitions, about 0 for chance. */
export function adjustedRandIndex(truth: Partition, found: Partition): number {
  const { rows, columns, cells } = contingency(truth, found);
  const sum = (counts: Iterable<number>) =>
    [...counts].reduce((total, count) => total + choose2(count), 0);
  const both = sum(cells.map((cell) => cell.count));
  const inTruth = sum(rows.values());
  const inFound = sum(columns.values());
  const expected = ratio(inTruth * inFound, choose2(truth.length));
  const maximum = (inTruth + inFound) / 2;
  // Both partitions are all singletons, or both are one group.
  if (truth.length < 2 || maximum === expected) return 1;
  return (both - expected) / (maximum - expected);
}

/** Normalized mutual information, with the arithmetic mean of the entropies. */
export function normalizedMutualInformation(
  truth: Partition,
  found: Partition
): number {
  const n = truth.length;
  const { rows, columns, cells } = contingency(truth, found);
  const entropy = (counts: Iterable<number>) =>
    -[...counts].reduce((h, count) => h + (count / n) * Math.log(count / n), 0);
  const mean = (entropy(rows.values()) + entropy(columns.values())) / 2;
  if (mean === 0) return 1;
  const information = cells.reduce(
    (total, { row, column, count }) =>
      total +
      (count / n) *
        Math.log((count * n) / (rows.get(row)! * columns.get(column)!)),
    0
  );
  return Math.max(0, Math.min(1, information / mean));
}

/** Scores the pairs of tabs that share a group. */
export function pairwise(truth: Partition, found: Partition) {
  const { rows, columns, cells } = contingency(truth, found);
  const sum = (counts: number[]) =>
    counts.reduce((total, count) => total + choose2(count), 0);
  const both = sum(cells.map((cell) => cell.count));
  const precision = ratio(both, sum([...columns.values()]));
  const recall = ratio(both, sum([...rows.values()]));
  return { precision, recall, f1: f1(precision, recall) };
}

/** Averages per tab, so one large group cannot dominate the score. */
export function bCubed(truth: Partition, found: Partition) {
  const { rows, columns, cells } = contingency(truth, found);
  let precision = 0;
  let recall = 0;
  for (const { row, column, count } of cells) {
    precision += (count * count) / columns.get(column)!;
    recall += (count * count) / rows.get(row)!;
  }
  precision = ratio(precision, truth.length);
  recall = ratio(recall, truth.length);
  return { precision, recall, f1: f1(precision, recall) };
}

/**
 * Counts tabs the way a user would notice them. A tab is wrong when its group is
 * mainly about something else, and missed when it has a task but no group.
 */
export function tabErrors(truth: Partition, found: Partition) {
  const { rows, columns, cells } = contingency(truth, found);
  let wrong = 0;
  let missed = 0;
  for (const [column, size] of columns) {
    const members = cells.filter((cell) => cell.column === column);
    if (size === 1) {
      if (rows.get(members[0].row)! > 1) missed += 1;
      continue;
    }
    const largest = Math.max(...members.map((cell) => cell.count));
    wrong += size - (largest > 1 ? largest : 0);
  }
  return { wrong, missed };
}

export interface Scores {
  bCubedF1: number;
  ari: number;
  nmi: number;
  pairPrecision: number;
  pairRecall: number;
  pairF1: number;
  wrong: number;
  missed: number;
}

export function score(truth: Partition, found: Partition): Scores {
  const pairs = pairwise(truth, found);
  return {
    bCubedF1: bCubed(truth, found).f1,
    ari: adjustedRandIndex(truth, found),
    nmi: normalizedMutualInformation(truth, found),
    pairPrecision: pairs.precision,
    pairRecall: pairs.recall,
    pairF1: pairs.f1,
    ...tabErrors(truth, found),
  };
}
