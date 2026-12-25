// The usage report: the only shape that may ever leave the device, and only if
// the user turned usage data on. Every value comes from a fixed list below, so a
// title, URL, site, group name or vector has no field it could fit in.
// Nothing in Taber sends a report yet.

/** Bump when scoring weights, the title model, clustering or defaults change. */
export const TUNING_VERSION = 1;

/** Totals cover at most this long, then start over. */
export const USAGE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

interface Scale {
  /** Lowest value of each bucket. */
  from: readonly number[];
  labels: readonly string[];
}

const COUNT = {
  from: [0, 1, 3, 6, 11],
  labels: ['0', '1-2', '3-5', '6-10', '11+'],
} as const satisfies Scale;

const OPEN_TABS = {
  from: [0, 10, 25, 50, 100],
  labels: ['0-9', '10-24', '25-49', '50-99', '100+'],
} as const satisfies Scale;

const GROUPED_TABS = {
  from: [0, 1, 10, 30, 100],
  labels: ['0', '1-9', '10-29', '30-99', '100+'],
} as const satisfies Scale;

const MILLISECONDS = {
  from: [0, 50, 200, 1000, 5000],
  labels: ['0-49', '50-199', '200-999', '1000-4999', '5000+'],
} as const satisfies Scale;

const VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;

const REPORT_VALUES = {
  schema: [1],
  tuning: [TUNING_VERSION],
  threshold: ['lower', 'default', 'higher'],
  titles: ['model', 'fallback'],
  tabs: OPEN_TABS.labels,
  groups: COUNT.labels,
  tabsGrouped: GROUPED_TABS.labels,
  tabsMovedOut: COUNT.labels,
  tabsMovedIn: COUNT.labels,
  groupsRenamed: COUNT.labels,
  groupsUngrouped: COUNT.labels,
  ungroupAll: COUNT.labels,
  regroups: COUNT.labels,
  titleMs: MILLISECONDS.labels,
  groupingMs: MILLISECONDS.labels,
} as const;

type ListedValues = {
  [K in keyof typeof REPORT_VALUES]: (typeof REPORT_VALUES)[K][number];
};

/** `extension` is the one field without a list: digits and dots only. */
export type UsageReport = { extension: string } & ListedValues;

export type ThresholdSetting = UsageReport['threshold'];

export type UsageCounter =
  | 'tabsGrouped'
  | 'tabsMovedOut'
  | 'tabsMovedIn'
  | 'groupsRenamed'
  | 'groupsUngrouped'
  | 'ungroupAll'
  | 'regroups';

/** Running totals, kept in this browser. Exact numbers are never reported. */
export interface UsageTotals extends Record<UsageCounter, number> {
  startedAt: number;
  extension: string;
  tuning: number;
  /** Null until Taber has grouped once in this period. */
  threshold: ThresholdSetting | null;
  usedFallback: boolean;
  /** Grouping runs seen in each open tab bucket, and in each group bucket. */
  tabs: number[];
  groups: number[];
  /** Slowest run of each stage. */
  titleMs: number;
  groupingMs: number;
}

export function newTotals(extension: string, now: number): UsageTotals {
  return {
    startedAt: now,
    extension,
    tuning: TUNING_VERSION,
    threshold: null,
    usedFallback: false,
    tabs: OPEN_TABS.from.map(() => 0),
    groups: COUNT.from.map(() => 0),
    tabsGrouped: 0,
    tabsMovedOut: 0,
    tabsMovedIn: 0,
    groupsRenamed: 0,
    groupsUngrouped: 0,
    ungroupAll: 0,
    regroups: 0,
    titleMs: 0,
    groupingMs: 0,
  };
}

function bucketIndex(scale: Scale, value: number): number {
  return scale.from.filter((from) => value >= from).length - 1;
}

export const tabsBucket = (count: number) => bucketIndex(OPEN_TABS, count);
export const groupsBucket = (count: number) => bucketIndex(COUNT, count);

function label(scale: Scale, value: unknown): string | undefined {
  return typeof value === 'number'
    ? scale.labels[bucketIndex(scale, value)]
    : undefined;
}

function mostCommon(scale: Scale, runs: unknown): string | undefined {
  if (!Array.isArray(runs)) return undefined;
  return scale.labels[runs.indexOf(Math.max(...runs))];
}

/**
 * Returns the value as a report only if it has exactly the listed fields, each
 * with a listed value. A collector must run the same check on what it receives.
 */
export function parseReport(value: unknown): UsageReport | null {
  if (typeof value !== 'object' || value === null) return null;
  const input = value as Record<string, unknown>;
  const fields = Object.keys(REPORT_VALUES) as (keyof ListedValues)[];
  if (Reflect.ownKeys(input).length !== fields.length + 1) return null;
  if (typeof input.extension !== 'string' || !VERSION.test(input.extension)) {
    return null;
  }

  const report: Record<string, unknown> = { extension: input.extension };
  for (const field of fields) {
    const allowed: readonly unknown[] = REPORT_VALUES[field];
    if (!allowed.includes(input[field])) return null;
    report[field] = input[field];
  }
  return report as UsageReport;
}

/** The report these totals would produce, or null when there is none yet. */
export function buildReport(totals: UsageTotals): UsageReport | null {
  return parseReport({
    schema: 1,
    extension: totals.extension,
    tuning: totals.tuning,
    threshold: totals.threshold,
    titles: totals.usedFallback ? 'fallback' : 'model',
    tabs: mostCommon(OPEN_TABS, totals.tabs),
    groups: mostCommon(COUNT, totals.groups),
    tabsGrouped: label(GROUPED_TABS, totals.tabsGrouped),
    tabsMovedOut: label(COUNT, totals.tabsMovedOut),
    tabsMovedIn: label(COUNT, totals.tabsMovedIn),
    groupsRenamed: label(COUNT, totals.groupsRenamed),
    groupsUngrouped: label(COUNT, totals.groupsUngrouped),
    ungroupAll: label(COUNT, totals.ungroupAll),
    regroups: label(COUNT, totals.regroups),
    titleMs: label(MILLISECONDS, totals.titleMs),
    groupingMs: label(MILLISECONDS, totals.groupingMs),
  });
}

/** What the background worker tells the settings page. */
export interface UsageDataState {
  enabled: boolean;
  report: UsageReport | null;
}

export type UsageDataMessage =
  | { action: 'getUsageData' }
  | { action: 'setUsageData'; enabled: boolean }
  | { action: 'clearUsageData' };

export async function sendUsageDataMessage(
  message: UsageDataMessage
): Promise<UsageDataState> {
  const response = await chrome.runtime.sendMessage(message);
  if (!response?.success) {
    throw new Error(response?.error || `${message.action} failed`);
  }
  return response.usageData;
}
