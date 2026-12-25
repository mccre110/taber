// MiniLM title embeddings for grouping. English model, runs in the extension.

import { pipeline, env } from '@huggingface/transformers';
import { parseUrl, stripSiteSuffix } from './utils/keywords';
import type { TabMetadata } from './types';

export const MINILM_MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
/** Mean cosine of MiniLM+host vectors from titles in different bench sessions. */
export const MINILM_HOST_MU = 0.07832073204716562;
export const EMBEDDING_CACHE_KEY = 'taberTitleEmbeddings';

/** Cautious MiniLM+host weights: title embeddings are the main signal. */
export const MINILM_SIMILARITY_CONFIG = {
  temporalWeight: 0,
  domainWeight: 0.2,
  titleWeight: 0.7,
  switchWeight: 0.1,
};

export type TitleEmbeddings = Map<number, Float32Array>;

type EmbedFn = (texts: string[]) => Promise<Float32Array[]>;

let embedOverride: EmbedFn | null = null;
let extractorPromise: Promise<EmbedFn> | null = null;
const memoryCache = new Map<string, Float32Array>();
let cacheLoaded = false;

export function setEmbedderForTests(embedder: EmbedFn | null): void {
  embedOverride = embedder;
  extractorPromise = null;
}

export function embeddingText(title: string, url: string): string {
  const stripped = stripSiteSuffix(title) || title;
  const host = parseUrl(url).hostKey;
  return host ? `${stripped} (${host})` : stripped;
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
      | Record<string, number[]>
      | undefined;
    if (!stored) {
      return;
    }
    for (const [key, values] of Object.entries(stored)) {
      if (Array.isArray(values) && values.length > 0) {
        memoryCache.set(key, Float32Array.from(values));
      }
    }
  } catch (error) {
    console.error('Failed to load title embedding cache:', error);
  }
}

async function saveCache(): Promise<void> {
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    const stored: Record<string, number[]> = {};
    for (const [key, vector] of memoryCache.entries()) {
      stored[key] = Array.from(vector);
    }
    await area.set({ [EMBEDDING_CACHE_KEY]: stored });
  } catch (error) {
    console.error('Failed to save title embedding cache:', error);
  }
}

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
    console.error('Failed to clear title embedding cache:', error);
  }
}

function extensionUrl(path: string): string {
  if (typeof chrome !== 'undefined' && chrome.runtime?.getURL) {
    return chrome.runtime.getURL(path);
  }
  return path;
}

async function loadExtractor(): Promise<EmbedFn> {
  if (embedOverride) {
    return embedOverride;
  }
  if (!extractorPromise) {
    extractorPromise = (async () => {
      console.log('Loading MiniLM title embedding model');
      env.allowRemoteModels = false;
      env.allowLocalModels = true;
      env.localModelPath = extensionUrl('models/');
      env.useBrowserCache = false;
      if ('useWasmCache' in env) {
        (env as { useWasmCache?: boolean }).useWasmCache = false;
      }
      const wasm = env.backends?.onnx?.wasm;
      if (wasm) {
        wasm.numThreads = 1;
        wasm.proxy = false;
        // Set only the wasm URL. Passing the .mjs factory makes ONNX Runtime
        // dynamic-import it, and Chrome forbids import() in a service worker.
        // With the wasm path alone, the bundled factory is used instead.
        wasm.wasmPaths = {
          wasm: extensionUrl('ort/ort-wasm-simd-threaded.asyncify.wasm'),
        };
      }
      const extractor = await pipeline('feature-extraction', MINILM_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
      });
      console.log('MiniLM title embedding model ready');
      return async (texts: string[]) => {
        const output = await extractor(texts, {
          pooling: 'mean',
          normalize: true,
        });
        const dim = output.dims.at(-1) ?? 0;
        const data = output.data as Float32Array;
        const vectors: Float32Array[] = [];
        for (let i = 0; i < texts.length; i++) {
          vectors.push(data.slice(i * dim, (i + 1) * dim));
        }
        return vectors;
      };
    })().catch((error) => {
      extractorPromise = null;
      throw error;
    });
  }
  return extractorPromise;
}

/**
 * Returns one MiniLM vector per tab, keyed by tab id.
 * Vectors are cached by the embedding text (stripped title plus hostname).
 * A vector shifts slightly with the other titles in its batch, so private tabs
 * get their own batch and cache entries and cannot affect normal windows.
 */
export async function embedTabs(tabs: TabMetadata[]): Promise<TitleEmbeddings> {
  const byTab: TitleEmbeddings = new Map();
  if (tabs.length === 0) {
    await pruneEmbeddingCache([]);
    return byTab;
  }

  await loadCache();

  for (const incognito of [false, true]) {
    const missing = new Map<string, string>();
    for (const tab of tabs) {
      const key = cacheKey(tab);
      if (Boolean(tab.incognito) === incognito && !memoryCache.has(key)) {
        missing.set(key, embeddingText(tab.title, tab.url));
      }
    }
    if (missing.size > 0) {
      const embed = await loadExtractor();
      const vectors = await embed([...missing.values()]);
      [...missing.keys()].forEach((key, index) => {
        memoryCache.set(key, vectors[index]);
      });
    }
  }

  for (const tab of tabs) {
    const vector = memoryCache.get(cacheKey(tab));
    if (vector) {
      byTab.set(tab.id, vector);
    }
  }

  await pruneEmbeddingCache(tabs);
  await saveCache();
  return byTab;
}

export async function pruneEmbeddingCache(tabs: TabMetadata[]): Promise<void> {
  await loadCache();
  const live = new Set(tabs.map(cacheKey));
  let changed = false;
  for (const key of Array.from(memoryCache.keys())) {
    if (!live.has(key)) {
      memoryCache.delete(key);
      changed = true;
    }
  }
  if (changed) {
    await saveCache();
  }
}
