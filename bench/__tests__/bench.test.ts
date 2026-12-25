import path from 'node:path';
import { compareRuns } from '../compare';
import { loadFixtures } from '../fixtures';
import {
  adjustedRandIndex,
  bCubed,
  normalizedMutualInformation,
  pairwise,
  score,
  tabErrors,
} from '../metrics';
import { grid, parseOverrides, parseRange } from '../params';
import type { RunResult } from '../run';
import { compareSpeed, quantile } from '../stats';
import { markFrontier, type SweepPoint } from '../sweep';

jest.mock('../run', () => ({}));

const fixtures = loadFixtures(path.join(__dirname, '../fixtures'));

describe('metrics', () => {
  const truth = [0, 0, 1, 2];
  const found = [0, 0, 1, 1];

  it('matches worked examples', () => {
    expect(adjustedRandIndex(truth, found)).toBeCloseTo(0.5714, 4);
    expect(normalizedMutualInformation(truth, found)).toBeCloseTo(0.8, 6);
    expect(pairwise(truth, found)).toMatchObject({ precision: 0.5, recall: 1 });
    expect(bCubed(truth, found).f1).toBeCloseTo(0.8571, 4);
  });

  it('gives a perfect score to the same groups under other names', () => {
    const scores = score(['a', 'a', 'b', 'c'], [7, 7, 3, 1]);
    expect(scores).toMatchObject({ bCubedF1: 1, ari: 1, pairF1: 1, wrong: 0 });
    expect(scores.nmi).toBeCloseTo(1, 9);
  });

  it('scores one big group no better than chance', () => {
    expect(adjustedRandIndex([0, 0, 1, 1], [0, 0, 0, 0])).toBe(0);
    expect(normalizedMutualInformation([0, 0, 1, 1], [0, 0, 0, 0])).toBe(0);
  });

  it('counts tabs in a wrong group and tabs left out', () => {
    expect(tabErrors([0, 0, 0, 1], [5, 5, 5, 5])).toEqual({
      wrong: 1,
      missed: 0,
    });
    expect(tabErrors([0, 0, 0, 1], [5, 5, 6, 7])).toEqual({
      wrong: 0,
      missed: 1,
    });
  });
});

describe('fixtures', () => {
  it('builds the same browser every time', () => {
    const again = loadFixtures(path.join(__dirname, '../fixtures'));
    expect(again.hash).toBe(fixtures.hash);
    expect(again.scale('100')).toEqual(fixtures.scale('100'));
  });

  it('builds the requested size', () => {
    expect(fixtures.scale('250').tabs).toHaveLength(250);
    const windows = fixtures.scale('100x4').tabs.map((tab) => tab.windowId);
    expect(new Set(windows).size).toBe(4);
  });

  it('keeps held-out titles out of the tuning sets', () => {
    // Plain sites such as mail open in both.
    const titles = (split: 'tune' | 'heldout') =>
      new Set(
        fixtures[split].flatMap((scenario) =>
          scenario.tabs
            .filter((_, i) => !String(scenario.truth[i]).startsWith('-'))
            .map((tab) => tab.title)
        )
      );
    const tune = titles('tune');
    expect([...titles('heldout')].filter((title) => tune.has(title))).toEqual(
      []
    );
  });
});

describe('compareSpeed', () => {
  const base = [10, 10.4, 9.7, 10.2, 9.9];
  const times = (factor: number) => base.map((value) => value * factor);
  const paired = { paired: true, minEffect: 0.1 };

  it('calls a steady change past the threshold', () => {
    const wobble = [1.31, 1.28, 1.33, 1.27, 1.3];
    const slow = base.map((value, i) => value * wobble[i]);
    expect(compareSpeed(base, slow, paired).verdict).toBe('slower');
    expect(compareSpeed(slow, base, paired).verdict).toBe('faster');
    expect(
      compareSpeed(base, slow, { paired: false, minEffect: 0.1 }).verdict
    ).toBe('slower');
  });

  it('ignores a change below the threshold', () => {
    expect(compareSpeed(base, times(1.03), paired).verdict).toBe('same');
  });

  it('does not call a noisy change', () => {
    const noisy = [10, 19, 8, 17, 9.5];
    expect(compareSpeed(base, noisy, paired).verdict).toBe('unclear');
  });

  it('ignores differences too short to measure', () => {
    const tiny = [0.01, 0.011, 0.01, 0.012, 0.01];
    const twice = tiny.map((value) => value * 2);
    expect(compareSpeed(tiny, twice, paired).verdict).toBe('same');
  });

  it('interpolates quantiles', () => {
    expect(quantile([4, 1, 3, 2], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3], 1)).toBe(3);
  });
});

describe('compareRuns', () => {
  const truth = [0, 0, 1, 1];
  const run = (found: number[], stageMs: number, cpu = 'test'): RunResult => {
    const groups = [0, 1].map((id) => ({
      name: `Group ${id}`,
      tabs: found.flatMap((group, tab) => (group === id ? [tab] : [])),
    }));
    return {
      schema: 1,
      createdAt: '',
      source: { name: '', commit: '', modified: false, overrides: {} },
      machine: { cpu, cores: 1, memoryGb: 1, platform: '', node: '' },
      options: {
        embeddings: 'recorded',
        rounds: 3,
        splits: ['tune'],
        stability: false,
        speed: {
          sizes: ['4'],
          stages: ['cluster'],
          budgetMs: 1,
          minSamples: 1,
        },
      },
      fixtures: 'hash',
      rounds: [1, 1.01, 0.99].map((noise) => ({
        calibrationMs: 1,
        sizes: {
          '4': {
            samples: { cluster: [stageMs * noise] },
            tabs: 4,
            scores: score(truth, found),
            groups,
          },
        },
      })),
      quality: {
        tune: [
          {
            id: 'A',
            category: 'x',
            tabs: 4,
            scores: score(truth, found),
            groups,
          },
        ],
      },
    } as unknown as RunResult;
  };
  const options = { paired: true, minEffect: 0.1 };

  it('passes identical runs', () => {
    const result = compareRuns(run(truth, 5), run(truth, 5), options);
    expect(result).toMatchObject({
      regression: false,
      verdict: 'NO REGRESSION',
    });
  });

  it('fails a speedup that makes the groups worse', () => {
    const result = compareRuns(run(truth, 5), run([0, 1, 0, 1], 2), options);
    expect(result.regression).toBe(true);
    expect(result.faster).toHaveLength(1);
    expect(result.worse.map(({ split }) => split)).toEqual(['tune', 'scale']);
    expect(result.quality[0].changed).toHaveLength(1);
  });

  it('drops a timing change that a second measurement does not repeat', () => {
    const [base, slow] = [run(truth, 5), run(truth, 7)];
    expect(compareRuns(base, slow, options).slower).toHaveLength(1);
    const again = compareRuns(base, slow, options, { base, head: base });
    expect(again.regression).toBe(false);
    const confirmed = compareRuns(base, slow, options, { base, head: slow });
    expect(confirmed.regression).toBe(true);
  });

  it('gives no timing verdict across machines', () => {
    const result = compareRuns(run(truth, 5), run(truth, 9, 'other'), options);
    expect(result.speedSkipped).toBeDefined();
    expect(result.regression).toBe(false);
  });

  it('refuses results from other fixtures', () => {
    const other = { ...run(truth, 5), fixtures: 'changed' };
    expect(() => compareRuns(other, run(truth, 5), options)).toThrow(
      'different fixtures'
    );
  });
});

describe('parameters', () => {
  it('reads lists, ranges, and default values', () => {
    expect(parseRange('threshold=0.2:0.35:0.05').values).toEqual([
      0.2, 0.25, 0.3, 0.35,
    ]);
    expect(parseRange('threshold=0.2,0.4').values).toEqual([0.2, 0.4]);
    expect(parseRange('threshold').values.length).toBeGreaterThan(2);
  });

  it('maps short names to constants and rejects unknown ones', () => {
    expect(parseOverrides(['threshold=0.4'])).toEqual({
      'storage.DEFAULT_SETTINGS.threshold': 0.4,
    });
    expect(() => parseOverrides(['treshold=0.4'])).toThrow('Unknown parameter');
  });

  it('combines ranges', () => {
    expect(
      grid([
        { name: 'a', values: [1, 2] },
        { name: 'b', values: [3, 4] },
      ])
    ).toHaveLength(4);
  });

  it('marks settings that nothing beats on score and time', () => {
    const points = [
      [0.7, 10],
      [0.8, 20],
      [0.6, 15],
    ].map(
      ([bCubedF1, cycleMs]) =>
        ({ tune: { bCubedF1 }, cycleMs }) as unknown as SweepPoint
    );
    markFrontier(points);
    expect(points.map((point) => point.frontier)).toEqual([true, true, false]);
  });
});
