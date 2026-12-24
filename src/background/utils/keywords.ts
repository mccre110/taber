// Copyright 2024
// Keyword extraction utilities for tab title analysis

/**
 * Common stop words to filter out from titles
 */
const STOP_WORDS = new Set([
  'a',
  'an',
  'and',
  'are',
  'as',
  'at',
  'be',
  'by',
  'for',
  'from',
  'has',
  'he',
  'in',
  'is',
  'it',
  'its',
  'of',
  'on',
  'that',
  'the',
  'to',
  'was',
  'will',
  'with',
  'this',
  'but',
  'they',
  'have',
  'had',
  'what',
  'when',
  'where',
  'who',
  'which',
  'why',
  'how',
  'can',
  'could',
  'would',
  'should',
  'may',
  'might',
  'must',
  'shall',
  'do',
  'does',
  'did',
  'about',
  'after',
  'all',
  'also',
  'am',
  'any',
  'been',
  'before',
  'being',
  'between',
  'both',
  'each',
  'few',
  'get',
  'got',
  'into',
  'just',
  'like',
  'more',
  'most',
  'no',
  'not',
  'now',
  'only',
  'or',
  'other',
  'our',
  'out',
  'over',
  'same',
  'so',
  'some',
  'such',
  'than',
  'then',
  'there',
  'these',
  'through',
  'too',
  'under',
  'up',
  'very',
  'way',
  'we',
  'well',
  'were',
  'you',
  'your',
]);

/**
 * Extracts keywords from a title string
 * @param title The title to extract keywords from
 * @param maxKeywords Maximum number of keywords to return (default: 5)
 * @returns Array of extracted keywords, sorted by importance
 */
export function extractKeywords(
  title: string,
  maxKeywords: number = 5
): string[] {
  if (!title || title.trim().length === 0) {
    return [];
  }

  // Convert to lowercase and normalize
  const normalized = title
    .toLowerCase()
    // Remove special characters but keep spaces and hyphens
    .replace(/[^\w\s-]/g, ' ')
    // Replace multiple spaces with single space
    .replace(/\s+/g, ' ')
    .trim();

  // Split into words
  const words = normalized.split(/\s+/);

  // Filter and count words
  const wordCounts = new Map<string, number>();
  const wordPositions = new Map<string, number>();

  words.forEach((word, index) => {
    // Skip very short words (1 char), numbers, and stop words
    // Allow 2-char words if they're uppercase acronyms (like CI, CD, AI)
    const isTooShort =
      word.length < 2 || (word.length === 2 && !word.match(/^[a-z]{2}$/));
    if (isTooShort || STOP_WORDS.has(word) || /^\d+$/.test(word)) {
      return;
    }

    // Track first position (earlier words are slightly more important)
    if (!wordPositions.has(word)) {
      wordPositions.set(word, index);
    }

    // Count occurrences
    wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
  });

  // Score words using frequency and position
  const scored = Array.from(wordCounts.entries()).map(([word, count]) => {
    const position = wordPositions.get(word) || 0;
    // Earlier words get slight boost, frequency matters more
    const positionScore = 1 - (position / words.length) * 0.3;
    const frequencyScore = count;
    const score = frequencyScore * 2 + positionScore;
    return { word, score };
  });

  // Sort by score (descending) and take top N
  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, maxKeywords).map((item) => item.word);
}

/**
 * Calculates Jaccard similarity between two keyword sets
 * @param keywords1 First set of keywords
 * @param keywords2 Second set of keywords
 * @returns Jaccard similarity score (0-1)
 */
export function calculateKeywordSimilarity(
  keywords1: string[],
  keywords2: string[]
): number {
  if (keywords1.length === 0 && keywords2.length === 0) {
    return 1.0; // Both empty = identical
  }

  if (keywords1.length === 0 || keywords2.length === 0) {
    return 0.0; // One empty = no similarity
  }

  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);

  // Intersection
  const intersection = new Set([...set1].filter((x) => set2.has(x)));

  // Union
  const union = new Set([...set1, ...set2]);

  return intersection.size / union.size;
}

/**
 * Parsed URL fields used by similarity scoring.
 * Invalid URLs produce empty strings, matching extractDomain/extractBasePath.
 */
export interface ParsedUrl {
  domain: string;
  basePath: string;
}

/**
 * Parses a URL once and returns the domain and base path used for scoring.
 * @param url The URL to parse
 * @param depth Maximum path depth to extract (default: 2)
 * @returns Parsed domain and base path
 */
export function parseUrl(url: string, depth: number = 2): ParsedUrl {
  try {
    const urlObj = new URL(url);
    const pathParts = urlObj.pathname.split('/').filter((p) => p.length > 0);
    return {
      domain: urlObj.hostname,
      basePath: '/' + pathParts.slice(0, depth).join('/'),
    };
  } catch {
    return { domain: '', basePath: '' };
  }
}

/**
 * Extracts domain from a URL
 * @param url The URL to extract domain from
 * @returns Domain string (e.g., "github.com")
 */
export function extractDomain(url: string): string {
  return parseUrl(url).domain;
}

/**
 * Extracts base path from a URL (e.g., "/user/repo" from "https://github.com/user/repo/issues")
 * @param url The URL to extract path from
 * @param depth Maximum path depth to extract (default: 2)
 * @returns Base path string
 */
export function extractBasePath(url: string, depth: number = 2): string {
  return parseUrl(url, depth).basePath;
}
