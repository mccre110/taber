// Copyright 2024
// Clustering engine for grouping tabs based on similarity

import {
  TabMetadata,
  TabActivationHistory,
  Cluster,
  SimilarityScore,
} from './types';
import { calculateSimilarityMatrix, SimilarityConfig } from './similarity';
import { WeightedGraph } from './utils/graph';
import { extractKeywords } from './utils/keywords';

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

// Track used colors to avoid reusing too quickly
const usedColors = new Set<chrome.tabGroups.ColorEnum>();

/**
 * Gets a random color that hasn't been used recently
 * @returns A color from the available palette
 */
function getRandomColor(): chrome.tabGroups.ColorEnum {
  // If all colors used, reset the tracker
  if (usedColors.size >= AVAILABLE_COLORS.length) {
    usedColors.clear();
  }

  // Get available colors not recently used
  const availableColors = AVAILABLE_COLORS.filter((c) => !usedColors.has(c));
  const color =
    availableColors[Math.floor(Math.random() * availableColors.length)];

  usedColors.add(color);
  return color;
}

/**
 * Generates a cluster name from the keywords of tabs in the cluster
 * @param tabs Tabs in the cluster
 * @param tabMap Map of tab IDs to TabMetadata
 * @returns Generated cluster name
 */
export function generateClusterName(
  tabIds: number[],
  tabMap: Map<number, TabMetadata>
): string {
  // Collect all keywords from tabs in the cluster
  const allKeywords: string[] = [];
  const keywordFrequency = new Map<string, number>();

  for (const tabId of tabIds) {
    const tab = tabMap.get(tabId);
    if (tab) {
      for (const keyword of tab.keywords) {
        allKeywords.push(keyword);
        keywordFrequency.set(keyword, (keywordFrequency.get(keyword) || 0) + 1);
      }
    }
  }

  if (allKeywords.length === 0) {
    return 'Untitled Group';
  }

  // Sort keywords by frequency, take top 2-3
  const sortedKeywords = Array.from(keywordFrequency.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([keyword]) => keyword);

  // Capitalize first letter of each keyword
  const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

  // Take top 2-3 keywords
  const topKeywords = sortedKeywords.slice(0, 3);

  if (topKeywords.length === 1) {
    return capitalize(topKeywords[0]);
  }

  if (topKeywords.length === 2) {
    return `${capitalize(topKeywords[0])} ${capitalize(topKeywords[1])}`;
  }

  // For 3+ keywords, join with spaces
  return topKeywords.map(capitalize).join(' ');
}

/**
 * Builds a weighted graph from tabs and their similarity scores
 * @param tabs Array of tabs
 * @param history Tab activation history
 * @param config Clustering configuration
 * @returns WeightedGraph instance
 */
export function buildSimilarityGraph(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: ClusteringConfig = DEFAULT_CONFIG
): WeightedGraph {
  const graph = new WeightedGraph();

  // Add all tabs as nodes
  for (const tab of tabs) {
    graph.addNode(tab.id);
  }

  // Reuse a precomputed matrix when the caller already scored every pair
  const similarityMatrix =
    config.similarityMatrix ??
    calculateSimilarityMatrix(tabs, history, config.similarityConfig);

  for (const [pairKey, similarity] of similarityMatrix.entries()) {
    // Only add edges above threshold
    if (similarity.score >= config.threshold) {
      graph.addEdge(similarity.tab1Id, similarity.tab2Id, similarity.score);
    }
  }

  return graph;
}

/**
 * Clusters tabs based on similarity using graph-based approach
 * @param tabs Array of tabs to cluster
 * @param history Tab activation history
 * @param config Optional clustering configuration
 * @returns Array of clusters
 */
export function clusterTabs(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<ClusteringConfig> = {}
): Cluster[] {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  // Build similarity graph
  const graph = buildSimilarityGraph(tabs, history, cfg);

  // Find connected components (clusters)
  const components = graph.findConnectedComponents(cfg.threshold);

  // Create tab ID to metadata map for efficient lookup
  const tabMap = new Map<number, TabMetadata>();
  for (const tab of tabs) {
    tabMap.set(tab.id, tab);
  }

  // Convert components to Cluster objects
  const clusters: Cluster[] = [];
  const now = Date.now();

  for (const component of components) {
    // Skip single-tab clusters (unless we want to keep them)
    // For now, keep all clusters including singletons
    const clusterName = generateClusterName(component, tabMap);
    const color = getRandomColor();

    clusters.push({
      id: `cluster-${now}-${Math.random().toString(36).substring(7)}`,
      tabIds: component,
      name: clusterName,
      color,
      createdAt: now,
      updatedAt: now,
    });
  }

  return clusters;
}

/**
 * Updates existing clusters with new tabs
 * Attempts to match new tabs to existing clusters before creating new ones
 * @param existingClusters Current clusters
 * @param tabs All tabs (including new ones)
 * @param history Tab activation history
 * @param config Optional clustering configuration
 * @returns Updated clusters
 */
export function updateClusters(
  existingClusters: Cluster[],
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<ClusteringConfig> = {}
): Cluster[] {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  // Build similarity graph for all tabs
  const graph = buildSimilarityGraph(tabs, history, cfg);

  // Find new components
  const components = graph.findConnectedComponents(cfg.threshold);

  // Create tab ID to metadata map
  const tabMap = new Map<number, TabMetadata>();
  for (const tab of tabs) {
    tabMap.set(tab.id, tab);
  }

  // Try to match components to existing clusters
  const updatedClusters: Cluster[] = [];
  const matchedComponents = new Set<number>();

  for (const cluster of existingClusters) {
    // Find component that has most overlap with this cluster
    let bestMatch = -1;
    let bestOverlap = 0;

    for (let i = 0; i < components.length; i++) {
      if (matchedComponents.has(i)) continue;

      const component = components[i];
      const overlap = component.filter((tabId) =>
        cluster.tabIds.includes(tabId)
      ).length;

      if (overlap > bestOverlap) {
        bestOverlap = overlap;
        bestMatch = i;
      }
    }

    // If found a match, update the cluster
    if (bestMatch !== -1 && bestOverlap > 0) {
      matchedComponents.add(bestMatch);
      const component = components[bestMatch];

      // Check if cluster composition changed significantly
      const newTabIds = component.filter((id) => !cluster.tabIds.includes(id));
      const shouldUpdateName =
        newTabIds.length > 0 && newTabIds.length / component.length > 0.3;

      updatedClusters.push({
        ...cluster,
        tabIds: component,
        name: shouldUpdateName
          ? generateClusterName(component, tabMap)
          : cluster.name,
        updatedAt: Date.now(),
      });
    }
  }

  // Add unmatched components as new clusters
  const now = Date.now();
  for (let i = 0; i < components.length; i++) {
    if (matchedComponents.has(i)) continue;

    const component = components[i];
    const clusterName = generateClusterName(component, tabMap);
    const color = getRandomColor();

    updatedClusters.push({
      id: `cluster-${now}-${Math.random().toString(36).substring(7)}`,
      tabIds: component,
      name: clusterName,
      color,
      createdAt: now,
      updatedAt: now,
    });
  }

  return updatedClusters;
}

/**
 * Finds the best cluster for a new tab
 * @param tabId ID of the new tab
 * @param clusters Existing clusters
 * @param allTabs All tabs including the new one
 * @param history Tab activation history
 * @param config Optional clustering configuration
 * @returns Cluster ID if match found, undefined otherwise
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

  // Calculate similarity to all tabs in each cluster
  let bestClusterId: string | undefined;
  let bestScore = cfg.threshold;

  for (const cluster of clusters) {
    let totalScore = 0;
    let count = 0;

    for (const existingTabId of cluster.tabIds) {
      const existingTab = allTabs.find((t) => t.id === existingTabId);
      if (!existingTab) continue;

      // Import calculateSimilarity from similarity module
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { calculateSimilarity } = require('./similarity');
      const similarity = calculateSimilarity(
        newTab,
        existingTab,
        history,
        cfg.similarityConfig
      );

      if (similarity.score >= cfg.threshold) {
        totalScore += similarity.score;
        count++;
      }
    }

    // Average similarity to cluster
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
