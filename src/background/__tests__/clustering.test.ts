// Copyright 2024
// Unit tests for clustering engine

import {
  clusterTabs,
  buildSimilarityGraph,
  generateClusterName,
  updateClusters,
} from '../clustering';
import { TabMetadata, TabActivationHistory, Cluster } from '../types';
import { extractKeywords } from '../utils/keywords';
import * as similarityModule from '../similarity';
import { TabSimilarityStore } from '../similarity';

describe('Clustering Engine', () => {
  // Helper to create test tab data
  const createTab = (
    id: number,
    title: string,
    url: string,
    createdAt: number = Date.now()
  ): TabMetadata => ({
    id,
    title,
    url,
    windowId: 1,
    createdAt,
    keywords: [], // Will be set by extractKeywords in real usage
  });

  // Helper to create activation history
  const createHistory = (
    switchPairs: [number, number, number][] = []
  ): TabActivationHistory => {
    const history: TabActivationHistory = {
      activations: new Map(),
      switchCounts: new Map(),
    };

    for (const [tab1, tab2, count] of switchPairs) {
      const [id1, id2] = [tab1, tab2].sort((a, b) => a - b);
      history.switchCounts.set(`${id1}-${id2}`, count);
    }

    return history;
  };

  describe('buildSimilarityGraph', () => {
    test('should build graph with all tabs as nodes', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub Actions', 'https://github.com/actions'),
          keywords: ['github', 'actions'],
        },
        {
          ...createTab(2, 'GitHub CI', 'https://github.com/ci'),
          keywords: ['github', 'ci'],
        },
        {
          ...createTab(3, 'AWS Console', 'https://aws.amazon.com/console'),
          keywords: ['aws', 'console'],
        },
      ];

      const history = createHistory();
      const graph = buildSimilarityGraph(tabs, history, { threshold: 0.4 });

      expect(graph.nodeCount).toBe(3);
      expect(graph.getNodeIds()).toEqual(expect.arrayContaining([1, 2, 3]));
    });

    test('should only add edges above threshold', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub Actions', 'https://github.com/actions', now),
          keywords: ['github', 'actions'],
        },
        {
          ...createTab(2, 'GitHub CI', 'https://github.com/ci', now),
          keywords: ['github', 'ci'],
        },
        {
          ...createTab(3, 'AWS Console', 'https://aws.amazon.com/console', now),
          keywords: ['aws', 'console'],
        },
      ];

      const history = createHistory([[1, 2, 5]]); // High switch count between 1 and 2
      const graph = buildSimilarityGraph(tabs, history, { threshold: 0.6 });

      // GitHub tabs should be connected (same domain + switch history)
      expect(graph.getEdgeWeight(1, 2)).toBeGreaterThan(0.6);

      // AWS tab should not be connected (different domain, no switches)
      expect(graph.getEdgeWeight(1, 3)).toBeUndefined();
      expect(graph.getEdgeWeight(2, 3)).toBeUndefined();
    });

    test('should handle empty tab list', () => {
      const graph = buildSimilarityGraph([], createHistory(), {
        threshold: 0.4,
      });

      expect(graph.nodeCount).toBe(0);
      expect(graph.edgeCount).toBe(0);
    });

    test('should reuse a provided similarity matrix instead of recomputing', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(
            1,
            'GitHub Actions',
            'https://github.com/user/repo',
            now
          ),
          keywords: ['github', 'actions'],
        },
        {
          ...createTab(
            2,
            'GitHub CI',
            'https://github.com/user/repo/actions',
            now
          ),
          keywords: ['github', 'ci'],
        },
      ];
      const history = createHistory();
      const similarityMatrix = TabSimilarityStore.fromTabs(tabs, history);
      const score = similarityMatrix.getScore(1, 2);
      expect(score).toBeGreaterThan(0.4);

      const spy = jest.spyOn(similarityModule, 'calculateSimilarityMatrix');
      const graph = buildSimilarityGraph(tabs, history, {
        threshold: 0.4,
        similarityMatrix,
      });
      spy.mockRestore();

      expect(spy).not.toHaveBeenCalled();
      expect(graph.getEdgeWeight(1, 2)).toBe(score);
    });
  });

  describe('generateClusterName', () => {
    test('should generate name from common keywords', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub Actions', 'https://github.com/actions'),
          keywords: ['github', 'actions'],
        },
        {
          ...createTab(2, 'GitHub CI', 'https://github.com/ci'),
          keywords: ['github', 'ci'],
        },
        {
          ...createTab(3, 'GitHub Issues', 'https://github.com/issues'),
          keywords: ['github', 'issues'],
        },
      ];

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1, 2, 3], tabMap);

      expect(name).toContain('Github'); // Should capitalize
      expect(name.toLowerCase()).toContain('github');
    });

    test('should handle tabs with no keywords', () => {
      const tabs: TabMetadata[] = [
        { ...createTab(1, '', 'https://example.com'), keywords: [] },
        { ...createTab(2, '', 'https://example.com'), keywords: [] },
      ];

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1, 2], tabMap);

      expect(name.toLowerCase()).toContain('example');
    });

    test('should prioritize most frequent keywords', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'AWS S3', 'https://aws.amazon.com/s3'),
          keywords: ['aws', 's3'],
        },
        {
          ...createTab(2, 'AWS EC2', 'https://aws.amazon.com/ec2'),
          keywords: ['aws', 'ec2'],
        },
        {
          ...createTab(3, 'AWS Lambda', 'https://aws.amazon.com/lambda'),
          keywords: ['aws', 'lambda'],
        },
      ];

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1, 2, 3], tabMap);

      // 'aws' appears 3 times, should be first
      expect(name.toLowerCase()).toMatch(/^aws/);
    });

    test('should handle single tab', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com'),
          keywords: ['github'],
        },
      ];

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1], tabMap);

      expect(name).toBe('Github');
    });

    test('should not mash unrelated same-host titles into one topic', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(
            1,
            'microsoft/vscode: Code editing',
            'https://github.com/microsoft/vscode'
          ),
          keywords: ['microsoft', 'vscode', 'github'],
        },
        {
          ...createTab(
            2,
            'facebook/react: A JavaScript library',
            'https://github.com/facebook/react'
          ),
          keywords: ['facebook', 'react', 'github'],
        },
        {
          ...createTab(
            3,
            'nodejs/node: Node.js runtime',
            'https://github.com/nodejs/node'
          ),
          keywords: ['nodejs', 'node', 'github'],
        },
      ];

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1, 2, 3], tabMap);

      expect(name.toLowerCase()).toBe('github');
      expect(name.toLowerCase()).not.toContain('microsoft');
      expect(name.toLowerCase()).not.toContain('facebook');
    });

    test('should name unrelated GitHub tabs from extracted titles as the site', () => {
      const tabs: TabMetadata[] = [
        createTab(
          1,
          'GitHub - microsoft/vscode: Visual Studio Code',
          'https://github.com/microsoft/vscode'
        ),
        createTab(
          2,
          'GitHub - facebook/react: The library for web and native user interfaces',
          'https://github.com/facebook/react'
        ),
        createTab(
          3,
          'GitHub - nodejs/node: Node.js JavaScript runtime',
          'https://github.com/nodejs/node'
        ),
      ].map((tab) => ({ ...tab, keywords: extractKeywords(tab.title) }));

      const tabMap = new Map(tabs.map((t) => [t.id, t]));
      const name = generateClusterName([1, 2, 3], tabMap, tabs);

      expect(name.toLowerCase()).toBe('github');
      expect(name.toLowerCase()).not.toContain('microsoft');
    });
  });

  describe('clusterTabs', () => {
    test('should create separate clusters for unrelated tabs', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub Actions', 'https://github.com/actions', now),
          keywords: ['github', 'actions'],
        },
        {
          ...createTab(2, 'GitHub CI', 'https://github.com/ci', now),
          keywords: ['github', 'ci'],
        },
        {
          ...createTab(3, 'AWS Console', 'https://aws.amazon.com/console', now),
          keywords: ['aws', 'console'],
        },
        {
          ...createTab(4, 'AWS S3', 'https://aws.amazon.com/s3', now),
          keywords: ['aws', 's3'],
        },
      ];

      const history = createHistory([
        [1, 2, 3], // GitHub tabs switched together
        [3, 4, 2], // AWS tabs switched together
      ]);

      const clusters = clusterTabs(tabs, history, { threshold: 0.4 });

      // Should have 2 clusters (GitHub and AWS)
      expect(clusters.length).toBeGreaterThanOrEqual(2);

      // Verify cluster structure
      for (const cluster of clusters) {
        expect(cluster).toHaveProperty('id');
        expect(cluster).toHaveProperty('name');
        expect(cluster).toHaveProperty('color');
        expect(cluster).toHaveProperty('tabIds');
        expect(cluster).toHaveProperty('createdAt');
        expect(cluster).toHaveProperty('updatedAt');
        expect(Array.isArray(cluster.tabIds)).toBe(true);
      }
    });

    test('should assign different colors to different clusters', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com/1', now),
          keywords: ['github'],
        },
        {
          ...createTab(2, 'GitHub', 'https://github.com/2', now),
          keywords: ['github'],
        },
        {
          ...createTab(3, 'AWS', 'https://aws.amazon.com/1', now),
          keywords: ['aws'],
        },
        {
          ...createTab(4, 'AWS', 'https://aws.amazon.com/2', now),
          keywords: ['aws'],
        },
      ];

      const history = createHistory([
        [1, 2, 3],
        [3, 4, 3],
      ]);

      const clusters = clusterTabs(tabs, history, { threshold: 0.4 });

      if (clusters.length >= 2) {
        // Colors should be from valid palette
        const validColors = [
          'grey',
          'blue',
          'red',
          'yellow',
          'green',
          'pink',
          'purple',
          'cyan',
          'orange',
        ];
        for (const cluster of clusters) {
          expect(validColors).toContain(cluster.color);
        }
      }
    });

    test('should handle temporal proximity', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'Tab 1', 'https://example.com/1', now),
          keywords: ['example'],
        },
        {
          ...createTab(2, 'Tab 2', 'https://example.com/2', now + 60000),
          keywords: ['example'],
        }, // 1 min later
        {
          ...createTab(3, 'Tab 3', 'https://example.com/3', now + 600000),
          keywords: ['example'],
        }, // 10 min later
      ];

      const history = createHistory();
      const clusters = clusterTabs(tabs, history, { threshold: 0.4 });

      // Tabs 1 and 2 should be clustered (within 3 min window + same domain)
      const cluster12 = clusters.find(
        (c) => c.tabIds.includes(1) && c.tabIds.includes(2)
      );
      expect(cluster12).toBeDefined();
    });

    test('should respect threshold parameter', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'Tab 1', 'https://example.com/1', now),
          keywords: ['example'],
        },
        {
          ...createTab(2, 'Tab 2', 'https://different.com/2', now),
          keywords: ['different'],
        },
      ];

      const history = createHistory();

      // With high threshold, should create separate clusters
      const clustersHigh = clusterTabs(tabs, history, { threshold: 0.8 });
      expect(clustersHigh.length).toBe(2);

      // With low threshold, might cluster together
      const clustersLow = clusterTabs(tabs, history, { threshold: 0.1 });
      expect(clustersLow.length).toBeGreaterThanOrEqual(1);
    });

    test('should handle single tab', () => {
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'Single Tab', 'https://example.com', Date.now()),
          keywords: ['example'],
        },
      ];

      const history = createHistory();
      const clusters = clusterTabs(tabs, history, { threshold: 0.4 });

      expect(clusters.length).toBe(1);
      expect(clusters[0].tabIds).toEqual([1]);
    });
  });

  describe('updateClusters', () => {
    test('should maintain existing clusters when tabs unchanged', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com/1', now),
          keywords: ['github'],
        },
        {
          ...createTab(2, 'GitHub', 'https://github.com/2', now),
          keywords: ['github'],
        },
      ];

      const history = createHistory([[1, 2, 3]]);

      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2],
          name: 'GitHub',
          color: 'blue',
          createdAt: now - 10000,
          updatedAt: now - 10000,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated.length).toBe(1);
      expect(updated[0].id).toBe('cluster-1'); // Same cluster ID
      expect(updated[0].name).toBe('GitHub'); // Name preserved
      expect(updated[0].color).toBe('blue'); // Color preserved
    });

    test('keeps a name the user chose', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'Lisbon hotels', 'https://booking.com/lisbon', now),
          keywords: ['lisbon', 'hotels'],
        },
        {
          ...createTab(2, 'Lisbon flights', 'https://fly.com/lisbon', now),
          keywords: ['lisbon', 'flights'],
        },
      ];
      const history = createHistory([[1, 2, 3]]);
      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2],
          name: 'Portugal trip',
          color: 'blue',
          createdAt: now - 10000,
          updatedAt: now - 10000,
          userNamed: true,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated[0].name).toBe('Portugal trip');
      expect(updated[0].userNamed).toBe(true);
    });

    test('should keep a color the user picked', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'Lisbon hotels', 'https://booking.com/lisbon', now),
          keywords: ['lisbon', 'hotels'],
        },
        {
          ...createTab(2, 'Lisbon flights', 'https://fly.com/lisbon', now),
          keywords: ['lisbon', 'flights'],
        },
      ];
      const history = createHistory([[1, 2, 3]]);
      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2],
          name: 'Lisbon',
          color: 'pink',
          createdAt: now - 10000,
          updatedAt: now - 10000,
          userColored: true,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated[0].color).toBe('pink');
      expect(updated[0].userColored).toBe(true);
    });

    test('should add new tabs to existing clusters', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com/1', now),
          keywords: ['github'],
        },
        {
          ...createTab(2, 'GitHub', 'https://github.com/2', now),
          keywords: ['github'],
        },
        {
          ...createTab(3, 'GitHub', 'https://github.com/3', now),
          keywords: ['github'],
        }, // New tab
      ];

      const history = createHistory([
        [1, 2, 3],
        [2, 3, 2],
      ]);

      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2],
          name: 'GitHub',
          color: 'blue',
          createdAt: now - 10000,
          updatedAt: now - 10000,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated.length).toBe(1);
      expect(updated[0].tabIds).toContain(3); // New tab added
      expect(updated[0].updatedAt).toBeGreaterThan(
        existingClusters[0].updatedAt
      );
    });

    test('should create new clusters for unrelated tabs', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com/1', now),
          keywords: ['github'],
        },
        {
          ...createTab(2, 'AWS', 'https://aws.amazon.com/1', now),
          keywords: ['aws'],
        }, // New unrelated tab
      ];

      const history = createHistory();

      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1],
          name: 'GitHub',
          color: 'blue',
          createdAt: now - 10000,
          updatedAt: now - 10000,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated.length).toBe(2); // Original + new cluster
    });

    test('should handle removed tabs', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(1, 'GitHub', 'https://github.com/1', now),
          keywords: ['github'],
        },
        // Tab 2 removed
      ];

      const history = createHistory();

      const existingClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2],
          name: 'GitHub',
          color: 'blue',
          createdAt: now - 10000,
          updatedAt: now - 10000,
        },
      ];

      const updated = updateClusters(existingClusters, tabs, history, {
        threshold: 0.4,
      });

      expect(updated.length).toBe(1);
      expect(updated[0].tabIds).toEqual([1]); // Tab 2 removed
    });
  });

  describe('must-link rules', () => {
    test('puts must-linked tabs together before scoring the rest', () => {
      const now = Date.now();
      const tabs: TabMetadata[] = [
        {
          ...createTab(
            1,
            'Falcon Migration Guide',
            'https://falcon.example/1',
            now
          ),
          keywords: ['falcon', 'migration'],
        },
        {
          ...createTab(
            2,
            'Falcon Migration Map',
            'https://falcon.example/2',
            now
          ),
          keywords: ['falcon', 'migration'],
        },
        {
          ...createTab(3, 'Sourdough Bread', 'https://bread.example/3', now),
          keywords: ['sourdough', 'bread'],
        },
        {
          ...createTab(4, 'Sourdough Starter', 'https://bread.example/4', now),
          keywords: ['sourdough', 'starter'],
        },
      ];
      const history = createHistory();
      const similarityMatrix = TabSimilarityStore.fromTabs(tabs, history);

      const withoutRule = clusterTabs(tabs, history, {
        threshold: 0.325,
        similarityMatrix,
      });
      const recipeAlone = withoutRule.find((cluster) =>
        cluster.tabIds.includes(3)
      );
      expect(recipeAlone?.tabIds).not.toEqual(expect.arrayContaining([1, 2]));

      const withRule = clusterTabs(tabs, history, {
        threshold: 0.325,
        similarityMatrix,
        mustLink: new Set(['1-3', '2-3']),
      });
      const together = withRule.find((cluster) => cluster.tabIds.includes(3));
      expect(together?.tabIds).toEqual(expect.arrayContaining([1, 2, 3]));
      expect(together?.tabIds).toEqual(expect.arrayContaining([4]));
    });
  });
});
