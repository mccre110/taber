// Copyright 2024
// Clustering engine for grouping tabs based on similarity

import {
  TabMetadata,
  TabActivationHistory,
  Cluster,
  SimilarityScore,
} from './types';
import {
  calculateSimilarity,
  calculateSimilarityMatrix,
  SimilarityConfig,
  pairKey,
} from './similarity';
import { WeightedGraph } from './utils/graph';
import { siteNameFromUrl } from './utils/keywords';

/**
 * Configuration for clustering
 */
export interface ClusteringConfig {
  /** Minimum similarity score for edges (default: 0.4) */
  threshold: number;
  /** Similarity calculation config */
  similarityConfig?: Partial<SimilarityConfig>;
  /** Precomputed pair scores; when set, the graph reuses this matrix */
  similarityMatrix?: Map<string, SimilarityScore>;
  /** Cluster IDs that already have a Chrome group; used as a matching tie-break */
  groupedClusterIds?: Set<string>;
  /** Manual cannot-link pairs, keyed as "id1-id2" with id1 < id2 */
  cannotLink?: Set<string>;
}

const DEFAULT_CONFIG: ClusteringConfig = {
  threshold: 0.4,
};

/**
 * Available colors for tab groups
 */
const AVAILABLE_COLORS: chrome.tabGroups.ColorEnum[] = [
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

/**
 * Picks the least-used colour among visible groups.
 */
export function pickLeastUsedColor(
  used: chrome.tabGroups.ColorEnum[]
): chrome.tabGroups.ColorEnum {
  const counts = new Map<chrome.tabGroups.ColorEnum, number>();
  for (const color of AVAILABLE_COLORS) {
    counts.set(color, 0);
  }
  for (const color of used) {
    counts.set(color, (counts.get(color) || 0) + 1);
  }

  let best = AVAILABLE_COLORS[0];
  let bestCount = Number.POSITIVE_INFINITY;
  for (const color of AVAILABLE_COLORS) {
    const count = counts.get(color) || 0;
    if (count < bestCount) {
      best = color;
      bestCount = count;
    }
  }
  return best;
}

function capitalize(s: string): string {
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Generates a cluster name from keywords that appear in at least half the tabs,
 * preferring words that are rare outside the cluster. Falls back to the site name.
 */
export function generateClusterName(
  tabIds: number[],
  tabMap: Map<number, TabMetadata>,
  allTabs?: TabMetadata[]
): string {
  const keywordTabCount = new Map<string, number>();
  const globalTabCount = new Map<string, number>();

  const corpus = allTabs ?? Array.from(tabMap.values());
  for (const tab of corpus) {
    const seen = new Set(tab.keywords);
    for (const keyword of seen) {
      globalTabCount.set(keyword, (globalTabCount.get(keyword) || 0) + 1);
    }
  }

  for (const tabId of tabIds) {
    const tab = tabMap.get(tabId);
    if (!tab) continue;
    const seen = new Set(tab.keywords);
    for (const keyword of seen) {
      keywordTabCount.set(keyword, (keywordTabCount.get(keyword) || 0) + 1);
    }
  }

  const minTabs = Math.max(1, Math.ceil(tabIds.length / 2));
  const ranked = Array.from(keywordTabCount.entries())
    .filter(([, count]) => count >= minTabs)
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const rarityA = 1 / (globalTabCount.get(a[0]) || 1);
      const rarityB = 1 / (globalTabCount.get(b[0]) || 1);
      if (rarityB !== rarityA) return rarityB - rarityA;
      return a[0].localeCompare(b[0]);
    })
    .map(([keyword]) => keyword);

  const topKeywords = ranked.slice(0, 3);
  if (topKeywords.length > 0) {
    return topKeywords.map(capitalize).join(' ');
  }

  const firstTab = tabIds.map((id) => tabMap.get(id)).find(Boolean);
  if (firstTab) {
    return siteNameFromUrl(firstTab.url);
  }
  return 'Untitled Group';
}

function namesDiffer(a: string, b: string): boolean {
  return a.trim().toLowerCase() !== b.trim().toLowerCase();
}

/**
 * Builds a weighted graph from tabs and their similarity scores
 */
export function buildSimilarityGraph(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: ClusteringConfig = DEFAULT_CONFIG
): WeightedGraph {
  const graph = new WeightedGraph();

  for (const tab of tabs) {
    graph.addNode(tab.id);
  }

  const similarityMatrix =
    config.similarityMatrix ??
    calculateSimilarityMatrix(tabs, history, config.similarityConfig);

  for (const [, similarity] of similarityMatrix.entries()) {
    if (similarity.score >= config.threshold) {
      graph.addEdge(similarity.tab1Id, similarity.tab2Id, similarity.score);
    }
  }

  return graph;
}

function scoreLookup(
  matrix: Map<string, SimilarityScore>
): (a: number, b: number) => number {
  return (a, b) => matrix.get(pairKey(a, b))?.score ?? 0;
}

function clusterWindow(
  tabs: TabMetadata[],
  matrix: Map<string, SimilarityScore>,
  threshold: number,
  cannotLink?: Set<string>
): number[][] {
  if (tabs.length === 0) {
    return [];
  }

  const graph = new WeightedGraph();
  for (const tab of tabs) {
    graph.addNode(tab.id);
  }

  const getScore = scoreLookup(matrix);
  const tabWindow = new Map(tabs.map((tab) => [tab.id, tab.windowId]));

  return graph.findAverageLinkageClusters(threshold, getScore, (a, b) => {
    const windowA = tabWindow.get(a[0]);
    const windowB = tabWindow.get(b[0]);
    if (windowA !== windowB) {
      return false;
    }
    if (cannotLink) {
      for (const idA of a) {
        for (const idB of b) {
          if (cannotLink.has(pairKey(idA, idB))) {
            return false;
          }
        }
      }
    }
    return true;
  });
}

function componentsForTabs(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  cfg: ClusteringConfig
): { components: number[][]; tabMap: Map<number, TabMetadata>; matrix: Map<string, SimilarityScore> } {
  const tabMap = new Map<number, TabMetadata>();
  for (const tab of tabs) {
    tabMap.set(tab.id, tab);
  }

  const matrix =
    cfg.similarityMatrix ??
    calculateSimilarityMatrix(tabs, history, cfg.similarityConfig);

  const byWindow = new Map<number, TabMetadata[]>();
  for (const tab of tabs) {
    const list = byWindow.get(tab.windowId) ?? [];
    list.push(tab);
    byWindow.set(tab.windowId, list);
  }

  const components: number[][] = [];
  for (const windowTabs of byWindow.values()) {
    components.push(
      ...clusterWindow(windowTabs, matrix, cfg.threshold, cfg.cannotLink)
    );
  }

  return { components, tabMap, matrix };
}

function visibleColors(clusters: Cluster[]): chrome.tabGroups.ColorEnum[] {
  return clusters
    .filter((cluster) => cluster.tabIds.length >= 2)
    .map((cluster) => cluster.color);
}

/**
 * Clusters tabs based on similarity using average linkage, per window.
 */
export function clusterTabs(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<ClusteringConfig> = {}
): Cluster[] {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const { components, tabMap } = componentsForTabs(tabs, history, cfg);

  const clusters: Cluster[] = [];
  const now = Date.now();
  const used: chrome.tabGroups.ColorEnum[] = [];

  for (const component of components) {
    const clusterName = generateClusterName(component, tabMap, tabs);
    const windowId = tabMap.get(component[0])?.windowId;
    const color =
      component.length >= 2 ? pickLeastUsedColor(used) : 'grey';
    if (component.length >= 2) {
      used.push(color);
    }

    clusters.push({
      id: `cluster-${now}-${Math.random().toString(36).substring(7)}`,
      tabIds: component,
      name: clusterName,
      color,
      createdAt: now,
      updatedAt: now,
      windowId,
    });
  }

  return clusters;
}

/**
 * Updates existing clusters with new tabs.
 * Matches by overlap from the largest pairs down, preferring clusters that
 * already have a Chrome group.
 */
export function updateClusters(
  existingClusters: Cluster[],
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<ClusteringConfig> = {}
): Cluster[] {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const { components, tabMap } = componentsForTabs(tabs, history, cfg);

  const pairs: Array<{
    clusterIndex: number;
    componentIndex: number;
    overlap: number;
    hasGroup: boolean;
  }> = [];

  for (let clusterIndex = 0; clusterIndex < existingClusters.length; clusterIndex++) {
    const cluster = existingClusters[clusterIndex];
    const clusterTabsSet = new Set(cluster.tabIds);
    for (let componentIndex = 0; componentIndex < components.length; componentIndex++) {
      const overlap = components[componentIndex].filter((tabId) =>
        clusterTabsSet.has(tabId)
      ).length;
      if (overlap > 0) {
        pairs.push({
          clusterIndex,
          componentIndex,
          overlap,
          hasGroup: cfg.groupedClusterIds?.has(cluster.id) ?? false,
        });
      }
    }
  }

  pairs.sort((a, b) => {
    if (b.overlap !== a.overlap) return b.overlap - a.overlap;
    if (a.hasGroup !== b.hasGroup) return a.hasGroup ? -1 : 1;
    return 0;
  });

  const matchedClusters = new Set<number>();
  const matchedComponents = new Set<number>();
  const assignment = new Map<number, number>();

  for (const pair of pairs) {
    if (
      matchedClusters.has(pair.clusterIndex) ||
      matchedComponents.has(pair.componentIndex)
    ) {
      continue;
    }
    matchedClusters.add(pair.clusterIndex);
    matchedComponents.add(pair.componentIndex);
    assignment.set(pair.componentIndex, pair.clusterIndex);
  }

  const updatedClusters: Cluster[] = [];
  const now = Date.now();
  const kept: Cluster[] = [];

  for (let i = 0; i < components.length; i++) {
    const component = components[i];
    const windowId = tabMap.get(component[0])?.windowId;
    const clusterIndex = assignment.get(i);

    if (clusterIndex !== undefined) {
      const cluster = existingClusters[clusterIndex];
      const generated = generateClusterName(component, tabMap, tabs);
      const shouldRename =
        !cluster.userNamed && namesDiffer(cluster.name, generated);

      kept.push({
        ...cluster,
        tabIds: component,
        name: shouldRename ? generated : cluster.name,
        updatedAt: now,
        windowId,
      });
    }
  }

  const used = visibleColors(kept);

  for (const cluster of kept) {
    updatedClusters.push(cluster);
  }

  for (let i = 0; i < components.length; i++) {
    if (matchedComponents.has(i)) continue;

    const component = components[i];
    const clusterName = generateClusterName(component, tabMap, tabs);
    const color =
      component.length >= 2 ? pickLeastUsedColor(used) : 'grey';
    if (component.length >= 2) {
      used.push(color);
    }

    updatedClusters.push({
      id: `cluster-${now}-${Math.random().toString(36).substring(7)}`,
      tabIds: component,
      name: clusterName,
      color,
      createdAt: now,
      updatedAt: now,
      windowId: tabMap.get(component[0])?.windowId,
    });
  }

  return updatedClusters;
}

/**
 * Finds the best cluster for a new tab by averaging similarity to every tab
 * in the cluster, including pairs below the threshold.
 */
export function findClusterForTab(
  tabId: number,
  clusters: Cluster[],
  allTabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<ClusteringConfig> = {}
): string | undefined {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  const newTab = allTabs.find((t) => t.id === tabId);
  if (!newTab) return undefined;

  let bestClusterId: string | undefined;
  let bestScore = cfg.threshold;

  for (const cluster of clusters) {
    let totalScore = 0;
    let count = 0;

    for (const existingTabId of cluster.tabIds) {
      const existingTab = allTabs.find((t) => t.id === existingTabId);
      if (!existingTab) continue;
      if (existingTab.windowId !== newTab.windowId) continue;

      const similarity = calculateSimilarity(
        newTab,
        existingTab,
        history,
        cfg.similarityConfig
      );

      totalScore += similarity.score;
      count++;
    }

    if (count > 0) {
      const avgScore = totalScore / count;
      if (avgScore > bestScore) {
        bestScore = avgScore;
        bestClusterId = cluster.id;
      }
    }
  }

  return bestClusterId;
}
