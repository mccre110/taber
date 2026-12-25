// The file the tuning pipeline reads: weekly counters added up over many reports.
// README.md describes it. It has no place for a single report.
import type { UsageReport } from '../src/lib/usage-data';

export const FORMAT = 'taber-usage-totals';
export const FORMAT_VERSION = 1;

/** The first week that can hold real reports. Synthetic weeks are in 2001. */
export const FIRST_REAL_WEEK = '2026-12-21';
const SYNTHETIC_YEAR = '2001';

const COUNT = ['0', '1-2', '3-5', '6-10', '11+'] as const;
const MILLISECONDS = [
  '0-49',
  '50-199',
  '200-999',
  '1000-4999',
  '5000+',
] as const;

type CountedField = Exclude<
  keyof UsageReport,
  'schema' | 'tuning' | 'extension'
>;

/** Every counter of a field, lowest value first. */
export const FIELDS = {
  threshold: ['lower', 'default', 'higher'],
  titles: ['model', 'fallback'],
  tabs: ['0-9', '10-24', '25-49', '50-99', '100+'],
  groups: COUNT,
  tabsGrouped: ['0', '1-9', '10-29', '30-99', '100+'],
  tabsMovedOut: COUNT,
  tabsMovedIn: COUNT,
  groupsRenamed: COUNT,
  groupsUngrouped: COUNT,
  ungroupAll: COUNT,
  regroups: COUNT,
  titleMs: MILLISECONDS,
  groupingMs: MILLISECONDS,
} as const satisfies { [K in CountedField]: readonly UsageReport[K][] };

export type Field = keyof typeof FIELDS;

/** The only fields counted together. Corrections need the tabs grouped. */
export const PAIRS = {
  tabsMovedOutByTabsGrouped: ['tabsMovedOut', 'tabsGrouped'],
  tabsMovedInByTabsGrouped: ['tabsMovedIn', 'tabsGrouped'],
  groupsUngroupedByTabsGrouped: ['groupsUngrouped', 'tabsGrouped'],
  groupsByTabs: ['groups', 'tabs'],
} as const satisfies Record<string, readonly [Field, Field]>;

export type Pair = keyof typeof PAIRS;

export type Counts = Record<string, number>;

export interface VersionTotals {
  tuning: number;
  reports: number;
  /** Reports by extension version. */
  extension: Counts;
  fields: Record<Field, Counts>;
  /** First field, then second field. */
  pairs: Record<Pair, Record<string, Counts>>;
}

export interface WeekTotals {
  /** Monday, UTC. */
  weekStart: string;
  /** The collector stopped counting at least once because of its hourly cap. */
  capReached: boolean;
  /** Weekly users according to the stores, to judge the number of reports. */
  weeklyUsers: number;
  versions: VersionTotals[];
}

export interface UsageTotalsFile {
  format: typeof FORMAT;
  formatVersion: typeof FORMAT_VERSION;
  source: 'collector' | 'synthetic';
  /** The day of the export, UTC. */
  exportedAt: string;
  weeks: WeekTotals[];
}

const FIELD_NAMES = Object.keys(FIELDS) as Field[];
const PAIR_NAMES = Object.keys(PAIRS) as Pair[];

const zeros = (labels: readonly string[]): Counts =>
  Object.fromEntries(labels.map((label) => [label, 0]));

export function emptyTotals(tuning: number): VersionTotals {
  return {
    tuning,
    reports: 0,
    extension: {},
    fields: Object.fromEntries(
      FIELD_NAMES.map((field) => [field, zeros(FIELDS[field])])
    ) as VersionTotals['fields'],
    pairs: Object.fromEntries(
      PAIR_NAMES.map((pair) => {
        const [first, second] = PAIRS[pair];
        return [
          pair,
          Object.fromEntries(
            FIELDS[first].map((label) => [label, zeros(FIELDS[second])])
          ),
        ];
      })
    ) as VersionTotals['pairs'],
  };
}

/** Counts one report. Nothing else about it is kept. */
export function countReport(totals: VersionTotals, report: UsageReport): void {
  totals.reports += 1;
  totals.extension[report.extension] =
    (totals.extension[report.extension] ?? 0) + 1;
  for (const field of FIELD_NAMES) totals.fields[field][report[field]] += 1;
  for (const pair of PAIR_NAMES) {
    const [first, second] = PAIRS[pair];
    totals.pairs[pair][report[first]][report[second]] += 1;
  }
}

/** Adds up counters of one tuning version. */
export function addTotals(all: VersionTotals[]): VersionTotals {
  const sum = emptyTotals(all[0].tuning);
  const add = (into: Counts, from: Counts) => {
    for (const [label, count] of Object.entries(from)) {
      into[label] = (into[label] ?? 0) + count;
    }
  };
  for (const totals of all) {
    sum.reports += totals.reports;
    add(sum.extension, totals.extension);
    for (const field of FIELD_NAMES) {
      add(sum.fields[field], totals.fields[field]);
    }
    for (const pair of PAIR_NAMES) {
      for (const [label, row] of Object.entries(totals.pairs[pair])) {
        add(sum.pairs[pair][label], row);
      }
    }
  }
  return sum;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

const EXTENSION_VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;
/** More versions than this in one week are made up. */
const MAX_EXTENSION_VERSIONS = 50;

// Errors name the place but never repeat what was there. A value that should
// not be in the file must not reach a public log either.
export class InvalidTotals extends Error {}

function fail(where: string, problem: string): never {
  throw new InvalidTotals(`Invalid totals: ${where} ${problem}.`);
}

function object(
  value: unknown,
  where: string,
  keys?: readonly string[]
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(where, 'must be an object');
  }
  if (keys) {
    const missing = keys.find((key) => !Object.hasOwn(value, key));
    if (missing) fail(where, `lacks "${missing}"`);
    if (Reflect.ownKeys(value).length !== keys.length) {
      fail(where, 'has a field that is not in the format');
    }
  }
  return value as Record<string, unknown>;
}

function count(value: unknown, where: string, lowest = 0): number {
  if (!Number.isSafeInteger(value) || (value as number) < lowest) {
    fail(where, `must be a whole number of at least ${lowest}`);
  }
  return value as number;
}

function list(value: unknown, where: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    fail(where, 'must be a list with at least one entry');
  }
  return value;
}

function day(value: unknown, where: string): string {
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  if (
    Number.isNaN(time) ||
    new Date(time).toISOString().slice(0, 10) !== value
  ) {
    fail(where, 'must be a date such as 2027-01-04');
  }
  return value as string;
}

const sum = (counts: Counts) =>
  Object.values(counts).reduce((total, value) => total + value, 0);

function counts(
  value: unknown,
  where: string,
  labels: readonly string[]
): Counts {
  const input = object(value, where, labels);
  return Object.fromEntries(
    labels.map((label) => [label, count(input[label], `${where}["${label}"]`)])
  );
}

function sameCounts(a: Counts, b: Counts): boolean {
  return Object.keys(a).every((label) => a[label] === b[label]);
}

function parseVersion(value: unknown, where: string): VersionTotals {
  const input = object(value, where, [
    'tuning',
    'reports',
    'extension',
    'fields',
    'pairs',
  ]);
  const reports = count(input.reports, `${where}.reports`, 1);

  const extension = object(input.extension, `${where}.extension`);
  const versions = Object.keys(extension);
  if (
    versions.length > MAX_EXTENSION_VERSIONS ||
    !versions.every((version) => EXTENSION_VERSION.test(version))
  ) {
    fail(`${where}.extension`, 'must list up to 50 version numbers');
  }
  for (const version of versions) {
    count(extension[version], `${where}.extension`, 1);
  }
  if (sum(extension as Counts) !== reports) {
    fail(`${where}.extension`, 'does not add up to the number of reports');
  }

  const inputFields = object(input.fields, `${where}.fields`, FIELD_NAMES);
  const fields = Object.fromEntries(
    FIELD_NAMES.map((field) => {
      const place = `${where}.fields.${field}`;
      const parsed = counts(inputFields[field], place, FIELDS[field]);
      if (sum(parsed) !== reports) {
        fail(place, 'does not add up to the number of reports');
      }
      return [field, parsed];
    })
  ) as VersionTotals['fields'];

  const inputPairs = object(input.pairs, `${where}.pairs`, PAIR_NAMES);
  const pairs = Object.fromEntries(
    PAIR_NAMES.map((pair) => {
      const place = `${where}.pairs.${pair}`;
      const [first, second] = PAIRS[pair];
      const rows = object(inputPairs[pair], place, FIELDS[first]);
      const parsed = Object.fromEntries(
        FIELDS[first].map((label) => [
          label,
          counts(rows[label], `${place}["${label}"]`, FIELDS[second]),
        ])
      );
      const rowSums = Object.fromEntries(
        Object.entries(parsed).map(([label, row]) => [label, sum(row)])
      );
      const columnSums = Object.fromEntries(
        FIELDS[second].map((label) => [
          label,
          Object.values(parsed).reduce((total, row) => total + row[label], 0),
        ])
      );
      if (
        !sameCounts(rowSums, fields[first]) ||
        !sameCounts(columnSums, fields[second])
      ) {
        fail(place, 'does not match the counters of its two fields');
      }
      return [pair, parsed];
    })
  ) as VersionTotals['pairs'];

  return {
    tuning: count(input.tuning, `${where}.tuning`, 1),
    reports,
    extension: extension as Counts,
    fields,
    pairs,
  };
}

function increasing(values: Array<string | number>, where: string): void {
  if (values.some((value, i) => i > 0 && !(values[i - 1] < value))) {
    fail(where, 'must be in order, without repeats');
  }
}

/** Returns the totals, or throws at the first thing that is not in the format. */
export function parseTotals(value: unknown): UsageTotalsFile {
  const input = object(value, 'the file', [
    'format',
    'formatVersion',
    'source',
    'exportedAt',
    'weeks',
  ]);
  if (input.format !== FORMAT) fail('format', `must be "${FORMAT}"`);
  if (input.formatVersion !== FORMAT_VERSION) {
    fail('formatVersion', `must be ${FORMAT_VERSION}`);
  }
  const source = input.source;
  if (source !== 'collector' && source !== 'synthetic') {
    fail('source', 'must be "collector" or "synthetic"');
  }

  const weeks = list(input.weeks, 'weeks').map((week, i): WeekTotals => {
    const where = `weeks[${i}]`;
    const fields = object(week, where, [
      'weekStart',
      'capReached',
      'weeklyUsers',
      'versions',
    ]);
    const weekStart = day(fields.weekStart, `${where}.weekStart`);
    if (new Date(weekStart).getUTCDay() !== 1) {
      fail(`${where}.weekStart`, 'must be a Monday');
    }
    // Changing "source" alone must not turn made-up totals into real ones.
    if (source === 'collector' && weekStart < FIRST_REAL_WEEK) {
      fail(`${where}.weekStart`, 'is from before Taber could collect reports');
    }
    if (source === 'synthetic' && !weekStart.startsWith(SYNTHETIC_YEAR)) {
      fail(`${where}.weekStart`, `must be in ${SYNTHETIC_YEAR}`);
    }
    if (typeof fields.capReached !== 'boolean') {
      fail(`${where}.capReached`, 'must be true or false');
    }
    const versions = list(fields.versions, `${where}.versions`).map(
      (version, j) => parseVersion(version, `${where}.versions[${j}]`)
    );
    increasing(
      versions.map(({ tuning }) => tuning),
      `${where}.versions`
    );
    return {
      weekStart,
      capReached: fields.capReached,
      weeklyUsers: count(fields.weeklyUsers, `${where}.weeklyUsers`),
      versions,
    };
  });
  increasing(
    weeks.map(({ weekStart }) => weekStart),
    'weeks'
  );
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    source,
    exportedAt: day(input.exportedAt, 'exportedAt'),
    weeks,
  };
}
