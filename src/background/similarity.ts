// Copyright 2024
// Similarity scoring engine for tab grouping

import { TabMetadata, TabActivationHistory, SimilarityScore } from './types';
import {
  calculateKeywordSimilarity,
  parseUrl,
  ParsedUrl,
} from './utils/keywords';
import { cosineTitleScore, TitleEmbeddings } from './embeddings';
import {
  calculateProjectScore,
  findProjects,
  type TabProjects,
} from './projects';

/**
 * Configuration for similarity calculation
 */
export interface SimilarityConfig {
  /** Weight for temporal proximity (default: 0.3) */
  temporalWeight: number;
  /** Weight for domain affinity (default: 0.25) */
  domainWeight: number;
  /** Weight for title similarity (default: 0.25) */
  titleWeight: number;
  /** Weight for switch correlation (default: 0.2) */
  switchWeight: number;
  /**
   * Share of the score that the project decides when both tabs show one. The
   * other signals share the rest. When a tab shows none, they decide alone.
   */
  projectWeight: number;
  /** Temporal window in milliseconds (default: 180000 = 3 minutes) */
  temporalWindow: number;
  /** MiniLM vectors keyed by tab id. When both tabs have a vector, titles are compared by cosine. */
  titleEmbeddings?: TitleEmbeddings;
  /** Projects keyed by tab id. A matrix finds them itself when left out. */
  projects?: TabProjects;
}

const DEFAULT_CONFIG: SimilarityConfig = {
  temporalWeight: 0.3,
  domainWeight: 0.25,
  titleWeight: 0.25,
  switchWeight: 0.2,
  projectWeight: 0.5,
  temporalWindow: 180000, // 3 minutes
};

// Named so that bench/ can vary them.
/** Domain score for two pages on one site. */
const SAME_SITE_SCORE = 0.45;
/** Added to SAME_SITE_SCORE in proportion to the shared URL path. */
const SHARED_PATH_SCORE = 0.3;
/** Domain score for two subdomains of one registrable domain. */
const SAME_DOMAIN_SCORE = 0.5;
/** Decayed switch count at which the switch score reaches 1. */
const FULL_SWITCH_COUNT = 5;

function creationTimeKnown(tab: TabMetadata): boolean {
  return tab.createdAtKnown !== false;
}

/**
 * Calculates temporal proximity score based on tab creation times.
 * Uses a single continuous curve so the score never rises as the gap grows.
 * @returns Score between 0 and 1, or null when either creation time is unknown
 */
export function calculateTemporalScore(
  tab1: TabMetadata,
  tab2: TabMetadata,
  temporalWindow: number
): number | null {
  if (!creationTimeKnown(tab1) || !creationTimeKnown(tab2)) {
    return null;
  }

  const timeDiff = Math.abs(tab1.createdAt - tab2.createdAt);
  if (!Number.isFinite(temporalWindow) || temporalWindow <= 0) {
    return timeDiff === 0 ? 1 : 0;
  }

  return Math.exp(-timeDiff / temporalWindow);
}

function pathSimilarity(path1: string, path2: string): number {
  const path1Parts = path1.split('/').filter((p) => p);
  const path2Parts = path2.split('/').filter((p) => p);
  if (path1Parts.length === 0 && path2Parts.length === 0) {
    return 1;
  }
  const minLength = Math.min(path1Parts.length, path2Parts.length);
  let matchingParts = 0;
  for (let i = 0; i < minLength; i++) {
    if (path1Parts[i] === path2Parts[i]) {
      matchingParts++;
    } else {
      break;
    }
  }
  return matchingParts / Math.max(path1Parts.length, path2Parts.length, 1);
}

/**
 * Calculates domain affinity from already-parsed URL fields.
 */
function calculateDomainScoreFromParsed(
  parsed1: ParsedUrl,
  parsed2: ParsedUrl
): number {
  if (!parsed1.hostKey || !parsed2.hostKey) {
    return 0;
  }

  // IP addresses and localhost are identified by host+port, not by labels.
  if (parsed1.isIp || parsed2.isIp) {
    return parsed1.hostKey === parsed2.hostKey ? 1.0 : 0;
  }

  if (parsed1.hostKey === parsed2.hostKey) {
    const specialized = (key: string) =>
      key.startsWith('youtube:') ||
      key.startsWith('gdocs:') ||
      key.startsWith('gsearch:');

    if (parsed1.resourceKey && parsed1.resourceKey === parsed2.resourceKey) {
      return 1.0;
    }

    // Same site, different identified resource (video, doc, search query)
    if (
      specialized(parsed1.resourceKey) &&
      specialized(parsed2.resourceKey) &&
      parsed1.resourceKey !== parsed2.resourceKey
    ) {
      return SAME_SITE_SCORE;
    }

    if (parsed1.basePath === parsed2.basePath && parsed1.basePath !== '/') {
      return 1.0;
    }

    if (
      parsed1.basePath &&
      parsed2.basePath &&
      parsed1.basePath !== '/' &&
      parsed2.basePath !== '/'
    ) {
      const overlap = pathSimilarity(parsed1.basePath, parsed2.basePath);
      return SAME_SITE_SCORE + overlap * SHARED_PATH_SCORE;
    }

    return SAME_SITE_SCORE;
  }

  if (
    parsed1.registrableDomain &&
    parsed1.registrableDomain === parsed2.registrableDomain
  ) {
    return SAME_DOMAIN_SCORE;
  }

  return 0;
}

/**
 * Calculates domain affinity score based on URLs
 */
export function calculateDomainScore(
  tab1: TabMetadata,
  tab2: TabMetadata
): number {
  return calculateDomainScoreFromParsed(parseUrl(tab1.url), parseUrl(tab2.url));
}

/**
 * Calculates title similarity. Uses MiniLM cosine when both tabs have a vector,
 * otherwise Jaccard overlap of extracted keywords.
 */
export function calculateTitleScore(
  tab1: TabMetadata,
  tab2: TabMetadata,
  titleEmbeddings?: TitleEmbeddings
): number {
  const left = titleEmbeddings?.get(tab1.id);
  const right = titleEmbeddings?.get(tab2.id);
  if (left && right) {
    return cosineTitleScore(left, right);
  }
  return calculateKeywordSimilarity(tab1.keywords, tab2.keywords);
}

/**
 * Calculates switch correlation score based on activation history.
 * Accepts decayed (fractional) counts.
 */
export function calculateSwitchScore(
  tab1: TabMetadata,
  tab2: TabMetadata,
  history: TabActivationHistory
): number {
  const [id1, id2] = [tab1.id, tab2.id].sort((a, b) => a - b);
  const pairKey = `${id1}-${id2}`;

  const switchCount = history.switchCounts.get(pairKey) || 0;
  if (switchCount <= 0) {
    return 0;
  }
  return Math.min(1, switchCount / FULL_SWITCH_COUNT);
}

function combineScores(
  parts: Array<{ value: number; weight: number }>
): number {
  let weighted = 0;
  let totalWeight = 0;
  for (const part of parts) {
    if (part.weight <= 0) {
      continue;
    }
    weighted += part.value * part.weight;
    totalWeight += part.weight;
  }
  if (totalWeight === 0) {
    return 0;
  }
  return weighted / totalWeight;
}

/**
 * Calculates overall similarity between two tabs
 */
export function calculateSimilarity(
  tab1: TabMetadata,
  tab2: TabMetadata,
  history: TabActivationHistory,
  config: Partial<SimilarityConfig> = {},
  parsedUrls?: { tab1: ParsedUrl; tab2: ParsedUrl }
): SimilarityScore {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  if (tab1.id === tab2.id) {
    return {
      tab1Id: tab1.id,
      tab2Id: tab2.id,
      score: 1.0,
      breakdown: {
        temporal: 1.0,
        domain: 1.0,
        title: 1.0,
        switch: 1.0,
      },
    };
  }

  const temporalOrNull = calculateTemporalScore(tab1, tab2, cfg.temporalWindow);
  const temporal = temporalOrNull ?? 0;
  const domain = parsedUrls
    ? calculateDomainScoreFromParsed(parsedUrls.tab1, parsedUrls.tab2)
    : calculateDomainScore(tab1, tab2);
  const title = calculateTitleScore(tab1, tab2, cfg.titleEmbeddings);
  const project = calculateProjectScore(
    cfg.projects?.get(tab1.id),
    cfg.projects?.get(tab2.id)
  );
  const switchScore =
    history.switchCounts.size > 0
      ? calculateSwitchScore(tab1, tab2, history)
      : 0;

  const parts = [
    { value: domain, weight: cfg.domainWeight },
    { value: title, weight: cfg.titleWeight },
    { value: switchScore, weight: cfg.switchWeight },
  ];
  if (temporalOrNull !== null) {
    parts.unshift({ value: temporal, weight: cfg.temporalWeight });
  }

  // When creation times are known, keep the original weighted sum so existing
  // weight configs stay comparable. When unknown, renormalise the rest.
  const withoutProject =
    temporalOrNull !== null
      ? temporal * cfg.temporalWeight +
        domain * cfg.domainWeight +
        title * cfg.titleWeight +
        switchScore * cfg.switchWeight
      : combineScores(parts);
  const score =
    project === null
      ? withoutProject
      : (1 - cfg.projectWeight) * withoutProject + cfg.projectWeight * project;

  return {
    tab1Id: tab1.id,
    tab2Id: tab2.id,
    score,
    breakdown: {
      temporal,
      domain,
      title,
      switch: switchScore,
      ...(project !== null && { project }),
    },
  };
}

/** The score of a pair, split into signals whose weights add up to 1. */
export function explainSimilarity(
  tab1: TabMetadata,
  tab2: TabMetadata,
  history: TabActivationHistory,
  config: Partial<SimilarityConfig> = {}
): {
  score: number;
  signals: Array<{ name: string; value: number; weight: number }>;
} {
  const cfg = { ...DEFAULT_CONFIG, ...config };
  const { score, breakdown } = calculateSimilarity(tab1, tab2, history, cfg);
  const usesTime =
    calculateTemporalScore(tab1, tab2, cfg.temporalWindow) !== null;
  const signals = [
    { name: 'Title', value: breakdown.title, weight: cfg.titleWeight },
    { name: 'Site', value: breakdown.domain, weight: cfg.domainWeight },
    { name: 'Switching', value: breakdown.switch, weight: cfg.switchWeight },
    {
      name: 'Opened together',
      value: breakdown.temporal,
      weight: usesTime ? cfg.temporalWeight : 0,
    },
  ].filter(({ weight }) => weight > 0);
  const total = signals.reduce((sum, { weight }) => sum + weight, 0);
  const { project } = breakdown;
  const rest = project === undefined ? 1 : 1 - cfg.projectWeight;
  return {
    score,
    signals: [
      ...(project === undefined
        ? []
        : [{ name: 'Project', value: project, weight: cfg.projectWeight }]),
      ...signals.map((signal) => ({
        ...signal,
        weight: (signal.weight / total) * rest,
      })),
    ],
  };
}

/** Compact same-window similarity scores keyed by tab index pairs. */
export class TabSimilarityStore {
  readonly size: number;

  constructor(
    private readonly tabs: TabMetadata[],
    private readonly parsedUrls: ParsedUrl[],
    private readonly indexById: Map<number, number>,
    private readonly scores: Float64Array,
    private readonly tabCount: number,
    private readonly history: TabActivationHistory,
    private readonly config: SimilarityConfig,
    pairCount: number
  ) {
    this.size = pairCount;
  }

  static fromTabs(
    tabs: TabMetadata[],
    history: TabActivationHistory,
    config: Partial<SimilarityConfig> = {}
  ): TabSimilarityStore {
    const parsedUrls = tabs.map((tab) => parseUrl(tab.url));
    const cfg = {
      ...DEFAULT_CONFIG,
      ...config,
      projects: config.projects ?? findProjects(tabs, parsedUrls),
    };
    const indexById = new Map(tabs.map((tab, index) => [tab.id, index]));
    const n = tabs.length;
    const scores = new Float64Array(n * n);
    let pairCount = 0;

    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (tabs[i].windowId !== tabs[j].windowId) {
          continue;
        }
        const similarity = calculateSimilarity(tabs[i], tabs[j], history, cfg, {
          tab1: parsedUrls[i],
          tab2: parsedUrls[j],
        });
        scores[i * n + j] = scores[j * n + i] = similarity.score;
        pairCount += 1;
      }
    }

    return new TabSimilarityStore(
      tabs,
      parsedUrls,
      indexById,
      scores,
      n,
      history,
      cfg,
      pairCount
    );
  }

  get projects(): TabProjects | undefined {
    return this.config.projects;
  }

  getScore(tab1Id: number, tab2Id: number): number {
    const i = this.indexById.get(tab1Id);
    const j = this.indexById.get(tab2Id);
    if (i === undefined || j === undefined) {
      return 0;
    }
    if (this.tabs[i].windowId !== this.tabs[j].windowId) {
      return 0;
    }
    return this.scores[i * this.tabCount + j];
  }

  forEachScoreAboveThreshold(
    threshold: number,
    visit: (tab1Id: number, tab2Id: number, score: number) => void
  ): void {
    const n = this.tabs.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this.tabs[i].windowId !== this.tabs[j].windowId) {
          continue;
        }
        const score = this.scores[i * this.tabCount + j];
        if (score >= threshold) {
          visit(this.tabs[i].id, this.tabs[j].id, score);
        }
      }
    }
  }

  toSimilarityScores(): SimilarityScore[] {
    const out: SimilarityScore[] = [];
    const n = this.tabs.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        if (this.tabs[i].windowId !== this.tabs[j].windowId) {
          continue;
        }
        out.push(
          calculateSimilarity(
            this.tabs[i],
            this.tabs[j],
            this.history,
            this.config,
            { tab1: this.parsedUrls[i], tab2: this.parsedUrls[j] }
          )
        );
      }
    }
    return out;
  }
}

/**
 * Calculates similarity matrix for tabs in the same window only.
 */
export function calculateSimilarityMatrix(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<SimilarityConfig> = {}
): TabSimilarityStore {
  return TabSimilarityStore.fromTabs(tabs, history, config);
}

export function similarityScoresFromMatrix(
  matrix: TabSimilarityStore
): SimilarityScore[] {
  return matrix.toSimilarityScores();
}

export function scoreForTabPair(
  matrix: TabSimilarityStore,
  tab1Id: number,
  tab2Id: number
): number {
  return matrix.getScore(tab1Id, tab2Id);
}

export function pairKey(tabId1: number, tabId2: number): string {
  const [a, b] = tabId1 < tabId2 ? [tabId1, tabId2] : [tabId2, tabId1];
  return `${a}-${b}`;
}
