// Copyright 2024
// Keyword extraction utilities for tab title analysis

import { parse as parseTld } from 'tldts';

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

const SITE_SUFFIX =
  /\s+[-|–—:]\s+(youtube|google|gmail|docs|github|gitlab|stackoverflow|reddit|twitter|x|facebook|linkedin|amazon|wikipedia|medium|notion|figma|slack)\s*$/i;

/**
 * Strips a trailing site name such as " - YouTube" so it is not treated as content.
 */
export function stripSiteSuffix(title: string): string {
  return title.replace(SITE_SUFFIX, '').trim();
}

function splitTitleWords(normalized: string): string[] {
  // Segmenter is useful for scripts written without spaces. Latin titles keep
  // hyphenated tokens such as "ci-cd" by splitting on whitespace only.
  const needsSegmenter = /[^\u0020-\u024F\s-]/.test(normalized);
  const Segmenter = (
    Intl as typeof Intl & {
      Segmenter?: new (
        locales?: string,
        options?: { granularity: string }
      ) => {
        segment: (
          input: string
        ) => Iterable<{ segment: string; isWordLike?: boolean }>;
      };
    }
  ).Segmenter;
  if (needsSegmenter && Segmenter) {
    const segmenter = new Segmenter(undefined, { granularity: 'word' });
    const words: string[] = [];
    for (const part of segmenter.segment(normalized)) {
      if (part.isWordLike) {
        words.push(part.segment);
      }
    }
    if (words.length > 0) {
      return words;
    }
  }
  return normalized.split(/\s+/).filter((word) => word.length > 0);
}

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

  const withoutSuffix = stripSiteSuffix(title);

  // Convert to lowercase and keep letters/numbers from any script
  const normalized = withoutSuffix
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s+#.-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = splitTitleWords(normalized);

  const wordCounts = new Map<string, number>();
  const wordPositions = new Map<string, number>();

  words.forEach((word, index) => {
    const cleaned = word.replace(/^[-.]+|[-.]+$/g, '');
    if (!cleaned || cleaned === '-' || cleaned === '--' || cleaned === '---') {
      return;
    }

    const isTooShort = cleaned.length < 2;
    if (isTooShort || STOP_WORDS.has(cleaned) || /^\d+$/.test(cleaned)) {
      return;
    }

    if (!wordPositions.has(cleaned)) {
      wordPositions.set(cleaned, index);
    }

    wordCounts.set(cleaned, (wordCounts.get(cleaned) || 0) + 1);
  });

  const scored = Array.from(wordCounts.entries()).map(([word, count]) => {
    const position = wordPositions.get(word) || 0;
    const positionScore = 1 - (position / Math.max(words.length, 1)) * 0.3;
    const frequencyScore = count;
    const score = frequencyScore * 2 + positionScore;
    return { word, score };
  });

  scored.sort((a, b) => b.score - a.score);

  return scored.slice(0, maxKeywords).map((item) => item.word);
}

/**
 * Calculates Jaccard similarity between two keyword sets.
 * Empty sets score 0: missing keywords are not evidence of similarity.
 */
export function calculateKeywordSimilarity(
  keywords1: string[],
  keywords2: string[]
): number {
  if (keywords1.length === 0 || keywords2.length === 0) {
    return 0.0;
  }

  const set1 = new Set(keywords1);
  const set2 = new Set(keywords2);

  const intersection = new Set([...set1].filter((x) => set2.has(x)));
  const union = new Set([...set1, ...set2]);

  return intersection.size / union.size;
}

/**
 * Parsed URL fields used by similarity scoring.
 * Invalid URLs produce empty strings, matching extractDomain/extractBasePath.
 */
export interface ParsedUrl {
  domain: string;
  hostname: string;
  hostKey: string;
  registrableDomain: string;
  basePath: string;
  path: string;
  port: string;
  isIp: boolean;
  resourceKey: string;
}

function stripWww(hostname: string): string {
  return hostname.replace(/^www\./i, '');
}

function isIpHostname(hostname: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
    return true;
  }
  return hostname.includes(':');
}

function resourceKeyForUrl(urlObj: URL, hostKey: string): string {
  const host = stripWww(urlObj.hostname).toLowerCase();

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'youtu.be'
  ) {
    const videoId =
      urlObj.searchParams.get('v') ||
      (host === 'youtu.be'
        ? urlObj.pathname.split('/').filter(Boolean)[0]
        : undefined);
    if (videoId) {
      return `youtube:${videoId}`;
    }
  }

  if (host === 'docs.google.com') {
    const match = urlObj.pathname.match(
      /^\/(document|spreadsheets|presentation|forms)\/d\/([^/]+)/
    );
    if (match) {
      return `gdocs:${match[1]}:${match[2]}`;
    }
  }

  if (
    (host === 'google.com' || host.endsWith('.google.com')) &&
    urlObj.pathname === '/search'
  ) {
    const query = urlObj.searchParams.get('q');
    if (query) {
      return `gsearch:${query}`;
    }
  }

  return `${hostKey}${urlObj.pathname}`;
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
    const hostname = urlObj.hostname;
    const stripped = stripWww(hostname);
    const port = urlObj.port;
    const hostKey = port ? `${stripped}:${port}` : stripped;
    const pathParts = urlObj.pathname.split('/').filter((p) => p.length > 0);
    const tld = parseTld(hostname, { allowPrivateDomains: true });
    const isLocal = stripped === 'localhost' || stripped.endsWith('.localhost');
    const isIp = Boolean(tld.isIp) || isIpHostname(hostname) || isLocal;
    const registrableDomain = isIp ? hostKey : tld.domain || stripped;

    return {
      domain: hostname,
      hostname,
      hostKey,
      registrableDomain,
      basePath: '/' + pathParts.slice(0, depth).join('/'),
      path: urlObj.pathname || '/',
      port,
      isIp,
      resourceKey: resourceKeyForUrl(urlObj, hostKey),
    };
  } catch {
    return {
      domain: '',
      hostname: '',
      hostKey: '',
      registrableDomain: '',
      basePath: '',
      path: '',
      port: '',
      isIp: false,
      resourceKey: '',
    };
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

/**
 * Human-readable site name for fallback group titles.
 */
export function siteNameFromUrl(url: string): string {
  const parsed = parseUrl(url);
  const source = parsed.registrableDomain || parsed.hostKey || parsed.domain;
  if (!source) {
    return 'Untitled Group';
  }
  const label = source.split('.')[0] || source;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
