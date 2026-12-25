import { base64ToFloat32Array } from '../shared/vectorBase64';

const TARGET_OFFSCREEN = 'taber-offscreen';
const OFFSCREEN_URL = 'pages/offscreen.html';
const EMBED_TIMEOUT_MS = 30_000;

let creatingOffscreen: Promise<void> | null = null;
let firefoxFrame: HTMLIFrameElement | null = null;
let firefoxFrameReady: Promise<void> | null = null;

function canUseOffscreenDocument(): boolean {
  return typeof chrome.offscreen?.createDocument === 'function';
}

function isUndeliverableMessage(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('receiving end does not exist') ||
    lower.includes('message port closed') ||
    lower.includes('could not establish connection')
  );
}

function embedMessage(texts: string[]): Promise<{
  vectors?: string[];
  error?: string;
}> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('Embedding request timed out'));
    }, EMBED_TIMEOUT_MS);
    chrome.runtime.sendMessage(
      { target: TARGET_OFFSCREEN, type: 'embed', texts },
      (response) => {
        clearTimeout(timer);
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message));
          return;
        }
        resolve((response ?? {}) as { vectors?: string[]; error?: string });
      }
    );
  });
}

function ensureFirefoxFrame(): Promise<void> {
  if (typeof document === 'undefined') {
    return Promise.resolve();
  }
  if (firefoxFrame && firefoxFrameReady) {
    return firefoxFrameReady;
  }
  firefoxFrameReady = new Promise((resolve, reject) => {
    const frame = document.createElement('iframe');
    frame.hidden = true;
    frame.addEventListener('load', () => resolve(), { once: true });
    frame.addEventListener(
      'error',
      () => reject(new Error('Embedding iframe failed to load')),
      { once: true }
    );
    frame.src = chrome.runtime.getURL(OFFSCREEN_URL);
    document.documentElement.appendChild(frame);
    firefoxFrame = frame;
  });
  return firefoxFrameReady;
}

async function ensureOffscreenPage(): Promise<void> {
  if (canUseOffscreenDocument()) {
    const hasDoc = await chrome.offscreen.hasDocument?.();
    if (hasDoc) {
      return;
    }
    if (!creatingOffscreen) {
      creatingOffscreen = chrome.offscreen
        .createDocument({
          url: chrome.runtime.getURL(OFFSCREEN_URL),
          reasons: [chrome.offscreen.Reason.WORKERS],
          justification:
            'Run the local MiniLM title embedding model without blocking the service worker.',
        })
        .then(() => undefined)
        .finally(() => {
          creatingOffscreen = null;
        });
    }
    await creatingOffscreen;
    return;
  }
  await ensureFirefoxFrame();
}

export async function embedTextsOffscreen(
  texts: string[]
): Promise<Float32Array[]> {
  if (texts.length === 0) {
    return [];
  }

  const runOnce = async (): Promise<Float32Array[]> => {
    await ensureOffscreenPage();
    const response = await embedMessage(texts);
    if (response.error) {
      throw new Error(response.error);
    }
    if (!response.vectors || response.vectors.length !== texts.length) {
      throw new Error('Embedding page returned an invalid response');
    }
    return response.vectors.map((entry) => base64ToFloat32Array(entry));
  };

  try {
    return await runOnce();
  } catch (firstError) {
    const message =
      firstError instanceof Error ? firstError.message : String(firstError);
    if (!isUndeliverableMessage(message)) {
      throw firstError;
    }
    try {
      if (canUseOffscreenDocument()) {
        const hasDoc = await chrome.offscreen.hasDocument?.();
        if (hasDoc) {
          await chrome.offscreen.closeDocument();
        }
      }
      return await runOnce();
    } catch {
      throw firstError;
    }
  }
}
