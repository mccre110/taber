// Copyright 2024
// Clustering engine for grouping tabs based on similarity

import { TabMetadata, TabActivationHistory, Cluster } from './types';
import {
  calculateSimilarityMatrix,
  SimilarityConfig,
  pairKey,
  scoreForTabPair,
  TabSimilarityStore,
} from './similarity';
import { WeightedGraph } from './utils/graph';
import type { TabProject, TabProjects } from './projects';
import { parseUrl, siteNameFromUrl } from './utils/keywords';

/**
 * Configuration for clustering
 */
export interface ClusteringConfig {
  /** Minimum similarity score for edges (default: 0.325) */
  threshold: number;
  /** Similarity calculation config */
  similarityConfig?: Partial<SimilarityConfig>;
  /** Precomputed pair scores; when set, the graph reuses this matrix */
  similarityMatrix?: TabSimilarityStore;
  /** Cluster IDs that already have a Chrome group; used as a matching tie-break */
  groupedClusterIds?: Set<string>;
  /** Manual cannot-link pairs, keyed as "id1-id2" with id1 < id2 */
  cannotLink?: Set<string>;
  /** Manual must-link pairs, keyed as "id1-id2" with id1 < id2 */
  mustLink?: Set<string>;
  /** Tabs the user placed by hand; used only as a matching tie-break */
  manualTabIds?: Set<number>;
}

const DEFAULT_CONFIG: ClusteringConfig = {
  threshold: 0.325,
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

const SITE_NAME_KEYWORDS = new Set([
  'github',
  'gitlab',
  'youtube',
  'google',
  'gmail',
  'stackoverflow',
  'reddit',
  'twitter',
  'facebook',
  'linkedin',
  'amazon',
  'wikipedia',
  'medium',
  'notion',
  'figma',
  'slack',
]);

export function buildGlobalKeywordCount(
  allTabs: TabMetadata[]
): Map<string, number> {
  const globalTabCount = new Map<string, number>();
  for (const tab of allTabs) {
    const seen = new Set(tab.keywords);
    for (const keyword of seen) {
      globalTabCount.set(keyword, (globalTabCount.get(keyword) || 0) + 1);
    }
  }
  return globalTabCount;
}

/** The project that at least half of these tabs belong to. */
function mainProject(
  tabs: TabMetadata[],
  projects: TabProjects | undefined
): TabProject | undefined {
  const counts = new Map<string, { project: TabProject; count: number }>();
  for (const tab of tabs) {
    const project = projects?.get(tab.id);
    if (!project) continue;
    const entry = counts.get(project.id) ?? { project, count: 0 };
    entry.count += 1;
    counts.set(project.id, entry);
  }
  const [first, second] = [...counts.values()].sort(
    (a, b) => b.count - a.count
  );
  if (!first || first.count === second?.count) return undefined;
  return first.count * 2 >= tabs.length ? first.project : undefined;
}

const spansSites = (tabs: TabMetadata[]) =>
  tabs.length > 1 &&
  new Set(tabs.map((tab) => parseUrl(tab.url).hostKey)).size > 1;

/**
 * Generates a cluster name. Tabs of several sites are named after their project
 * if they show one. Otherwise the name comes from keywords shared by every tab,
 * preferring words that are rare outside the cluster. Failing that, tabs of
 * several sites get the words most of them share, and mixed tabs of one site
 * get the site name instead of a mashup of unrelated titles.
 */
export function generateClusterName(
  tabIds: number[],
  tabMap: Map<number, TabMetadata>,
  allTabs?: TabMetadata[],
  globalKeywordCount?: Map<string, number>,
  projects?: TabProjects
): string {
  const tabs = tabIds.flatMap((id) => tabMap.get(id) ?? []);
  if (tabs.length === 0) return 'Untitled Group';

  const project = mainProject(tabs, projects);
  if (project && spansSites(tabs)) return project.name;

  const keywordTabCount = buildGlobalKeywordCount(tabs);
  const globalTabCount =
    globalKeywordCount ??
    buildGlobalKeywordCount(allTabs ?? Array.from(tabMap.values()));
  const rarity = (keyword: string) => 1 / (globalTabCount.get(keyword) || 1);
  const isSiteName = (keyword: string) => SITE_NAME_KEYWORDS.has(keyword);
  const sharedBy = (requiredTabs: number) =>
    Array.from(keywordTabCount.entries())
      .filter(([, count]) => count >= requiredTabs)
      .sort(
        (a, b) =>
          (requiredTabs < tabs.length ? b[1] - a[1] : 0) ||
          rarity(b[0]) - rarity(a[0]) ||
          a[0].localeCompare(b[0])
      )
      .map(([keyword]) => keyword);
  const nameFrom = (keywords: string[]) =>
    keywords.slice(0, 3).map(capitalize).join(' ');

  const ranked = sharedBy(tabs.length);
  const distinctive = ranked.filter((keyword) => !isSiteName(keyword));
  if (distinctive.length > 0) return nameFrom(distinctive);
  if (project) return project.name;
  if (ranked.length > 0) return nameFrom(ranked);

  if (spansSites(tabs)) {
    const common = sharedBy(Math.max(2, Math.ceil(tabs.length / 2))).filter(
      (keyword) => !isSiteName(keyword)
    );
    if (common.length > 0) return nameFrom(common.slice(0, 1));
  }
  return siteNameFromUrl(tabs[0].url);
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

  similarityMatrix.forEachScoreAboveThreshold(
    config.threshold,
    (id1, id2, score) => {
      graph.addEdge(id1, id2, score);
    }
  );

  return graph;
}

function scoreLookup(
  matrix: TabSimilarityStore
): (a: number, b: number) => number {
  return (a, b) => scoreForTabPair(matrix, a, b);
}

function pairsMeet(
  a: number[],
  b: number[],
  pairs: Set<string> | undefined
): boolean {
  if (!pairs) return false;
  for (const idA of a) {
    for (const idB of b) {
      if (pairs.has(pairKey(idA, idB))) {
        return true;
      }
    }
  }
  return false;
}

/** Tabs that match a must-linked tab can join that pair on this run. */
function expandMustLink(
  tabs: TabMetadata[],
  matrix: TabSimilarityStore,
  threshold: number,
  mustLink: Set<string> | undefined,
  cannotLink: Set<string> | undefined
): Set<string> | undefined {
  if (!mustLink || mustLink.size === 0) return mustLink;
  const next = new Set(mustLink);
  const linked = new Set<number>();
  for (const key of mustLink) {
    const [left, right] = key.split('-').map(Number);
    linked.add(left);
    linked.add(right);
  }
  const getScore = scoreLookup(matrix);
  for (const tab of tabs) {
    if (linked.has(tab.id)) continue;
    for (const id of linked) {
      if (cannotLink?.has(pairKey(tab.id, id))) continue;
      if (getScore(tab.id, id) >= threshold) {
        next.add(pairKey(tab.id, id));
      }
    }
  }
  return next;
}

function clusterWindow(
  tabs: TabMetadata[],
  matrix: TabSimilarityStore,
  threshold: number,
  cannotLink?: Set<string>,
  mustLink?: Set<string>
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
  const linked = expandMustLink(tabs, matrix, threshold, mustLink, cannotLink);

  return graph.findAverageLinkageClusters(
    threshold,
    getScore,
    (a, b) => {
      const windowA = tabWindow.get(a[0]);
      const windowB = tabWindow.get(b[0]);
      if (windowA !== windowB) {
        return false;
      }
      return !pairsMeet(a, b, cannotLink);
    },
    (a, b) => pairsMeet(a, b, linked)
  );
}

function componentsForTabs(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  cfg: ClusteringConfig
): {
  components: number[][];
  tabMap: Map<number, TabMetadata>;
  matrix: TabSimilarityStore;
} {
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
      ...clusterWindow(
        windowTabs,
        matrix,
        cfg.threshold,
        cfg.cannotLink,
        cfg.mustLink
      )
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
  const { components, tabMap, matrix } = componentsForTabs(tabs, history, cfg);
  const globalKeywordCount = buildGlobalKeywordCount(tabs);

  const clusters: Cluster[] = [];
  const now = Date.now();
  const used: chrome.tabGroups.ColorEnum[] = [];

  for (const component of components) {
    const clusterName = generateClusterName(
      component,
      tabMap,
      tabs,
      globalKeywordCount,
      matrix.projects
    );
    const windowId = tabMap.get(component[0])?.windowId;
    const color = component.length >= 2 ? pickLeastUsedColor(used) : 'grey';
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
  const { components, tabMap, matrix } = componentsForTabs(tabs, history, cfg);
  const globalKeywordCount = buildGlobalKeywordCount(tabs);

  const pairs: Array<{
    clusterIndex: number;
    componentIndex: number;
    overlap: number;
    autoOverlap: number;
    hasGroup: boolean;
  }> = [];

  for (
    let clusterIndex = 0;
    clusterIndex < existingClusters.length;
    clusterIndex++
  ) {
    const cluster = existingClusters[clusterIndex];
    const clusterTabsSet = new Set(cluster.tabIds);
    for (
      let componentIndex = 0;
      componentIndex < components.length;
      componentIndex++
    ) {
      const overlapping = components[componentIndex].filter((tabId) =>
        clusterTabsSet.has(tabId)
      );
      const overlap = overlapping.length;
      if (overlap > 0) {
        pairs.push({
          clusterIndex,
          componentIndex,
          overlap,
          autoOverlap: overlapping.filter(
            (tabId) => !cfg.manualTabIds?.has(tabId)
          ).length,
          hasGroup: cfg.groupedClusterIds?.has(cluster.id) ?? false,
        });
      }
    }
  }

  pairs.sort((a, b) => {
    if (b.overlap !== a.overlap) return b.overlap - a.overlap;
    if (a.hasGroup !== b.hasGroup) return a.hasGroup ? -1 : 1;
    if (b.autoOverlap !== a.autoOverlap) return b.autoOverlap - a.autoOverlap;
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
      const generated = generateClusterName(
        component,
        tabMap,
        tabs,
        globalKeywordCount,
        matrix.projects
      );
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
    const clusterName = generateClusterName(
      component,
      tabMap,
      tabs,
      globalKeywordCount,
      matrix.projects
    );
    const color = component.length >= 2 ? pickLeastUsedColor(used) : 'grey';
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
