import { readFileSync } from 'fs';
import { join } from 'path';
import {
  MINILM_HOST_MU,
  MINILM_MODEL_ID,
  MINILM_SIMILARITY_CONFIG,
} from '../../background/embeddings';
import { DEFAULT_SETTINGS } from '../../background/storage';
import {
  buildReport,
  newTotals,
  parseReport,
  TUNING_VERSION,
  type UsageReport,
  type UsageTotals,
} from '../usage-data';

const report: UsageReport = {
  schema: 1,
  extension: '1.0.0',
  tuning: TUNING_VERSION,
  threshold: 'default',
  titles: 'model',
  tabs: '25-49',
  groups: '3-5',
  tabsGrouped: '10-29',
  tabsMovedOut: '1-2',
  tabsMovedIn: '0',
  groupsRenamed: '0',
  groupsUngrouped: '1-2',
  ungroupAll: '0',
  regroups: '3-5',
  titleMs: '200-999',
  groupingMs: '0-49',
};

const PRIVATE_VALUES: [string, unknown][] = [
  ['a title', 'Divorce lawyer near me - Google Search'],
  ['a title that starts like a bucket', '1-2 bedroom flats to rent'],
  ['a URL', 'https://bank.example/accounts/12345678?token=abc'],
  ['a domain', 'bank.example'],
  ['an IP address with a port', '192.168.0.1:8080'],
  ['a group name', 'Medical'],
  ['a vector', [0.0123, -0.4567, 0.0891]],
  ['a typed vector', Float32Array.from([0.0123, -0.4567])],
  ['a vector as text', '0.0123,-0.4567,0.0891'],
  ['an exact count', 37],
  ['a user id', '6f1c1c0e-6a0e-4a53-9f3c-1f0f5d1f9a77'],
  ['a nested object', { title: 'Medical' }],
  ['a list holding a listed value', ['1-2']],
  ['nothing', undefined],
];

const FIELDS = Object.keys(report) as (keyof UsageReport)[];

describe('parseReport', () => {
  it('should accept a report made only of listed values', () => {
    expect(parseReport(report)).toEqual(report);
    expect(parseReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
  });

  describe.each(FIELDS)('%s', (field) => {
    it.each(PRIVATE_VALUES)('should reject %s', (_name, value) => {
      expect(parseReport({ ...report, [field]: value })).toBeNull();
    });

    it('should be required', () => {
      const { [field]: _removed, ...rest } = report;
      expect(parseReport(rest)).toBeNull();
    });
  });

  it.each(['title', 'url', 'domain', 'groupName', 'vector', 'userId'])(
    'should reject an extra %s field',
    (field) => {
      expect(parseReport({ ...report, [field]: '1-2' })).toBeNull();
    }
  );

  it('should reject fields that JSON would hide', () => {
    expect(parseReport({ ...report, [Symbol('title')]: 'x' })).toBeNull();
    expect(
      parseReport(
        Object.defineProperty({ ...report }, 'title', { value: 'Medical' })
      )
    ).toBeNull();
  });

  it.each([null, undefined, 'Medical', 7, [], [report]])(
    'should reject %p',
    (value) => {
      expect(parseReport(value)).toBeNull();
    }
  );
});

describe('buildReport', () => {
  const totals = (changes: Partial<UsageTotals> = {}): UsageTotals => ({
    ...newTotals('1.0.0', 0),
    threshold: 'default',
    ...changes,
  });

  it('should have nothing to report before the first grouping run', () => {
    expect(buildReport(newTotals('1.0.0', 0))).toBeNull();
  });

  it('should report ranges instead of exact totals', () => {
    expect(
      buildReport(
        totals({
          usedFallback: true,
          tabs: [1, 0, 4, 2, 0],
          groups: [0, 1, 6, 0, 0],
          tabsGrouped: 100,
          tabsMovedOut: 2,
          tabsMovedIn: 3,
          groupsRenamed: 6,
          groupsUngrouped: 1,
          ungroupAll: 10,
          regroups: 500,
          titleMs: 199.9,
          groupingMs: 200,
        })
      )
    ).toEqual({
      schema: 1,
      extension: '1.0.0',
      tuning: TUNING_VERSION,
      threshold: 'default',
      titles: 'fallback',
      tabs: '25-49',
      groups: '3-5',
      tabsGrouped: '100+',
      tabsMovedOut: '1-2',
      tabsMovedIn: '3-5',
      groupsRenamed: '6-10',
      groupsUngrouped: '1-2',
      ungroupAll: '6-10',
      regroups: '11+',
      titleMs: '50-199',
      groupingMs: '200-999',
    });
  });

  it('should not report when stored totals hold private text', () => {
    const text = 'https://bank.example/Medical' as never;
    for (const field of Object.keys(totals()) as (keyof UsageTotals)[]) {
      const built = buildReport(totals({ [field]: text }));
      expect(JSON.stringify(built)).not.toMatch(/bank|medical/i);
    }
  });
});

describe('usage data limits', () => {
  // Reports are compared by tuning version. If this fails because grouping was
  // retuned, bump TUNING_VERSION and update the values here together.
  it('should tie the tuning version to the values that decide grouping', () => {
    expect({
      TUNING_VERSION,
      MINILM_MODEL_ID,
      MINILM_HOST_MU,
      MINILM_SIMILARITY_CONFIG,
      threshold: DEFAULT_SETTINGS.threshold,
    }).toMatchInlineSnapshot(`
      {
        "MINILM_HOST_MU": 0.07832073204716562,
        "MINILM_MODEL_ID": "Xenova/all-MiniLM-L6-v2",
        "MINILM_SIMILARITY_CONFIG": {
          "domainWeight": 0.2,
          "projectWeight": 0.5,
          "switchWeight": 0.1,
          "temporalWeight": 0,
          "titleWeight": 0.7,
        },
        "TUNING_VERSION": 2,
        "threshold": 0.325,
      }
    `);
  });

  it('should have no way to send anything', () => {
    for (const file of [
      'lib/usage-data.ts',
      'background/usageData.ts',
      'components/UsageData.tsx',
    ]) {
      const source = readFileSync(join(__dirname, '../..', file), 'utf8');
      expect(source).not.toMatch(
        /https?:|fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/
      );
    }
  });
});
