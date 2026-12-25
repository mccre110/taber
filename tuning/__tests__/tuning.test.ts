import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { QualityChange } from '../../bench/compare';
import { MINILM_SIMILARITY_CONFIG } from '../../src/background/embeddings';
import { DEFAULT_SETTINGS, loadSettings } from '../../src/background/storage';
import {
  buildReport,
  newTotals,
  parseReport,
  TUNING_VERSION,
} from '../../src/lib/usage-data';
import { diagnose } from '../candidates';
import { evaluate, judge, type Suite } from '../evaluate';
import { difference, pool, rate, selectWeeks } from '../evidence';
import { runPipeline } from '../pipeline';
import { pipelineReport } from '../report';
import {
  BOUNDS,
  editSettings,
  readTuning,
  type SettingsChange,
  type Tuning,
} from '../settings';
import { CASES } from '../synthetic';
import {
  countReport,
  emptyTotals,
  FIELDS,
  parseTotals,
  type Field,
  type UsageTotalsFile,
} from '../totals';

const ROOT = path.join(__dirname, '../..');
const current: Tuning = {
  version: TUNING_VERSION,
  settings: {
    threshold: 0.4,
    'title-weight': 0.7,
    'site-weight': 0.2,
    'switch-weight': 0.1,
  },
};

type Scores = { f1: number; wrong: number };

/** Three browsers that all move with the average. */
function quality(base: Scores, head: Scores): QualityChange {
  const scores = ({ f1, wrong }: Scores) => ({ bCubedF1: f1, wrong });
  const gain = head.f1 - base.f1;
  return {
    split: 'tune',
    base: scores(base),
    head: scores(head),
    better: gain > 0.005 ? ['bCubedF1'] : [],
    worse: gain < -0.005 ? ['bCubedF1'] : [],
    changed:
      gain === 0 ? [] : [1, 2, 3].map(() => ({ base: base.f1, head: head.f1 })),
  } as unknown as QualityChange;
}

const BASE: Scores = { f1: 0.7, wrong: 10 };

function fakeSuite(
  tune: (change: SettingsChange) => Scores,
  heldout: Scores = { f1: 0.75, wrong: 10 },
  slower: string[] = []
) {
  const suite = {
    tune: jest.fn(async (changes: SettingsChange[]) =>
      changes.map((change) => quality(BASE, tune(change)))
    ),
    confirm: jest.fn(async () => ({ quality: quality(BASE, heldout), slower })),
  };
  return suite satisfies Suite;
}

// Tests break the format on purpose.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Untyped = any;

const edit = (file: UsageTotalsFile, change: (copy: Untyped) => void) => {
  const copy = JSON.parse(JSON.stringify(file));
  change(copy);
  return copy;
};

describe('totals format', () => {
  const file = CASES.noise.build();

  it('lists the same values as the usage report', () => {
    const base = buildReport({
      ...newTotals('1.0.0', 0),
      threshold: 'default',
    });
    const seen = new Map<Field, Set<string>>();
    for (let value = 0; value <= 6000; value += value < 120 ? 1 : 40) {
      const report = buildReport({
        ...newTotals('1.0.0', 0),
        threshold: 'default',
        tabsGrouped: value,
        tabsMovedOut: value,
        tabsMovedIn: value,
        groupsRenamed: value,
        groupsUngrouped: value,
        ungroupAll: value,
        regroups: value,
        titleMs: value,
        groupingMs: value,
        tabs: FIELDS.tabs.map((_, i) => (i === value ? 1 : 0)),
        groups: FIELDS.groups.map((_, i) => (i === value ? 1 : 0)),
      })!;
      for (const field of Object.keys(FIELDS) as Field[]) {
        seen.set(field, (seen.get(field) ?? new Set()).add(report[field]));
      }
    }
    for (const [field, labels] of Object.entries(FIELDS)) {
      for (const label of labels) {
        expect(parseReport({ ...base, [field]: label })).not.toBeNull();
      }
      if (field !== 'threshold' && field !== 'titles') {
        expect([...seen.get(field as Field)!]).toEqual([...labels]);
      }
    }
    // Every field of the report has a place in the totals.
    expect(Object.keys(base!).sort()).toEqual(
      [...Object.keys(FIELDS), 'schema', 'tuning', 'extension'].sort()
    );
  });

  it('accepts what a collector would count', () => {
    expect(parseTotals(JSON.parse(JSON.stringify(file)))).toEqual(file);
  });

  const invalid: Array<[string, (copy: Untyped) => void, string]> = [
    ['another format', (f) => (f.format = 'x'), 'format'],
    ['another format version', (f) => (f.formatVersion = 2), 'formatVersion'],
    ['a field of its own', (f) => (f.note = 'x'), 'not in the format'],
    [
      'a single report',
      (f) => (f.weeks[0].versions[0].report = {}),
      'not in the format',
    ],
    [
      'an unknown pair',
      (f) => (f.weeks[0].versions[0].pairs.tabsByTitles = {}),
      'not in the format',
    ],
    [
      'a label that is not listed',
      (f) => (f.weeks[0].versions[0].fields.tabs['bank.example'] = 1),
      'not in the format',
    ],
    [
      'a missing counter',
      (f) => delete f.weeks[0].versions[0].fields.tabs['0-9'],
      'lacks "0-9"',
    ],
    [
      'a negative counter',
      (f) => (f.weeks[0].versions[0].fields.tabs['0-9'] = -1),
      'whole number',
    ],
    [
      'counters that do not add up',
      (f) => (f.weeks[0].versions[0].fields.tabs['0-9'] += 1),
      'does not add up',
    ],
    [
      'a pair that disagrees with its fields',
      (f) => {
        const pair = f.weeks[0].versions[0].pairs.tabsMovedOutByTabsGrouped;
        pair['0']['1-9'] -= 1;
        pair['1-2']['1-9'] += 1;
      },
      'does not match',
    ],
    [
      'an extension version with letters',
      (f) => (f.weeks[0].versions[0].extension = { 'bank.example': 1 }),
      'version numbers',
    ],
    [
      'a repeated week',
      (f) => (f.weeks[1].weekStart = f.weeks[0].weekStart),
      'in order',
    ],
    [
      'a week from Tuesday',
      (f) => (f.weeks[0].weekStart = '2001-01-02'),
      'Monday',
    ],
    ['an unknown source', (f) => (f.source = 'other'), 'source'],
  ];

  it.each(invalid)('refuses %s', (_name, change, message) => {
    expect(() => parseTotals(edit(file, change))).toThrow(message);
  });

  it('never repeats an unexpected value in its message', () => {
    const changes: Array<(f: Untyped) => void> = [
      (f) => (f.weeks[0].versions[0].fields.tabs['Divorce lawyer'] = 1),
      (f) => (f.weeks[0].weekStart = 'Divorce lawyer'),
      (f) => (f.weeks[0].versions[0].extension = { 'Divorce lawyer': 1 }),
    ];
    for (const change of changes) {
      let message = '';
      try {
        parseTotals(edit(file, change));
      } catch (error) {
        message = (error as Error).message;
      }
      expect(message).toMatch(/^Invalid totals/);
      expect(message).not.toMatch(/divorce/i);
    }
  });

  it('does not take synthetic totals for real ones', () => {
    const relabeled = edit(file, (f) => (f.source = 'collector'));
    expect(() => parseTotals(relabeled)).toThrow('before Taber could collect');
    const redated = edit(file, (f) => (f.weeks[0].weekStart = '2027-01-04'));
    expect(() => parseTotals(redated)).toThrow('must be in 2001');
  });
});

describe('weeks', () => {
  const reasons = (change: (copy: UsageTotalsFile) => void) =>
    selectWeeks(edit(CASES.noise.build(), change)).dropped;

  it('keeps ordinary weeks', () => {
    expect(reasons(() => {})).toEqual([]);
  });

  it.each<[string, (f: UsageTotalsFile) => void, RegExp]>([
    ['the cap', (f) => (f.weeks[2].capReached = true), /cap/],
    ['too many', (f) => (f.weeks[2].weeklyUsers = 300), /half/],
    ['no users', (f) => (f.weeks[2].weeklyUsers = 0), /half/],
    ['a jump', (f) => (f.weeks[2].weeklyUsers = 500), /more reports/],
    ['an outage', (f) => (f.weeks[2].weeklyUsers = 9000), /fewer reports/],
  ])('leaves out a week with %s', (_name, change, reason) => {
    expect(reasons(change)).toEqual([
      { weekStart: '2001-01-15', reason: expect.stringMatching(reason) },
    ]);
  });

  it('leaves out unfinished weeks and weeks past the retention', () => {
    expect(reasons((f) => (f.exportedAt = '2001-02-25'))).toEqual([
      { weekStart: '2001-02-19', reason: 'the week was not over' },
    ]);
    expect(reasons((f) => (f.exportedAt = '2002-01-05'))).toEqual([
      { weekStart: '2001-01-01', reason: 'older than 12 months' },
    ]);
  });
});

describe('evidence', () => {
  it('gives no rate below 50 reports', () => {
    expect(rate(20, 49, 1)).toBeNull();
    expect(rate(20, 50, 1)).not.toBeNull();
  });

  it('gives the Wilson range of one week', () => {
    const { low, high } = rate(20, 100, 1)!;
    expect(low).toBeCloseTo(0.1334, 3);
    expect(high).toBeCloseTo(0.2888, 3);
  });

  it('does not get surer from the same number of people over more weeks', () => {
    const [once, often] = [rate(20, 100, 1)!, rate(160, 800, 8)!];
    expect(often.low).toBeCloseTo(once.low, 9);
    expect(often.high).toBeCloseTo(once.high, 9);
  });

  it('pools weeks to reach the minimum, per tuning version', () => {
    const report = buildReport({
      ...newTotals('1.0.0', 0),
      threshold: 'default',
      tabsGrouped: 5,
    })!;
    const week = (tuning: number, reports: number) => {
      const totals = emptyTotals(tuning);
      for (let i = 0; i < reports; i++) countReport(totals, report);
      return totals;
    };
    const weeks = [1, 2].map((i) => ({
      weekStart: `2001-01-0${i}`,
      capReached: false,
      weeklyUsers: 100,
      versions: [week(1, 24), week(2, 25)],
    }));
    expect(pool(weeks).map(({ tuning, reports }) => [tuning, reports])).toEqual(
      [[2, 50]]
    );
  });

  it('tells a clear change between versions from an unclear one', () => {
    const before = rate(100, 1000, 1)!;
    expect(difference(before, rate(200, 1000, 1)!).low).toBeGreaterThan(0);
    expect(difference(before, rate(105, 1000, 1)!).low).toBeLessThan(0);
  });
});

describe('candidate rules', () => {
  const evidenceOf = (name: string) => pool(CASES[name].build().weeks).at(-1)!;
  const { settings } = current;

  it('raises the threshold in two steps when people move tabs out', () => {
    expect(diagnose(evidenceOf('too-loose'), settings).candidates).toEqual([
      { threshold: 0.425 },
      { threshold: 0.45 },
    ]);
  });

  it('lowers it when people move tabs in, down to the lowest allowed', () => {
    const tight = evidenceOf('too-tight');
    expect(diagnose(tight, settings).candidates).toEqual([
      { threshold: 0.375 },
      { threshold: 0.35 },
    ]);
    expect(
      diagnose(tight, { ...settings, threshold: 0.325 }).candidates
    ).toEqual([{ threshold: 0.3 }]);
    expect(diagnose(tight, { ...settings, threshold: 0.3 }).candidates).toEqual(
      []
    );
  });

  it('shifts weight between signals when groups are wrong', () => {
    const { candidates } = diagnose(evidenceOf('wrong-groups'), settings);
    expect(candidates).toHaveLength(6);
    for (const change of candidates) {
      const total = (['title-weight', 'site-weight', 'switch-weight'] as const)
        .map((name) => change[name] ?? settings[name])
        .reduce((sum, weight) => sum + weight, 0);
      expect(total).toBeCloseTo(1, 9);
    }
  });

  it('does nothing when the reports are about something else', () => {
    const loose = evidenceOf('too-loose');
    const all = { ...loose.fallback, share: 0.6 };
    for (const change of [
      { fallback: all },
      { higherThreshold: all },
      { weeks: 3 },
    ]) {
      expect(
        diagnose({ ...loose, ...change }, settings).candidates
      ).toHaveLength(0);
    }
  });
});

describe('pass rule', () => {
  const lower: SettingsChange[] = [{ threshold: 0.375 }, { threshold: 0.35 }];

  it('accepts a clear gain with no more wrong tabs', () => {
    expect(judge(quality(BASE, { f1: 0.71, wrong: 10 }))).toEqual([]);
  });

  it('refuses any extra wrong tab, however large the gain', () => {
    expect(judge(quality(BASE, { f1: 0.9, wrong: 10.5 }))).toEqual([
      'more wrong tabs',
    ]);
  });

  it('refuses a gain within the tolerance, or from a minority', () => {
    expect(judge(quality(BASE, { f1: 0.704, wrong: 5 }))).toEqual([
      'no clear gain',
    ]);
    const one = quality(BASE, { f1: 0.8, wrong: 5 });
    one.changed[1].head = one.changed[2].head = 0.6;
    expect(judge(one)).toEqual(['helps no more than it hurts']);
  });

  it('refuses a gain that costs another score', () => {
    const mixed = quality(BASE, { f1: 0.8, wrong: 5 });
    mixed.worse.push('ari');
    expect(judge(mixed)).toEqual(['worse ari']);
  });

  it('prefers the smaller step when two gains are too close to tell', async () => {
    const close = fakeSuite(({ threshold }) => ({
      f1: threshold === 0.35 ? 0.733 : 0.73,
      wrong: 10,
    }));
    const result = await evaluate(lower, current.settings, close);
    expect(result.winner).toEqual({ threshold: 0.375 });

    const apart = fakeSuite(({ threshold }) => ({
      f1: threshold === 0.35 ? 0.74 : 0.73,
      wrong: 10,
    }));
    expect((await evaluate(lower, current.settings, apart)).winner).toEqual({
      threshold: 0.35,
    });
  });

  it('uses the held-out sets once, and only for the winner', async () => {
    const failing = fakeSuite(() => ({ f1: 0.75, wrong: 10 }), {
      f1: 0.75,
      wrong: 11,
    });
    const result = await evaluate(lower, current.settings, failing);
    expect(failing.confirm).toHaveBeenCalledTimes(1);
    expect(result.winner).toBeUndefined();

    const hopeless = fakeSuite(() => BASE);
    await evaluate(lower, current.settings, hopeless);
    expect(hopeless.confirm).not.toHaveBeenCalled();
  });

  it('refuses a confirmed slowdown', async () => {
    const slow = fakeSuite(() => ({ f1: 0.75, wrong: 9 }), undefined, [
      'cycle',
    ]);
    const result = await evaluate(lower, current.settings, slow);
    expect(result.heldout!.problems).toEqual(['slower: cycle']);
    expect(result.winner).toBeUndefined();
  });
});

describe('synthetic cases', () => {
  const good = () => fakeSuite(() => ({ f1: 0.75, wrong: 9 }));

  it('are all marked as synthetic', () => {
    for (const { build } of Object.values(CASES)) {
      expect(build().source).toBe('synthetic');
    }
  });

  // The benchmark decides the other cases. `npm run tune:synthetic` runs it.
  it.each(['noise', 'too-few-reports', 'poisoned-weeks'])(
    '%s never reaches the benchmark',
    async (name) => {
      const suite = good();
      const file = parseTotals(CASES[name].build());
      const result = await runPipeline(file, current, suite);
      expect(result.outcome).toBe(CASES[name].expected);
      expect(suite.tune).not.toHaveBeenCalled();
    }
  );

  it('poisoned weeks would have mattered if they had stayed', () => {
    const [evidence] = pool(CASES['poisoned-weeks'].build().weeks);
    expect(
      diagnose(evidence, current.settings).candidates.length
    ).toBeGreaterThan(0);
  });

  it('refuses edited counters', () => {
    expect(() => parseTotals(CASES['edited-counters'].build())).toThrow(
      'does not add up'
    );
  });

  it('shows no numbers from too few reports', async () => {
    const file = parseTotals(CASES['too-few-reports'].build());
    const result = await runPipeline(file, current, good());
    expect(result.evidence).toBeUndefined();
    const report = pipelineReport(result, { code: 'x', embeddings: 'x' });
    expect(report).toContain('no numbers are shown');
    expect(report).not.toContain('%');
  });

  it('proposes a new version, and says that the data is made up', async () => {
    const file = parseTotals(CASES['too-loose'].build());
    const result = await runPipeline(file, current, good());
    expect(result).toMatchObject({
      outcome: 'change',
      synthetic: true,
      proposal: {
        change: { threshold: 0.425 },
        version: TUNING_VERSION + 1,
      },
    });
    const report = pipelineReport(result, { code: 'x', embeddings: 'x' });
    expect(report).toMatch(/^> \*\*SYNTHETIC DATA/);
    expect(report).toContain('none can be applied');
  });

  it('compares a release with the one before it', async () => {
    const file = parseTotals(CASES['worse-release'].build());
    const result = await runPipeline(file, { ...current, version: 2 }, good());
    expect(result.previous?.tuning).toBe(1);
    expect(result.proposal?.version).toBe(3);
    const report = pipelineReport(result, { code: 'x', embeddings: 'x' });
    expect(report).toMatch(/Moved a tab out .* more common \|/);
  });

  it('refuses code that is older than the totals', async () => {
    const file = parseTotals(CASES['worse-release'].build());
    const old = { ...current, version: 1 };
    await expect(runPipeline(file, old, good())).rejects.toThrow(
      'under a new version'
    );
  });

  it('can never be applied', () => {
    const { status, stderr } = spawnSync(
      process.execPath,
      [
        '--import',
        './bench/register.mjs',
        'tuning/cli.ts',
        'run',
        '--synthetic',
        'site-weight-too-high',
        '--apply',
      ],
      { cwd: ROOT, encoding: 'utf8' }
    );
    expect(stderr).toContain('Refused: these totals are synthetic');
    expect(status).toBe(2);
  });
});

describe('settings', () => {
  const real = readTuning(ROOT);

  it('reads the settings that Taber uses, everywhere they are written', () => {
    expect(real).toEqual({
      version: TUNING_VERSION,
      settings: {
        threshold: DEFAULT_SETTINGS.threshold,
        'title-weight': MINILM_SIMILARITY_CONFIG.titleWeight,
        'site-weight': MINILM_SIMILARITY_CONFIG.domainWeight,
        'switch-weight': MINILM_SIMILARITY_CONFIG.switchWeight,
      },
    });
  });

  it('keeps the threshold within what people can choose', async () => {
    for (const [asked, bound] of [
      [0, BOUNDS.threshold[0]],
      [1, BOUNDS.threshold[1]],
    ]) {
      (chrome.storage.local.get as jest.Mock).mockResolvedValueOnce({
        clusteringSettings: { threshold: asked },
      });
      expect((await loadSettings()).threshold).toBe(bound);
    }
  });

  it('writes a change everywhere, with the next version', () => {
    const files = editSettings(ROOT, { threshold: 0.35 });
    expect([...files.keys()].sort()).toEqual([
      'README.md',
      'site/src/components/tab-demo.tsx',
      'src/background/clustering.ts',
      'src/background/storage.ts',
      'src/components/Settings.tsx',
      'src/components/__tests__/Settings.test.tsx',
      'src/lib/__tests__/usage-data.test.ts',
      'src/lib/usage-data.ts',
    ]);
    expect(files.get('src/background/storage.ts')).toContain(
      'threshold: 0.35,'
    );
    expect(files.get('src/lib/usage-data.ts')).toContain(
      `TUNING_VERSION = ${real.version + 1};`
    );
  });

  it('refuses values out of range and weights that do not add up', () => {
    expect(() => editSettings(ROOT, { threshold: 0.2 })).toThrow('0.3 to 0.6');
    expect(() => editSettings(ROOT, { 'title-weight': 0.9 })).toThrow('add up');
  });
});

describe('workflow', () => {
  const workflow = readFileSync(
    path.join(ROOT, '.github/workflows/tuning.yml'),
    'utf8'
  );

  it('starts by hand only and can only read', () => {
    expect(workflow).toMatch(/\non:\n {2}workflow_dispatch:\n/);
    expect(workflow).not.toMatch(
      /schedule:|pull_request|push:|: write|secrets\./
    );
    expect(workflow).toMatch(/\npermissions:\n {2}contents: read\n/);
  });

  it('offers every synthetic case', () => {
    for (const name of Object.keys(CASES)) {
      expect(workflow).toContain(`          - ${name}\n`);
    }
  });
});
