// MiniLM title embeddings for grouping. English model runs in an offscreen page.

import { parseUrl, stripSiteSuffix } from './utils/keywords';
import type { TabMetadata } from './types';
import { log, plural, reportError } from './developerLog';
import { embedTextsOffscreen } from './embeddingHost';
import { MINILM_MODEL_ID } from '../shared/minilm';
import {
  base64ToFloat32Array,
  float32ArrayToBase64,
} from '../shared/vectorBase64';

export { MINILM_MODEL_ID };
/** Mean cosine of MiniLM+host vectors from titles in different bench sessions. */
export const MINILM_HOST_MU = 0.07832073204716562;
export const EMBEDDING_CACHE_KEY = 'taberTitleEmbeddings';

/** Cautious MiniLM+host weights: title embeddings are the main signal. */
export const MINILM_SIMILARITY_CONFIG = {
  temporalWeight: 0,
  domainWeight: 0.2,
  titleWeight: 0.7,
  switchWeight: 0.1,
  projectWeight: 0.5,
};

export type TitleEmbeddings = Map<number, Float32Array>;

type EmbedFn = (texts: string[]) => Promise<Float32Array[]>;

let embedOverride: EmbedFn | null = null;
const memoryCache = new Map<string, Float32Array>();
let cacheLoaded = false;

export function setEmbedderForTests(embedder: EmbedFn | null): void {
  embedOverride = embedder;
}

const EMBEDDING_TITLE_CHAR_LIMIT = 256;
const EMBED_BATCH_SIZE = 16;
const LEADING_TAB_COUNTER = /^\(\d+\+?\) /;

function capTitleWithoutSplittingSurrogate(text: string, max: number): string {
  if (text.length <= max) {
    return text;
  }
  let end = max;
  while (end > 0) {
    const code = text.charCodeAt(end);
    if (code >= 0xdc00 && code <= 0xdfff) {
      end--;
      continue;
    }
    break;
  }
  return text.slice(0, end);
}

function stripLeadingTabCounter(title: string): string {
  return title.replace(LEADING_TAB_COUNTER, '');
}

export function embeddingText(title: string, url: string): string {
  const withoutCounter = stripLeadingTabCounter(title);
  const stripped = stripSiteSuffix(withoutCounter) || withoutCounter;
  const capped = capTitleWithoutSplittingSurrogate(
    stripped,
    EMBEDDING_TITLE_CHAR_LIMIT
  );
  const host = parseUrl(url).hostKey;
  return host ? `${capped} (${host})` : capped;
}

/** Titles cannot contain a line break, so the two kinds of key never clash. */
function cacheKey(tab: TabMetadata): string {
  const text = embeddingText(tab.title, tab.url);
  return tab.incognito ? `private\n${text}` : text;
}

export function cosineTitleScore(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  mu: number = MINILM_HOST_MU
): number {
  const n = Math.min(a.length, b.length);
  let dot = 0;
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
  }
  if (mu >= 1) {
    return Math.max(0, Math.min(1, dot));
  }
  return Math.max(0, (dot - mu) / (1 - mu));
}

function sessionArea(): chrome.storage.StorageArea | undefined {
  return chrome.storage?.session;
}

function decodeVectorEntry(value: unknown): Float32Array | null {
  if (typeof value === 'string' && value.length > 0) {
    try {
      return base64ToFloat32Array(value);
    } catch {
      return null;
    }
  }
  if (Array.isArray(value) && value.length > 0) {
    return Float32Array.from(value as number[]);
  }
  return null;
}

async function loadCache(): Promise<void> {
  if (cacheLoaded) {
    return;
  }
  cacheLoaded = true;
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    const result = await area.get([EMBEDDING_CACHE_KEY]);
    const stored = result[EMBEDDING_CACHE_KEY] as
      | Record<string, unknown>
      | undefined;
    if (!stored) {
      return;
    }
    for (const [key, values] of Object.entries(stored)) {
      const vector = decodeVectorEntry(values);
      if (vector) {
        memoryCache.set(key, vector);
      }
    }
  } catch (error) {
    reportError('Failed to load title embedding cache', error);
  }
}

async function saveCache(): Promise<void> {
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    const stored: Record<string, string> = {};
    for (const [key, vector] of memoryCache.entries()) {
      stored[key] = float32ArrayToBase64(vector);
    }
    await area.set({ [EMBEDDING_CACHE_KEY]: stored });
  } catch (error) {
    reportError('Failed to save title embedding cache', error);
  }
}

export const rememberedTitles = () => memoryCache.size;

export async function clearEmbeddingCache(): Promise<void> {
  memoryCache.clear();
  cacheLoaded = true;
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    await area.remove(EMBEDDING_CACHE_KEY);
  } catch (error) {
    reportError('Failed to clear title embedding cache', error);
  }
}

async function loadExtractor(): Promise<EmbedFn> {
  if (embedOverride) {
    return embedOverride;
  }
  return embedTextsOffscreen;
}

/**
 * Returns one MiniLM vector per tab, keyed by tab id.
 * Vectors are cached by the embedding text (stripped title plus hostname).
 * A vector shifts slightly with the other titles in its batch, so private tabs
 * get their own batch and cache entries and cannot affect normal windows.
 */
export async function embedTabs(tabs: TabMetadata[]): Promise<TitleEmbeddings> {
  const byTab: TitleEmbeddings = new Map();
  await loadCache();
  let cacheChanged = false;
  let computed = 0;
  const startedAt = performance.now();

  if (tabs.length === 0) {
    cacheChanged = pruneEmbeddingCacheInMemory([]);
    if (cacheChanged) {
      await saveCache();
    }
    return byTab;
  }

  for (const incognito of [false, true]) {
    const missing = new Map<string, string>();
    for (const tab of tabs) {
      const key = cacheKey(tab);
      if (Boolean(tab.incognito) === incognito && !memoryCache.has(key)) {
        missing.set(key, embeddingText(tab.title, tab.url));
      }
    }
    if (missing.size === 0) {
      continue;
    }
    const embed = await loadExtractor();
    // Similar lengths together, because a batch is padded to its longest title.
    // A vector shifts slightly with its batch, so ties need a fixed order for
    // the groups not to depend on the order of the tabs.
    const entries = [...missing].sort(
      ([, a], [, b]) => a.length - b.length || (a < b ? -1 : 1)
    );
    for (let start = 0; start < entries.length; start += EMBED_BATCH_SIZE) {
      const batch = entries.slice(start, start + EMBED_BATCH_SIZE);
      const vectors = await embed(batch.map(([, text]) => text));
      batch.forEach(([key], index) => memoryCache.set(key, vectors[index]));
      cacheChanged = true;
      computed += batch.length;
      if (start + EMBED_BATCH_SIZE < entries.length) {
        await saveCache();
      }
    }
  }

  for (const tab of tabs) {
    const vector = memoryCache.get(cacheKey(tab));
    if (vector) {
      byTab.set(tab.id, vector);
    }
  }

  log('titles', () => {
    const ms = Math.round(performance.now() - startedAt);
    return `Title model: ${plural(computed, 'new title')} in ${ms} ms. Vectors ready for ${byTab.size} of ${plural(tabs.length, 'tab')}`;
  });

  if (pruneEmbeddingCacheInMemory(tabs)) {
    cacheChanged = true;
  }
  if (cacheChanged) {
    await saveCache();
  }
  return byTab;
}

function pruneEmbeddingCacheInMemory(tabs: TabMetadata[]): boolean {
  const live = new Set(tabs.map(cacheKey));
  let changed = false;
  for (const key of Array.from(memoryCache.keys())) {
    if (!live.has(key)) {
      memoryCache.delete(key);
      changed = true;
    }
  }
  return changed;
}

export async function pruneEmbeddingCache(tabs: TabMetadata[]): Promise<void> {
  await loadCache();
  if (pruneEmbeddingCacheInMemory(tabs)) {
    await saveCache();
  }
}
