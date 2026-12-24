// Copyright 2024
// Similarity scoring engine for tab grouping

import { TabMetadata, TabActivationHistory, SimilarityScore } from './types';
import {
  calculateKeywordSimilarity,
  parseUrl,
  ParsedUrl,
} from './utils/keywords';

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
  /** Temporal window in milliseconds (default: 180000 = 3 minutes) */
  temporalWindow: number;
}

const DEFAULT_CONFIG: SimilarityConfig = {
  temporalWeight: 0.3,
  domainWeight: 0.25,
  titleWeight: 0.25,
  switchWeight: 0.2,
  temporalWindow: 180000, // 3 minutes
};

/**
 * Calculates temporal proximity score based on tab creation times
 * @param tab1 First tab
 * @param tab2 Second tab
 * @param temporalWindow Time window in milliseconds
 * @returns Score between 0 and 1
 */
export function calculateTemporalScore(
  tab1: TabMetadata,
  tab2: TabMetadata,
  temporalWindow: number
): number {
  const timeDiff = Math.abs(tab1.createdAt - tab2.createdAt);

  // If within the temporal window, score decreases linearly
  if (timeDiff <= temporalWindow) {
    return 1 - timeDiff / temporalWindow;
  }

  // Beyond the window, score decays exponentially
  const decay = Math.exp(-(timeDiff - temporalWindow) / temporalWindow);
  return decay;
}

/**
 * Calculates domain affinity from already-parsed URL fields.
 */
function calculateDomainScoreFromParsed(
  parsed1: ParsedUrl,
  parsed2: ParsedUrl
): number {
  const domain1 = parsed1.domain;
  const domain2 = parsed2.domain;

  if (!domain1 || !domain2) {
    return 0;
  }

  // Exact domain match
  if (domain1 === domain2) {
    // Check if same base path for extra affinity
    const path1 = parsed1.basePath;
    const path2 = parsed2.basePath;

    if (path1 === path2 && path1 !== '/') {
      return 1.0; // Same domain and base path
    }

    // Check for partial path overlap
    if (path1 && path2 && path1 !== '/' && path2 !== '/') {
      const path1Parts = path1.split('/').filter((p) => p);
      const path2Parts = path2.split('/').filter((p) => p);
      const minLength = Math.min(path1Parts.length, path2Parts.length);

      if (minLength > 0) {
        let matchingParts = 0;
        for (let i = 0; i < minLength; i++) {
          if (path1Parts[i] === path2Parts[i]) {
            matchingParts++;
          } else {
            break;
          }
        }
        const pathSimilarity =
          matchingParts / Math.max(path1Parts.length, path2Parts.length);
        return 0.7 + pathSimilarity * 0.3; // 0.7-1.0 range
      }
    }

    return 0.7; // Same domain, different paths
  }

  // Check for subdomain relationship (e.g., api.github.com vs github.com)
  const domain1Parts = domain1.split('.');
  const domain2Parts = domain2.split('.');

  // Get base domains (last 2 parts, e.g., "github.com")
  const base1 = domain1Parts.slice(-2).join('.');
  const base2 = domain2Parts.slice(-2).join('.');

  if (base1 === base2) {
    return 0.5; // Related subdomains
  }

  return 0;
}

/**
 * Calculates domain affinity score based on URLs
 * @param tab1 First tab
 * @param tab2 Second tab
 * @returns Score between 0 and 1
 */
export function calculateDomainScore(
  tab1: TabMetadata,
  tab2: TabMetadata
): number {
  return calculateDomainScoreFromParsed(parseUrl(tab1.url), parseUrl(tab2.url));
}

/**
 * Calculates title keyword similarity score
 * @param tab1 First tab
 * @param tab2 Second tab
 * @returns Score between 0 and 1
 */
export function calculateTitleScore(
  tab1: TabMetadata,
  tab2: TabMetadata
): number {
  return calculateKeywordSimilarity(tab1.keywords, tab2.keywords);
}

/**
 * Calculates switch correlation score based on activation history
 * @param tab1 First tab
 * @param tab2 Second tab
 * @param history Activation history
 * @returns Score between 0 and 1
 */
export function calculateSwitchScore(
  tab1: TabMetadata,
  tab2: TabMetadata,
  history: TabActivationHistory
): number {
  // Generate consistent key for tab pair (sorted by ID)
  const [id1, id2] = [tab1.id, tab2.id].sort((a, b) => a - b);
  const pairKey = `${id1}-${id2}`;

  const switchCount = history.switchCounts.get(pairKey) || 0;

  // Score based on switch frequency
  // 1 switch = 0.2, 3 switches = 0.5, 5+ switches = 1.0
  if (switchCount === 0) return 0;
  if (switchCount === 1) return 0.2;
  if (switchCount === 2) return 0.4;
  if (switchCount === 3) return 0.6;
  if (switchCount === 4) return 0.8;
  return 1.0;
}

/**
 * Calculates overall similarity between two tabs
 * @param tab1 First tab
 * @param tab2 Second tab
 * @param history Activation history
 * @param config Optional configuration (uses defaults if not provided)
 * @returns SimilarityScore object with overall score and breakdown
 */
export function calculateSimilarity(
  tab1: TabMetadata,
  tab2: TabMetadata,
  history: TabActivationHistory,
  config: Partial<SimilarityConfig> = {},
  parsedUrls?: { tab1: ParsedUrl; tab2: ParsedUrl }
): SimilarityScore {
  const cfg = { ...DEFAULT_CONFIG, ...config };

  // Special case: same tab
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

  // Calculate individual scores
  const temporal = calculateTemporalScore(tab1, tab2, cfg.temporalWindow);
  const domain = parsedUrls
    ? calculateDomainScoreFromParsed(parsedUrls.tab1, parsedUrls.tab2)
    : calculateDomainScore(tab1, tab2);
  const title = calculateTitleScore(tab1, tab2);
  const switchScore = calculateSwitchScore(tab1, tab2, history);

  // Calculate weighted sum
  const score =
    temporal * cfg.temporalWeight +
    domain * cfg.domainWeight +
    title * cfg.titleWeight +
    switchScore * cfg.switchWeight;

  return {
    tab1Id: tab1.id,
    tab2Id: tab2.id,
    score,
    breakdown: {
      temporal,
      domain,
      title,
      switch: switchScore,
    },
  };
}

/**
 * Calculates similarity matrix for all tabs
 * @param tabs Array of tabs
 * @param history Activation history
 * @param config Optional configuration
 * @returns Map of tab pairs to similarity scores
 */
export function calculateSimilarityMatrix(
  tabs: TabMetadata[],
  history: TabActivationHistory,
  config: Partial<SimilarityConfig> = {}
): Map<string, SimilarityScore> {
  const matrix = new Map<string, SimilarityScore>();
  // Parse each tab URL once, then reuse hostname/path for every pair.
  const parsedUrls = tabs.map((tab) => parseUrl(tab.url));

  for (let i = 0; i < tabs.length; i++) {
    for (let j = i + 1; j < tabs.length; j++) {
      const similarity = calculateSimilarity(
        tabs[i],
        tabs[j],
        history,
        config,
        { tab1: parsedUrls[i], tab2: parsedUrls[j] }
      );
      const [id1, id2] = [tabs[i].id, tabs[j].id].sort((a, b) => a - b);
      matrix.set(`${id1}-${id2}`, similarity);
    }
  }

  return matrix;
}
