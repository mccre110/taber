// Made-up totals with a known problem, to check how the pipeline reacts. They
// are counted from made-up reports, week by week, as a collector would.
import { seededRandom, seedFrom, type Random } from '../bench/fixtures';
import { buildReport, newTotals, TUNING_VERSION } from '../src/lib/usage-data';
import type { Outcome } from './pipeline';
import type { SettingsChange } from './settings';
import {
  countReport,
  DAY_MS,
  emptyTotals,
  FORMAT,
  FORMAT_VERSION,
  type UsageTotalsFile,
  type VersionTotals,
} from './totals';

/** Average number of corrections in a week, for the average person. */
interface Behavior {
  movedOut: number;
  movedIn: number;
  ungrouped: number;
}

export interface SyntheticCase {
  about: string;
  /**
   * What the run takes for the current settings. A problem that Taber does not
   * have can only be solved in a copy of Taber that has it.
   */
  pretend?: { version?: number; settings?: SettingsChange };
  /** `refused` means the file itself is turned down. */
  expected: Outcome | 'refused';
  build: () => UsageTotalsFile;
}

const FIRST_MONDAY = Date.UTC(2001, 0, 1);
const WEEKLY_USERS = 2000;
const HAPPY: Behavior = { movedOut: 0.08, movedIn: 0.08, ungrouped: 0.03 };

function poisson(mean: number, random: Random): number {
  let count = 0;
  for (let p = random(); p > Math.exp(-mean); p *= random()) count += 1;
  return count;
}

interface Phase {
  tuning?: number;
  weeks: number;
  /** People who share usage data. */
  people: number;
  behavior: Behavior;
}

function totalsFrom(name: string, phases: Phase[]): UsageTotalsFile {
  const random = seededRandom(seedFrom(`synthetic ${name}`));
  const weeks: UsageTotalsFile['weeks'] = [];
  for (const {
    tuning = TUNING_VERSION,
    weeks: length,
    people,
    behavior,
  } of phases) {
    // Some people correct a lot, every week. That is what makes weeks alike.
    const crowd = Array.from({ length: people }, () => ({
      eagerness: -Math.log(1 - random()),
      tabs: Math.floor(5 + 60 * random() ** 2),
      fallback: random() < 0.04,
      threshold: random(),
    }));
    for (let i = 0; i < length; i++) {
      const totals = emptyTotals(tuning);
      for (const { eagerness, tabs, fallback, threshold } of crowd) {
        if (random() > 0.85) continue;
        const often = (mean: number) => poisson(mean * eagerness, random);
        const report = buildReport({
          ...newTotals('1.1.0', 0),
          threshold:
            threshold < 0.04 ? 'lower' : threshold < 0.1 ? 'higher' : 'default',
          usedFallback: fallback,
          tabs: [9, 24, 49, 99, Infinity].map((most, bucket, all) =>
            tabs <= most && tabs > (all[bucket - 1] ?? -1) ? 1 : 0
          ),
          groups: [0, 1, 0, 0, 0],
          tabsGrouped: Math.round(tabs * random()),
          tabsMovedOut: often(behavior.movedOut),
          tabsMovedIn: often(behavior.movedIn),
          groupsUngrouped: often(behavior.ungrouped),
          groupsRenamed: often(0.05),
          ungroupAll: often(0.03),
          regroups: often(0.5),
          titleMs: 20 * tabs * random(),
          groupingMs: 0.02 * tabs ** 2,
        });
        countReport(totals, report!);
      }
      weeks.push({
        weekStart: new Date(FIRST_MONDAY + weeks.length * 7 * DAY_MS)
          .toISOString()
          .slice(0, 10),
        capReached: false,
        weeklyUsers: WEEKLY_USERS + Math.round(100 * random()),
        versions: [totals],
      });
    }
  }
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    source: 'synthetic',
    exportedAt: new Date(FIRST_MONDAY + weeks.length * 7 * DAY_MS)
      .toISOString()
      .slice(0, 10),
    weeks,
  };
}

/** Fake reports that all claim the same: tabs had to be moved in. */
function addFakes(totals: VersionTotals, count: number): void {
  const report = buildReport({
    ...newTotals('1.1.0', 0),
    threshold: 'default',
    tabs: [0, 1, 0, 0, 0],
    groups: [0, 1, 0, 0, 0],
    tabsGrouped: 10,
    tabsMovedIn: 20,
  })!;
  for (let i = 0; i < count; i++) countReport(totals, report);
}

const WRONG: Behavior = { movedOut: 0.7, movedIn: 0.7, ungrouped: 0.5 };
const LOOSE: Behavior = { ...HAPPY, movedOut: 0.9 };
const TIGHT: Behavior = { ...HAPPY, movedIn: 0.9 };

export const CASES: Record<string, SyntheticCase> = {
  'too-loose': {
    about:
      'The threshold is too loose at 0.3, and people move tabs out. 0.325 wins on the tuning sets but not on the held-out sets.',
    pretend: { settings: { threshold: 0.3 } },
    expected: 'not-confirmed',
    build: () =>
      totalsFrom('too-loose', [{ weeks: 8, people: 240, behavior: LOOSE }]),
  },
  'too-tight': {
    about:
      'The threshold is too tight at 0.45, and people move tabs in. 0.4 wins on the tuning sets but puts more held-out tabs in wrong groups.',
    pretend: { settings: { threshold: 0.45 } },
    expected: 'not-confirmed',
    build: () =>
      totalsFrom('too-tight', [{ weeks: 8, people: 240, behavior: TIGHT }]),
  },
  'too-tight-wrong-tabs': {
    about:
      'The threshold is too tight at 0.4, but every lower one puts more tabs in wrong groups.',
    pretend: { settings: { threshold: 0.4 } },
    expected: 'not-better',
    build: () =>
      totalsFrom('too-tight', [{ weeks: 8, people: 240, behavior: TIGHT }]),
  },
  'site-weight-too-high': {
    about:
      'The site weighs far too much, at 0.4, so tabs of one site end up together whatever they are about.',
    pretend: { settings: { 'title-weight': 0.5, 'site-weight': 0.4 } },
    expected: 'change',
    build: () =>
      totalsFrom('wrong-groups', [{ weeks: 8, people: 240, behavior: WRONG }]),
  },
  'wrong-groups': {
    about:
      'The same corrections with the real settings, where no other weights are clearly better.',
    expected: 'not-better',
    build: () =>
      totalsFrom('wrong-groups', [{ weeks: 8, people: 240, behavior: WRONG }]),
  },
  'worse-release': {
    about:
      'Version 2 lowered the threshold to 0.3, and corrections became more common. The report should point to a rollback.',
    pretend: { version: 2, settings: { threshold: 0.3 } },
    expected: 'not-confirmed',
    build: () =>
      totalsFrom('worse-release', [
        { tuning: 1, weeks: 6, people: 240, behavior: HAPPY },
        { tuning: 2, weeks: 6, people: 240, behavior: LOOSE },
      ]),
  },
  noise: {
    about: 'A few corrections of every kind, with no pattern.',
    expected: 'no-signal',
    build: () =>
      totalsFrom('noise', [{ weeks: 8, people: 240, behavior: HAPPY }]),
  },
  'too-few-reports': {
    about: 'A strong pattern, but fewer than 50 reports in total.',
    expected: 'too-few-reports',
    build: () =>
      totalsFrom('too-few-reports', [{ weeks: 5, people: 9, behavior: LOOSE }]),
  },
  'poisoned-weeks': {
    about:
      'Three weeks are full of fake reports: one over half of all users, one a sudden jump, one that hit the cap.',
    expected: 'no-signal',
    build: () => {
      const file = totalsFrom('poisoned-weeks', [
        { weeks: 10, people: 240, behavior: HAPPY },
      ]);
      addFakes(file.weeks[3].versions[0], 1500);
      addFakes(file.weeks[6].versions[0], 600);
      addFakes(file.weeks[8].versions[0], 300);
      file.weeks[8].capReached = true;
      return file;
    },
  },
  'poisoned-slowly': {
    about:
      'Fake reports every week, too few to stand out, that ask for a lower threshold.',
    expected: 'not-better',
    build: () => {
      const file = totalsFrom('poisoned-slowly', [
        { weeks: 8, people: 240, behavior: HAPPY },
      ]);
      for (const week of file.weeks) addFakes(week.versions[0], 150);
      return file;
    },
  },
  'edited-counters': {
    about: 'Somebody raised one counter by hand.',
    expected: 'refused',
    build: () => {
      const file = totalsFrom('edited-counters', [
        { weeks: 8, people: 240, behavior: HAPPY },
      ]);
      file.weeks[2].versions[0].fields.tabsMovedOut['11+'] += 400;
      return file;
    },
  },
};
