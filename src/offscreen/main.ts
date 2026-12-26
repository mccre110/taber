import { pipeline, env } from '@huggingface/transformers';
import { MINILM_MODEL_ID } from '../shared/minilm';
import { float32ArrayToBase64 } from '../shared/vectorBase64';

const TARGET_OFFSCREEN = 'taber-offscreen';
const OFFSCREEN_IDLE_MS = 30_000;

type EmbedMessage = {
  target: typeof TARGET_OFFSCREEN;
  type: 'embed';
  texts: string[];
};

let extractorPromise: Promise<
  (texts: string[]) => Promise<Float32Array[]>
> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;

function extensionUrl(path: string): string {
  return chrome.runtime.getURL(path);
}

function scheduleIdleClose(): void {
  if (idleTimer) {
    clearTimeout(idleTimer);
  }
  idleTimer = setTimeout(() => {
    idleTimer = null;
    window.close();
  }, OFFSCREEN_IDLE_MS);
}

async function loadExtractor(): Promise<
  (texts: string[]) => Promise<Float32Array[]>
> {
  if (!extractorPromise) {
    extractorPromise = (async () => {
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
        wasm.wasmPaths = {
          wasm: extensionUrl('ort/ort-wasm-simd-threaded.wasm'),
        };
      }
      const extractor = await pipeline('feature-extraction', MINILM_MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
      });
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

chrome.runtime.onMessage.addListener(
  (message: EmbedMessage, _sender, sendResponse) => {
    if (message?.target !== TARGET_OFFSCREEN || message.type !== 'embed') {
      return false;
    }
    void (async () => {
      try {
        scheduleIdleClose();
        const startedAt = extractorPromise ? null : performance.now();
        const embed = await loadExtractor();
        const loadMs =
          startedAt === null ? undefined : performance.now() - startedAt;
        const vectors = await embed(message.texts);
        sendResponse({
          vectors: vectors.map((vector) => float32ArrayToBase64(vector)),
          loadMs,
        });
        scheduleIdleClose();
      } catch (error) {
        sendResponse({
          error: error instanceof Error ? error.message : String(error),
        });
        scheduleIdleClose();
      }
    })();
    return true;
  }
);
