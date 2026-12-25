import { embedTextsOffscreen } from '../embeddingHost';
import { float32ArrayToBase64 } from '../../shared/vectorBase64';

const mockVector = float32ArrayToBase64(new Float32Array([0.1, 0.2, 0.3, 0.4]));

describe('embedTextsOffscreen', () => {
  const originalSendMessage = chrome.runtime.sendMessage;
  const originalOffscreen = chrome.offscreen;

  beforeEach(() => {
    chrome.runtime.sendMessage = jest.fn(
      (
        _message: unknown,
        callback: (response: { vectors?: string[] }) => void
      ) => {
        callback({ vectors: [] });
        return undefined;
      }
    ) as unknown as typeof chrome.runtime.sendMessage;
    chrome.offscreen = {
      ...originalOffscreen,
      hasDocument: jest.fn().mockResolvedValue(false),
      createDocument: jest.fn().mockResolvedValue(undefined),
      closeDocument: jest.fn().mockResolvedValue(undefined),
      Reason: originalOffscreen?.Reason ?? { WORKERS: 'WORKERS' },
    } as typeof chrome.offscreen;
  });

  afterEach(() => {
    chrome.runtime.sendMessage = originalSendMessage;
    chrome.offscreen = originalOffscreen;
  });

  it('does not reset readiness after createDocument resolves', async () => {
    (chrome.offscreen.createDocument as jest.Mock).mockImplementation(
      async () => {
        const send = chrome.runtime.sendMessage as jest.Mock;
        send.mockImplementationOnce(
          (
            _message: unknown,
            callback: (response: { vectors?: string[] }) => void
          ) => {
            callback({ vectors: [mockVector] });
          }
        );
      }
    );

    const vectors = await embedTextsOffscreen(['hello']);
    expect(vectors).toHaveLength(1);
    expect(chrome.offscreen.createDocument).toHaveBeenCalledTimes(1);
  });

  it('embeds when the offscreen page already exists', async () => {
    (chrome.offscreen.hasDocument as jest.Mock).mockResolvedValue(true);
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(
      (
        _message: unknown,
        callback: (response: { vectors?: string[] }) => void
      ) => {
        callback({ vectors: [mockVector] });
      }
    );

    await embedTextsOffscreen(['tab']);
    expect(chrome.offscreen.createDocument).not.toHaveBeenCalled();
  });

  it('retries once when the message could not be delivered', async () => {
    let attempts = 0;
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(
      (
        _message: unknown,
        callback: (response: { vectors?: string[] }) => void
      ) => {
        attempts += 1;
        if (attempts === 1) {
          chrome.runtime.lastError = {
            message:
              'Could not establish connection. Receiving end does not exist.',
          };
          callback({} as { vectors?: string[] });
          return;
        }
        chrome.runtime.lastError = undefined;
        callback({ vectors: [mockVector] });
      }
    );

    (chrome.offscreen.hasDocument as jest.Mock).mockResolvedValue(true);

    const vectors = await embedTextsOffscreen(['hello']);
    expect(vectors).toHaveLength(1);
    expect(attempts).toBe(2);
    expect(chrome.offscreen.closeDocument).toHaveBeenCalledTimes(1);
  });

  it('does not close and retry after a timeout', async () => {
    jest.useFakeTimers();
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(
      () => undefined
    );

    const pending = embedTextsOffscreen(['slow']);
    const finished = expect(pending).rejects.toThrow(/timed out/i);
    await jest.advanceTimersByTimeAsync(31_000);
    await finished;
    expect(chrome.offscreen.closeDocument).not.toHaveBeenCalled();
    jest.useRealTimers();
  });
});
