import { seededRandom, seedFrom, shuffle, type Scenario } from './fixtures';
import { bCubed, score, type Partition, type Scores } from './metrics';
import type { Worker } from './production';
import { mean } from './stats';

export interface Stability {
  /** How well the other tabs keep their groups after a fifth of them close. */
  close: number;
  /** The same after a fifth of the tabs open later than the rest. */
  open: number;
  /** Agreement between the groups when the tabs are in another order. */
  order: number;
  /** Tabs that stay in the same Chrome group when others open or close. */
  sameGroup: number;
  /** Tab strip changes made by a second cycle when nothing changed. */
  idleChanges: number;
}

export interface ScenarioResult {
  id: string;
  category: string;
  tabs: number;
  /** Mean of normal use and just after a restart, when no switches are known. */
  scores: Scores;
  stability: Stability;
  /** Groups in normal use. */
  groups: Array<{ name: string; tabs: number[] }>;
}

const agreement = (a: Partition, b: Partition) => bCubed(a, b).f1;

function meanScores(all: Scores[]): Scores {
  const keys = Object.keys(all[0]) as Array<keyof Scores>;
  return Object.fromEntries(
    keys.map((key) => [key, mean(all.map((scores) => scores[key]))])
  ) as unknown as Scores;
}

/** Share of tabs in a group both before and after that kept the same group. */
function sameGroupShare(before: Partition, after: Partition): number {
  const grouped = before
    .map((group, i) => [group, after[i]])
    .filter(([a, b]) => typeof a === 'number' && typeof b === 'number');
  return grouped.length === 0
    ? 1
    : grouped.filter(([a, b]) => a === b).length / grouped.length;
}

async function measureScenario(
  worker: Worker,
  scenario: Scenario,
  withStability: boolean
): Promise<ScenarioResult> {
  const all = scenario.tabs.map((_, i) => i);

  await worker.open(scenario, { switches: false });
  await worker.cycle();
  const restarted = worker.partition(all);

  await worker.open(scenario);
  await worker.cycle();
  const usual = worker.partition(all);
  const groups = worker.groupNames();
  const result: ScenarioResult = {
    id: scenario.id,
    category: scenario.category,
    tabs: all.length,
    scores: meanScores([
      score(scenario.truth, usual),
      score(scenario.truth, restarted),
    ]),
    stability: { close: 1, open: 1, order: 1, sameGroup: 1, idleChanges: 0 },
    groups,
  };
  if (!withStability) return result;

  const callsBefore = worker.browser.groupCalls;
  await worker.cycle();
  const idleChanges = worker.browser.groupCalls - callsBefore;

  const random = seededRandom(seedFrom(`${scenario.id} stability`));
  const shuffled = shuffle(all, random);
  const moving = new Set(
    shuffled.slice(0, Math.max(1, Math.round(all.length / 5)))
  );
  const staying = all.filter((i) => !moving.has(i));

  for (const i of moving) worker.browser.close(i + 1);
  const beforeClose = staying.map((i) => usual[i]);
  await worker.cycle();
  const afterClose = worker.partition(staying);

  await worker.open(scenario, { order: staying });
  await worker.cycle();
  const beforeOpen = worker.partition(staying);
  for (const i of moving) worker.browser.open(i + 1, scenario.tabs[i]);
  await worker.cycle();
  const afterOpen = worker.partition(staying);

  await worker.open(scenario, { order: shuffled });
  await worker.cycle();
  const reordered = worker.partition(all);

  result.stability = {
    close: agreement(beforeClose, afterClose),
    open: agreement(beforeOpen, afterOpen),
    order: agreement(usual, reordered),
    sameGroup: mean([
      sameGroupShare(beforeClose, afterClose),
      sameGroupShare(beforeOpen, afterOpen),
    ]),
    idleChanges,
  };
  return result;
}

export async function measureQuality(
  worker: Worker,
  scenarios: Scenario[],
  withStability: boolean
): Promise<ScenarioResult[]> {
  // Switch counts decay with time. A fixed clock keeps every score repeatable.
  const now = Date.now;
  Date.now = () => 1_767_225_600_000;
  try {
    const results: ScenarioResult[] = [];
    for (const scenario of scenarios) {
      results.push(await measureScenario(worker, scenario, withStability));
    }
    return results;
  } finally {
    Date.now = now;
  }
}
