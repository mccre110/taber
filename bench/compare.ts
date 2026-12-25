import { bCubed, type Partition, type Scores } from './metrics';
import type { ScenarioResult, Stability } from './quality';
import type { RunResult } from './run';
import type { Stage } from './speed';
import { compareSpeed, mean, median, type SpeedChange } from './stats';

export interface StageChange extends SpeedChange {
  size: string;
  stage: Stage;
  baseMs: number;
  headMs: number;
}

export const HEADLINE = ['bCubedF1', 'ari', 'nmi', 'pairF1'] as const;
/** Smallest change of a mean score to call. Scores have no run-to-run noise. */
export const SCORE_TOLERANCE = 0.005;
export const STABILITY_TOLERANCE = 0.02;

type Group = { name: string; tabs: number[] };

export interface QualityChange {
  split: string;
  base: Scores;
  head: Scores;
  stability?: { base: Stability; head: Stability };
  /** Metrics whose mean moved past the tolerance. */
  better: string[];
  worse: string[];
  /** Scenarios whose groups differ, largest score change first. */
  changed: Array<{
    id: string;
    category: string;
    base: number;
    head: number;
    agreement: number;
  }>;
  scenarios: number;
  /** Groups with the same tabs but another name. */
  renamed: number;
}

export interface Comparison {
  paired: boolean;
  minEffect: number;
  /** Timings that looked changed were measured again. */
  confirmed: boolean;
  /** Why timings were not compared, if they were not. */
  speedSkipped?: string;
  /** Head calibration time over base calibration time. */
  machineDrift: number;
  speed: StageChange[];
  quality: QualityChange[];
  slower: StageChange[];
  faster: StageChange[];
  worse: QualityChange[];
  better: QualityChange[];
  verdict: string;
  regression: boolean;
}

export function averageScores(all: Scores[]): Scores {
  const keys = Object.keys(all[0]) as Array<keyof Scores>;
  return Object.fromEntries(
    keys.map((key) => [
      key,
      // Tab counts add up. Scores average.
      key === 'wrong' || key === 'missed'
        ? all.reduce((sum, scores) => sum + scores[key], 0)
        : mean(all.map((scores) => scores[key])),
    ])
  ) as unknown as Scores;
}

export function averageStability(all: Stability[]): Stability {
  const keys = Object.keys(all[0]) as Array<keyof Stability>;
  return Object.fromEntries(
    keys.map((key) => [key, mean(all.map((stability) => stability[key]))])
  ) as unknown as Stability;
}

/** Generated browsers are scored during the speed run, in normal use only. */
export function scaleResults(
  run: RunResult
): Array<Omit<ScenarioResult, 'stability'>> {
  return Object.entries(run.rounds[0]?.sizes ?? {}).map(([id, size]) => ({
    id,
    category: 'scale',
    tabs: size.tabs,
    scores: size.scores,
    groups: size.groups,
  }));
}

function toPartition(groups: Group[], tabs: number): Partition {
  const partition: Array<string | number> = Array.from(
    { length: tabs },
    (_, i) => `-${i}`
  );
  groups.forEach((group, id) =>
    group.tabs.forEach((tab) => (partition[tab] = id))
  );
  return partition;
}

function compareSplit(
  split: string,
  base: Array<Omit<ScenarioResult, 'stability'>>,
  head: Array<Omit<ScenarioResult, 'stability'>>,
  stability: QualityChange['stability']
): QualityChange {
  const result: QualityChange = {
    split,
    base: averageScores(base.map(({ scores }) => scores)),
    head: averageScores(head.map(({ scores }) => scores)),
    stability,
    better: [],
    worse: [],
    changed: [],
    scenarios: base.length,
    renamed: 0,
  };
  for (const metric of HEADLINE) {
    const change = result.head[metric] - result.base[metric];
    if (change > SCORE_TOLERANCE) result.better.push(metric);
    if (change < -SCORE_TOLERANCE) result.worse.push(metric);
  }
  if (stability) {
    for (const metric of ['close', 'open', 'order', 'sameGroup'] as const) {
      const change = stability.head[metric] - stability.base[metric];
      if (change > STABILITY_TOLERANCE) result.better.push(metric);
      if (change < -STABILITY_TOLERANCE) result.worse.push(metric);
    }
    const idle = stability.head.idleChanges - stability.base.idleChanges;
    if (idle < 0) result.better.push('idleChanges');
    if (idle > 0) result.worse.push('idleChanges');
  }

  base.forEach((before, i) => {
    const after = head[i];
    const agreement = bCubed(
      toPartition(before.groups, before.tabs),
      toPartition(after.groups, before.tabs)
    ).f1;
    if (
      agreement < 1 ||
      HEADLINE.some((metric) => before.scores[metric] !== after.scores[metric])
    ) {
      result.changed.push({
        id: before.id,
        category: before.category,
        base: before.scores.bCubedF1,
        head: after.scores.bCubedF1,
        agreement,
      });
    }
    const names = new Map(
      before.groups.map((group) => [group.tabs.join(), group.name])
    );
    result.renamed += after.groups.filter((group) => {
      const name = names.get(group.tabs.join());
      return name !== undefined && name !== group.name;
    }).length;
  });
  result.changed.sort(
    (a, b) => Math.abs(b.head - b.base) - Math.abs(a.head - a.base)
  );
  return result;
}

const roundMedians = (run: RunResult, size: string, stage: Stage) =>
  run.rounds.flatMap((round) => {
    const samples = round.sizes[size]?.samples[stage];
    return samples ? [median(samples)] : [];
  });

function compareStages(
  base: RunResult,
  head: RunResult,
  options: { paired: boolean; minEffect: number }
): StageChange[] {
  const changes: StageChange[] = [];
  for (const size of Object.keys(base.rounds[0].sizes)) {
    const stages = Object.keys(base.rounds[0].sizes[size].samples) as Stage[];
    for (const stage of stages) {
      const before = roundMedians(base, size, stage);
      const after = roundMedians(head, size, stage);
      if (before.length === 0 || after.length === 0) continue;
      changes.push({
        size,
        stage,
        baseMs: median(before),
        headMs: median(after),
        ...compareSpeed(before, after, options),
      });
    }
  }
  return changes;
}

/**
 * Dozens of timings are judged at once, so a few look changed by chance. Those
 * are judged again on new rounds alone and must change the same way.
 */
function confirm(first: StageChange[], again: StageChange[]): StageChange[] {
  return first.map((change) => {
    if (change.verdict !== 'slower' && change.verdict !== 'faster') {
      return change;
    }
    const second = again.find(
      ({ size, stage }) => size === change.size && stage === change.stage
    );
    if (!second || second.verdict === change.verdict) return second ?? change;
    return {
      ...second,
      verdict: second.verdict === 'same' ? 'same' : 'unclear',
    };
  });
}

const calibration = (run: RunResult) =>
  median(run.rounds.map((round) => round.calibrationMs));

export function compareRuns(
  base: RunResult,
  head: RunResult,
  options: { paired: boolean; minEffect: number },
  confirmation?: { base: RunResult; head: RunResult }
): Comparison {
  if (base.schema !== head.schema || base.fixtures !== head.fixtures) {
    throw new Error(
      'The results come from different fixtures or versions of the suite. Run the baseline again.'
    );
  }
  if (base.options.embeddings !== head.options.embeddings) {
    throw new Error(
      `Cannot compare ${base.options.embeddings} with ${head.options.embeddings} embeddings.`
    );
  }

  const quality: QualityChange[] = [];
  for (const split of ['tune', 'heldout'] as const) {
    const before = base.quality[split];
    const after = head.quality[split];
    if (!before || !after) continue;
    quality.push(
      compareSplit(
        split,
        before,
        after,
        base.options.stability && head.options.stability
          ? {
              base: averageStability(before.map((s) => s.stability)),
              head: averageStability(after.map((s) => s.stability)),
            }
          : undefined
      )
    );
  }
  const scale = scaleResults(base);
  const headScale = new Map(scaleResults(head).map((s) => [s.id, s]));
  const shared = scale.filter(({ id }) => headScale.has(id));
  if (shared.length > 0) {
    quality.push(
      compareSplit(
        'scale',
        shared,
        shared.map(({ id }) => headScale.get(id)!),
        undefined
      )
    );
  }

  const machineDrift = calibration(head) / calibration(base);
  // A saved baseline was measured at another time, so whatever the machine
  // gained or lost since then has to be beaten as well.
  const minEffect =
    options.minEffect + (options.paired ? 0 : Math.abs(machineDrift - 1));
  let speedSkipped: string | undefined;
  if (JSON.stringify(base.machine) !== JSON.stringify(head.machine)) {
    speedSkipped = 'the runs come from different machines or Node versions';
  } else if (base.rounds.length < 2 || head.rounds.length < 2) {
    speedSkipped = 'both runs need at least 2 rounds';
  }
  const judging = { paired: options.paired, minEffect };
  const first = compareStages(base, head, judging);
  const speed = confirmation
    ? confirm(
        first,
        compareStages(confirmation.base, confirmation.head, judging)
      )
    : first;
  const judged = speedSkipped ? [] : speed;
  const slower = judged.filter(({ verdict }) => verdict === 'slower');
  const faster = judged.filter(({ verdict }) => verdict === 'faster');
  const worse = quality.filter((change) => change.worse.length > 0);
  const better = quality.filter((change) => change.better.length > 0);

  const regression = slower.length > 0 || worse.length > 0;
  const parts: string[] = [];
  if (worse.length > 0) parts.push('groups got worse');
  else if (better.length > 0) parts.push('groups got better');
  if (slower.length > 0) parts.push(`${slower.length} timings got slower`);
  if (faster.length > 0) parts.push(`${faster.length} timings got faster`);
  if (speedSkipped) parts.push('timings not compared');
  const title = regression
    ? 'REGRESSION'
    : better.length + faster.length > 0
      ? 'IMPROVEMENT'
      : 'NO REGRESSION';
  return {
    paired: options.paired,
    minEffect,
    confirmed: confirmation !== undefined,
    speedSkipped,
    machineDrift,
    speed,
    quality,
    slower,
    faster,
    worse,
    better,
    verdict: parts.length > 0 ? `${title}: ${parts.join(', ')}` : title,
    regression,
  };
}
