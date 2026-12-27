// Copyright 2024
// Unit tests for similarity scoring engine

import {
  calculateSimilarity,
  calculateTemporalScore,
  calculateDomainScore,
  calculateTitleScore,
  calculateSwitchScore,
  calculateSimilarityMatrix,
  scoreForTabPair,
} from '../similarity';
import { TabMetadata, TabActivationHistory } from '../types';

// Helper to create test tab data
function createTab(
  id: number,
  url: string,
  title: string,
  createdAt: number,
  keywords: string[]
): TabMetadata {
  return {
    id,
    url,
    title,
    windowId: 1,
    createdAt,
    keywords,
  };
}

// Helper to create empty activation history
function createHistory(): TabActivationHistory {
  return {
    activations: new Map(),
    switchCounts: new Map(),
  };
}

describe('calculateTemporalScore', () => {
  const TEMPORAL_WINDOW = 180000; // 3 minutes

  it('should return 1.0 for tabs opened at same time', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 1000, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 1000, []);
    expect(calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW)).toBe(1.0);
  });

  it('should return high score for tabs within 3 minute window', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 1000, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 60000, []); // 1 minute later
    const score = calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW);
    expect(score).toBeGreaterThan(0.6);
    expect(score).toBeLessThan(1.0);
  });

  it('should decay continuously as the gap grows', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 90000, []); // 1.5 minutes
    const tab3 = createTab(3, 'https://example.com', 'Tab 3', 180000, []); // 3 minutes

    const score1 = calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW);
    const score2 = calculateTemporalScore(tab1, tab3, TEMPORAL_WINDOW);

    expect(score1).toBeGreaterThan(score2!);
    expect(score1).toBeCloseTo(Math.exp(-0.5), 5);
    expect(score2).toBeCloseTo(Math.exp(-1), 5);
  });

  it('should never rise as the gap grows', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const gaps = [
      0, 60_000, 150_000, 179_000, 180_000, 181_000, 240_000, 360_000,
    ];
    let previous = Number.POSITIVE_INFINITY;
    for (const gap of gaps) {
      const tab2 = createTab(2, 'https://example.com', 'Tab 2', gap, []);
      const score = calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW)!;
      expect(score).toBeLessThanOrEqual(previous);
      previous = score;
    }
  });

  it('should decay exponentially beyond temporal window', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 360000, []); // 6 minutes
    const score = calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW);
    expect(score).toBeGreaterThan(0);
    expect(score).toBeLessThan(0.4);
  });

  it('should return null when a creation time is unknown', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = {
      ...createTab(2, 'https://example.com', 'Tab 2', 0, []),
      createdAtKnown: false,
    };
    expect(calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW)).toBeNull();
  });

  it('should handle time difference in any order', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 1000, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 60000, []);
    expect(calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW)).toBe(
      calculateTemporalScore(tab2, tab1, TEMPORAL_WINDOW)
    );
    expect(calculateTemporalScore(tab1, tab2, TEMPORAL_WINDOW)).not.toBeNull();
  });
});

describe('calculateDomainScore', () => {
  it('should return 1.0 for same domain and same base path', () => {
    const tab1 = createTab(1, 'https://github.com/user/repo', 'Tab 1', 0, []);
    const tab2 = createTab(
      2,
      'https://github.com/user/repo/issues',
      'Tab 2',
      0,
      []
    );
    const score = calculateDomainScore(tab1, tab2);
    expect(score).toBeGreaterThan(0.9);
  });

  it('lowers the site score when two tabs on one host name different projects', () => {
    const tab1 = createTab(
      1,
      'https://github.com/user1/repo1',
      'GitHub - user1/repo1',
      0,
      []
    );
    const tab2 = createTab(
      2,
      'https://github.com/user2/repo2',
      'GitHub - user2/repo2',
      0,
      []
    );
    const score = calculateDomainScore(tab1, tab2);
    expect(score).toBeLessThan(0.3);
  });

  it('raises the site score when tabs on different hosts share a project', () => {
    const repo = createTab(
      1,
      'https://github.com/acme/billing/pull/12',
      'Fix invoice rounding · acme/billing',
      0,
      []
    );
    const ticket = createTab(
      2,
      'https://linear.app/acme/issue/BILL-12/invoice-rounding',
      'BILL-12 Invoice rounding',
      0,
      []
    );
    expect(calculateDomainScore(repo, ticket)).toBeGreaterThanOrEqual(0.8);
  });

  it('should return 0.5 for related subdomains', () => {
    const tab1 = createTab(1, 'https://api.github.com/repos', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://github.com', 'Tab 2', 0, []);
    expect(calculateDomainScore(tab1, tab2)).toBe(0.5);
  });

  it('should return 0 for completely different domains', () => {
    const tab1 = createTab(1, 'https://github.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://aws.amazon.com', 'Tab 2', 0, []);
    expect(calculateDomainScore(tab1, tab2)).toBe(0);
  });

  it('should return 0 for invalid URLs', () => {
    const tab1 = createTab(1, 'not a url', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://github.com', 'Tab 2', 0, []);
    expect(calculateDomainScore(tab1, tab2)).toBe(0);
  });

  it('should handle partial path overlap', () => {
    const tab1 = createTab(
      1,
      'https://github.com/user/repo/issues',
      'Tab 1',
      0,
      []
    );
    const tab2 = createTab(
      2,
      'https://github.com/user/repo/pulls',
      'Tab 2',
      0,
      []
    );
    const score = calculateDomainScore(tab1, tab2);
    expect(score).toBeGreaterThan(0.7);
    expect(score).toBeLessThanOrEqual(1.0);
  });
});

describe('calculateTitleScore', () => {
  it('should return 1.0 for identical keywords', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, [
      'github',
      'actions',
      'ci',
    ]);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, [
      'github',
      'actions',
      'ci',
    ]);
    expect(calculateTitleScore(tab1, tab2)).toBe(1.0);
  });

  it('should return 0 for completely different keywords', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, [
      'github',
      'actions',
    ]);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, [
      'aws',
      'lambda',
    ]);
    expect(calculateTitleScore(tab1, tab2)).toBe(0);
  });

  it('should return moderate score for partial keyword overlap', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, [
      'github',
      'actions',
      'ci',
    ]);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, [
      'github',
      'ci',
      'debugging',
    ]);
    const score = calculateTitleScore(tab1, tab2);
    expect(score).toBeGreaterThan(0.4);
    expect(score).toBeLessThan(0.7);
  });

  it('should handle empty keywords', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, []);
    expect(calculateTitleScore(tab1, tab2)).toBe(0);
  });

  it('should use MiniLM cosine when both tabs have vectors', () => {
    const tab1 = createTab(
      1,
      'https://example.com',
      'Flights to Lisbon',
      0,
      []
    );
    const tab2 = createTab(2, 'https://example.com', 'Alfama hotels', 0, []);
    const embeddings = new Map<number, Float32Array>([
      [1, Float32Array.from([1, 0, 0])],
      [2, Float32Array.from([1, 0, 0])],
    ]);
    expect(calculateTitleScore(tab1, tab2, embeddings)).toBeCloseTo(1, 5);
  });
});

describe('calculateSwitchScore', () => {
  it('should return 0 for tabs never switched', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, []);
    const history = createHistory();
    expect(calculateSwitchScore(tab1, tab2, history)).toBe(0);
  });

  it('should return 0.2 for 1 switch', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, []);
    const history = createHistory();
    history.switchCounts.set('1-2', 1);
    expect(calculateSwitchScore(tab1, tab2, history)).toBe(0.2);
  });

  it('should return increasing scores for more switches', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, []);
    const history = createHistory();

    history.switchCounts.set('1-2', 2);
    expect(calculateSwitchScore(tab1, tab2, history)).toBe(0.4);

    history.switchCounts.set('1-2', 3);
    expect(calculateSwitchScore(tab1, tab2, history)).toBe(0.6);

    history.switchCounts.set('1-2', 5);
    expect(calculateSwitchScore(tab1, tab2, history)).toBe(1.0);
  });

  it('should handle tab order independently', () => {
    const tab1 = createTab(1, 'https://example.com', 'Tab 1', 0, []);
    const tab2 = createTab(2, 'https://example.com', 'Tab 2', 0, []);
    const history = createHistory();
    history.switchCounts.set('1-2', 3);

    expect(calculateSwitchScore(tab1, tab2, history)).toBe(
      calculateSwitchScore(tab2, tab1, history)
    );
  });
});

describe('calculateSimilarity', () => {
  it('should return 1.0 for same tab', () => {
    const tab1 = createTab(1, 'https://github.com', 'GitHub', 1000, ['github']);
    const history = createHistory();
    const result = calculateSimilarity(tab1, tab1, history);
    expect(result.score).toBe(1.0);
    expect(result.breakdown.temporal).toBe(1.0);
    expect(result.breakdown.domain).toBe(1.0);
    expect(result.breakdown.title).toBe(1.0);
    expect(result.breakdown.switch).toBe(1.0);
  });

  it('does not treat unrelated same-host projects as a match from the host alone', () => {
    const tab1 = createTab(
      1,
      'https://github.com/microsoft/vscode',
      'microsoft/vscode',
      1000,
      ['microsoft', 'vscode']
    );
    const tab2 = createTab(
      2,
      'https://github.com/facebook/react',
      'facebook/react',
      1000,
      ['facebook', 'react']
    );
    const result = calculateSimilarity(tab1, tab2, createHistory());

    expect(result.breakdown.domain).toBeLessThan(0.3);
    expect(result.breakdown.title).toBe(0);
    expect(result.score).toBeLessThan(0.325);
  });

  it('should calculate high similarity for related tabs within temporal window', () => {
    const tab1 = createTab(
      1,
      'https://github.com/user/repo',
      'GitHub Actions CI',
      1000,
      ['github', 'actions', 'ci']
    );
    const tab2 = createTab(
      2,
      'https://github.com/user/repo/actions',
      'GitHub Actions Workflow',
      60000, // 1 minute later
      ['github', 'actions', 'workflow']
    );
    const history = createHistory();
    history.switchCounts.set('1-2', 3);

    const result = calculateSimilarity(tab1, tab2, history);
    expect(result.score).toBeGreaterThan(0.65);
    expect(result.breakdown.temporal).toBeGreaterThan(0.6);
    expect(result.breakdown.domain).toBeGreaterThan(0.9);
    expect(result.breakdown.title).toBeGreaterThan(0.4);
    expect(result.breakdown.switch).toBe(0.6);
  });

  it('should calculate low similarity for unrelated tabs', () => {
    const tab1 = createTab(
      1,
      'https://github.com/user/repo',
      'GitHub Actions',
      1000,
      ['github', 'actions']
    );
    const tab2 = createTab(
      2,
      'https://aws.amazon.com/lambda',
      'AWS Lambda',
      500000, // Much later
      ['aws', 'lambda']
    );
    const history = createHistory();

    const result = calculateSimilarity(tab1, tab2, history);
    expect(result.score).toBeLessThan(0.3);
    expect(result.breakdown.domain).toBe(0);
    expect(result.breakdown.title).toBe(0);
    expect(result.breakdown.switch).toBe(0);
  });

  it('should use weighted combination correctly', () => {
    const tab1 = createTab(1, 'https://github.com/user/repo', 'GitHub', 1000, [
      'github',
    ]);
    const tab2 = createTab(2, 'https://github.com/user/repo', 'GitHub', 1000, [
      'github',
    ]);
    const history = createHistory();

    const result = calculateSimilarity(tab1, tab2, history);

    // All scores should be 1.0 except switch (0)
    // Score = 1.0*0.3 + 1.0*0.25 + 1.0*0.25 + 0*0.2 = 0.8
    expect(result.score).toBeCloseTo(0.8, 2);
  });

  it('should respect custom weights', () => {
    const tab1 = createTab(1, 'https://github.com/user/repo', 'GitHub', 1000, [
      'github',
    ]);
    const tab2 = createTab(2, 'https://github.com/user/repo', 'GitHub', 1000, [
      'github',
    ]);
    const history = createHistory();

    const config = {
      temporalWeight: 0.5,
      domainWeight: 0.3,
      titleWeight: 0.1,
      switchWeight: 0.1,
    };

    const result = calculateSimilarity(tab1, tab2, history, config);

    // All scores 1.0 except switch (0)
    // Score = 1.0*0.5 + 1.0*0.3 + 1.0*0.1 + 0*0.1 = 0.9
    expect(result.score).toBeCloseTo(0.9, 2);
  });

  it('should include breakdown in result', () => {
    const tab1 = createTab(1, 'https://github.com', 'GitHub', 1000, ['github']);
    const tab2 = createTab(2, 'https://aws.amazon.com', 'AWS', 1000, ['aws']);
    const history = createHistory();

    const result = calculateSimilarity(tab1, tab2, history);

    expect(result).toHaveProperty('breakdown');
    expect(result.breakdown).toHaveProperty('temporal');
    expect(result.breakdown).toHaveProperty('domain');
    expect(result.breakdown).toHaveProperty('title');
    expect(result.breakdown).toHaveProperty('switch');
  });

  it('should set correct tab IDs in result', () => {
    const tab1 = createTab(1, 'https://github.com', 'GitHub', 1000, ['github']);
    const tab2 = createTab(2, 'https://github.com', 'GitHub', 1000, ['github']);
    const history = createHistory();

    const result = calculateSimilarity(tab1, tab2, history);

    expect(result.tab1Id).toBe(1);
    expect(result.tab2Id).toBe(2);
  });
});

describe('calculateSimilarityMatrix', () => {
  it('should calculate similarity for all tab pairs', () => {
    const tabs = [
      createTab(1, 'https://github.com', 'GitHub 1', 1000, ['github']),
      createTab(2, 'https://github.com', 'GitHub 2', 1000, ['github']),
      createTab(3, 'https://aws.amazon.com', 'AWS', 1000, ['aws']),
    ];
    const history = createHistory();

    const matrix = calculateSimilarityMatrix(tabs, history);

    // Should have 3 pairs: (1,2), (1,3), (2,3)
    expect(matrix.size).toBe(3);
    expect(matrix.getScore(1, 2)).toBeGreaterThan(0);
    expect(matrix.getScore(1, 3)).toBeGreaterThanOrEqual(0);
    expect(matrix.getScore(2, 3)).toBeGreaterThanOrEqual(0);
  });

  it('should calculate high similarity for related tabs', () => {
    const tabs = [
      createTab(1, 'https://github.com/user/repo', 'GitHub Actions', 1000, [
        'github',
        'actions',
      ]),
      createTab(2, 'https://github.com/user/repo/actions', 'GitHub CI', 1000, [
        'github',
        'ci',
      ]),
    ];
    const history = createHistory();
    history.switchCounts.set('1-2', 3);

    const matrix = calculateSimilarityMatrix(tabs, history);
    expect(matrix.getScore(1, 2)).toBeGreaterThan(0.7);
  });

  it('should handle empty tab list', () => {
    const tabs: TabMetadata[] = [];
    const history = createHistory();

    const matrix = calculateSimilarityMatrix(tabs, history);

    expect(matrix.size).toBe(0);
  });

  it('should handle single tab', () => {
    const tabs = [
      createTab(1, 'https://github.com', 'GitHub', 1000, ['github']),
    ];
    const history = createHistory();

    const matrix = calculateSimilarityMatrix(tabs, history);

    expect(matrix.size).toBe(0);
  });

  it('should use custom config', () => {
    const tabs = [
      createTab(1, 'https://github.com', 'GitHub', 1000, ['github']),
      createTab(2, 'https://github.com', 'GitHub', 1000, ['github']),
    ];
    const history = createHistory();
    const config = {
      temporalWeight: 1.0,
      domainWeight: 0,
      titleWeight: 0,
      switchWeight: 0,
    };

    const matrix = calculateSimilarityMatrix(tabs, history, config);

    // Only temporal score should matter (1.0 * 1.0 = 1.0)
    expect(matrix.getScore(1, 2)).toBeCloseTo(1.0, 2);
  });

  it('scores only tabs in the same browser window', () => {
    const tabs = [
      {
        ...createTab(1, 'https://github.com', 'GitHub', 1000, ['github']),
        windowId: 1,
      },
      {
        ...createTab(2, 'https://github.com', 'GitHub 2', 1000, ['github']),
        windowId: 2,
      },
      createTab(3, 'https://aws.amazon.com', 'AWS', 1000, ['aws']),
    ];
    const history = createHistory();

    const matrix = calculateSimilarityMatrix(tabs, history);

    expect(matrix.size).toBe(1);
    expect(matrix.getScore(1, 3)).toBeGreaterThan(0);
    expect(matrix.getScore(1, 2)).toBe(0);
  });

  it('scores a pair the same before and after the user switches other tabs', () => {
    const tabs = [
      createTab(1, 'https://github.com/a', 'GitHub A', 1000, ['github', 'a']),
      createTab(2, 'https://github.com/b', 'GitHub B', 1000, ['github', 'b']),
      createTab(3, 'https://aws.amazon.com', 'AWS', 1000, ['aws']),
    ].map((tab) => ({ ...tab, createdAtKnown: false }));
    const switched = createHistory();
    switched.switchCounts.set('1-3', 2);

    const before = calculateSimilarityMatrix(tabs, createHistory());
    const after = calculateSimilarityMatrix(tabs, switched);

    expect(before.getScore(1, 2)).toBeGreaterThan(0);
    expect(before.getScore(1, 2)).toBe(after.getScore(1, 2));
  });

  it('should match pairwise calculateSimilarity scores', () => {
    const tabs = [
      createTab(1, 'https://github.com/user/repo', 'GitHub Actions', 1000, [
        'github',
        'actions',
      ]),
      createTab(
        2,
        'https://github.com/user/repo/issues',
        'GitHub Issues',
        2000,
        ['github', 'issues']
      ),
      createTab(3, 'https://aws.amazon.com/lambda', 'AWS Lambda', 3000, [
        'aws',
        'lambda',
      ]),
    ];
    const history = createHistory();
    history.switchCounts.set('1-2', 2);

    const matrix = calculateSimilarityMatrix(tabs, history);

    expect(scoreForTabPair(matrix, 1, 2)).toBeCloseTo(
      calculateSimilarity(tabs[0], tabs[1], history).score,
      10
    );
    expect(scoreForTabPair(matrix, 1, 3)).toBeCloseTo(
      calculateSimilarity(tabs[0], tabs[2], history).score,
      10
    );
    expect(scoreForTabPair(matrix, 2, 3)).toBeCloseTo(
      calculateSimilarity(tabs[1], tabs[2], history).score,
      10
    );
  });

  it('should parse each tab URL once while building the matrix', () => {
    const tabs = [
      createTab(1, 'https://github.com/user/repo', 'GitHub 1', 1000, [
        'github',
      ]),
      createTab(2, 'https://github.com/user/repo/issues', 'GitHub 2', 1000, [
        'github',
      ]),
      createTab(3, 'https://aws.amazon.com/lambda', 'AWS', 1000, ['aws']),
    ];
    const history = createHistory();
    const OriginalURL = globalThis.URL;
    let parseCount = 0;

    globalThis.URL = class extends OriginalURL {
      constructor(url: string | URL, base?: string | URL) {
        parseCount++;
        super(url, base);
      }
    } as typeof URL;

    try {
      calculateSimilarityMatrix(tabs, history);
      expect(parseCount).toBe(tabs.length);
    } finally {
      globalThis.URL = OriginalURL;
    }
  });
});
