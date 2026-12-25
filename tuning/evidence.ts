// Turns weekly totals into rates that are safe to show and careful to read.
import { median } from '../bench/stats';
import {
  addTotals,
  DAY_MS,
  FIELDS,
  type Counts,
  type Field,
  type UsageTotalsFile,
  type VersionTotals,
  type WeekTotals,
} from './totals';

/** Anything based on fewer reports is neither shown nor used. */
export const MIN_REPORTS = 50;
/** Reports a week over weekly users. Usage data is off until people opt in. */
const MAX_REPORT_SHARE = 0.5;
/** How far that share may be from the usual one, up or down. */
const MAX_JUMP = 3;
/** With fewer weeks there is no usual share to compare with. */
export const MIN_WEEKS = 4;
const RETENTION_MONTHS = 12;

export interface DroppedWeek {
  weekStart: string;
  reason: string;
}

const reportsIn = (week: WeekTotals) =>
  week.versions.reduce((sum, { reports }) => sum + reports, 0);

const reportShare = (week: WeekTotals) =>
  week.weeklyUsers === 0 ? Infinity : reportsIn(week) / week.weeklyUsers;

/** Leaves out weeks whose totals cannot be trusted. */
export function selectWeeks(file: UsageTotalsFile): {
  used: WeekTotals[];
  dropped: DroppedWeek[];
} {
  const exported = Date.parse(file.exportedAt);
  const oldest = new Date(exported);
  oldest.setUTCMonth(oldest.getUTCMonth() - RETENTION_MONTHS);

  const dropped: DroppedWeek[] = [];
  const keep = (
    weeks: WeekTotals[],
    problem: (week: WeekTotals) => string | false
  ) =>
    weeks.filter((week) => {
      const reason = problem(week);
      if (reason) dropped.push({ weekStart: week.weekStart, reason });
      return !reason;
    });

  const plausible = keep(file.weeks, (week) => {
    const start = Date.parse(week.weekStart);
    if (start + 7 * DAY_MS > exported) return 'the week was not over';
    if (start < oldest.getTime()) {
      return `older than ${RETENTION_MONTHS} months`;
    }
    if (week.capReached) return 'the collector hit its cap';
    return (
      reportShare(week) > MAX_REPORT_SHARE &&
      'more reports than half of the weekly users'
    );
  });

  const usual = median(plausible.map(reportShare));
  const used =
    plausible.length < MIN_WEEKS
      ? plausible
      : keep(plausible, (week) => {
          const jump = reportShare(week) / usual;
          return (
            (jump > MAX_JUMP || jump < 1 / MAX_JUMP) &&
            `over ${MAX_JUMP} times ${jump > 1 ? 'more' : 'fewer'} reports per user than usual`
          );
        });
  dropped.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
  return { used, dropped };
}

export interface Rate {
  share: number;
  /** 95% range. */
  low: number;
  high: number;
  reports: number;
}

/**
 * A share with its 95% range (Wilson), or null below the minimum.
 *
 * Nothing tells us which reports come from the same person, and somebody who
 * corrects Taber one week probably does so the next. In the worst case each
 * person says the same every week. The range therefore counts only the average
 * reports per week, which is as wide as that worst case can make it.
 */
export function rate(
  matching: number,
  reports: number,
  weeks: number
): Rate | null {
  if (reports < MIN_REPORTS) return null;
  const share = matching / reports;
  const people = reports / weeks;
  const z = 1.96;
  const scale = 1 + z ** 2 / people;
  const center = (share + z ** 2 / (2 * people)) / scale;
  const margin =
    (z / scale) *
    Math.sqrt((share * (1 - share)) / people + z ** 2 / (4 * people ** 2));
  return {
    share,
    low: Math.max(0, center - margin),
    high: Math.min(1, center + margin),
    reports,
  };
}

const CORRECTIONS = {
  movedOut: 'tabsMovedOutByTabsGrouped',
  movedIn: 'tabsMovedInByTabsGrouped',
  ungrouped: 'groupsUngroupedByTabsGrouped',
} as const;

export type Correction = keyof typeof CORRECTIONS;

export interface VersionEvidence {
  tuning: number;
  reports: number;
  weeks: number;
  /**
   * Share of reports with at least one correction, out of those in which Taber
   * grouped a tab. Null when too few did.
   */
  corrections: Record<Correction, Rate | null>;
  /** The same by number of tabs grouped. */
  byTabsGrouped: Array<{
    tabsGrouped: string;
    corrections: Record<Correction, Rate | null>;
  }>;
  ungroupedAll: Rate;
  renamed: Rate;
  regrouped: Rate;
  /** Keyword titles were used at least once. */
  fallback: Rate;
  lowerThreshold: Rate;
  higherThreshold: Rate;
  /** Slowest run of the week: 5 seconds for titles, 1 second for grouping. */
  slowTitles: Rate;
  slowGrouping: Rate;
}

function correctionRates(
  totals: VersionTotals,
  weeks: number,
  buckets: readonly string[]
): Record<Correction, Rate | null> {
  const inBuckets = (row: Counts) =>
    buckets.reduce((sum, bucket) => sum + row[bucket], 0);
  const reports = inBuckets(totals.fields.tabsGrouped);
  return Object.fromEntries(
    Object.entries(CORRECTIONS).map(([name, pair]) => [
      name,
      rate(reports - inBuckets(totals.pairs[pair]['0']), reports, weeks),
    ])
  ) as Record<Correction, Rate | null>;
}

function describeVersion(
  totals: VersionTotals,
  weeks: number
): VersionEvidence {
  const share = (field: Field, ...labels: string[]) =>
    rate(
      labels.reduce((sum, label) => sum + totals.fields[field][label], 0),
      totals.reports,
      weeks
    )!;
  const someTabs = FIELDS.tabsGrouped.slice(1);
  const some = FIELDS.regroups.slice(1);
  return {
    tuning: totals.tuning,
    reports: totals.reports,
    weeks,
    corrections: correctionRates(totals, weeks, someTabs),
    byTabsGrouped: someTabs.map((bucket) => ({
      tabsGrouped: bucket,
      corrections: correctionRates(totals, weeks, [bucket]),
    })),
    ungroupedAll: share('ungroupAll', ...some),
    renamed: share('groupsRenamed', ...some),
    regrouped: share('regroups', ...some),
    fallback: share('titles', 'fallback'),
    lowerThreshold: share('threshold', 'lower'),
    higherThreshold: share('threshold', 'higher'),
    slowTitles: share('titleMs', '5000+'),
    slowGrouping: share('groupingMs', '1000-4999', '5000+'),
  };
}

/** Evidence by tuning version, oldest first. Versions below the minimum are out. */
export function pool(weeks: WeekTotals[]): VersionEvidence[] {
  const all = weeks.flatMap(({ versions }) => versions);
  return [...new Set(all.map(({ tuning }) => tuning))]
    .sort((a, b) => a - b)
    .flatMap((tuning) => {
      const some = all.filter((totals) => totals.tuning === tuning);
      const totals = addTotals(some);
      return totals.reports < MIN_REPORTS
        ? []
        : [describeVersion(totals, some.length)];
    });
}

export interface Difference {
  change: number;
  low: number;
  high: number;
}

/** The change from one rate to another, with its 95% range (Newcombe). */
export function difference(before: Rate, after: Rate): Difference {
  const change = after.share - before.share;
  return {
    change,
    low:
      change - Math.hypot(after.share - after.low, before.high - before.share),
    high:
      change + Math.hypot(after.high - after.share, before.share - before.low),
  };
}
