// Copyright 2024
// Unit tests for background service worker index

import { getObserver, resetObserver } from '../observer';

// Mock the observer module
jest.mock('../observer', () => {
  const mockObserver = {
    start: jest.fn(),
    stop: jest.fn(),
    addEventListener: jest.fn(),
    getEventLog: jest.fn(() => []),
    getActivationHistory: jest.fn(() => ({
      activations: new Map(),
      switchCounts: new Map(),
    })),
    clear: jest.fn(),
  };

  return {
    getObserver: jest.fn(() => mockObserver),
    resetObserver: jest.fn(),
  };
});

// Mock the groupManager module
jest.mock('../groupManager', () => ({
  applyGroups: jest.fn().mockResolvedValue(undefined),
  ungroupAll: jest.fn().mockResolvedValue(undefined),
  getGroupMapping: jest.fn(() => []),
  clearGroupMapping: jest.fn(),
}));

describe('Background Service Worker', () => {
  let mockObserver: any;
  let messageListener: (
    message: any,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response: any) => void
  ) => boolean | void;

  beforeEach(() => {
    jest.clearAllMocks();
    mockObserver = (getObserver as jest.Mock)();

    // Mock chrome.tabs.query to return empty array
    (chrome.tabs.query as jest.Mock).mockResolvedValue([]);

    // Capture the message listener
    (chrome.runtime.onMessage.addListener as jest.Mock).mockImplementation(
      (listener) => {
        messageListener = listener;
      }
    );

    // Re-import to trigger initialization
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('../index');
    });
  });

  afterEach(() => {
    resetObserver();
  });

  describe('Initialization', () => {
    it('should start the observer on initialization', () => {
      expect(getObserver).toHaveBeenCalled();
      expect(mockObserver.start).toHaveBeenCalled();
    });

    it('should register message listener', () => {
      expect(chrome.runtime.onMessage.addListener).toHaveBeenCalled();
    });

    it('should register onInstalled listener', () => {
      expect(chrome.runtime.onInstalled.addListener).toHaveBeenCalled();
    });
  });

  describe('Message Handling', () => {
    it('should handle getEventLog message', () => {
      const mockEvents = [{ type: 'created', tabId: 1, timestamp: Date.now() }];
      mockObserver.getEventLog.mockReturnValue(mockEvents);

      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'getEventLog' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(mockObserver.getEventLog).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({ events: mockEvents });
      expect(result).toBe(true);
    });

    it('should handle getActivationHistory message', () => {
      const mockHistory = {
        activations: new Map([[1, [123, 456]]]),
        switchCounts: new Map([['1-2', 5]]),
      };
      mockObserver.getActivationHistory.mockReturnValue(mockHistory);

      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'getActivationHistory' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(mockObserver.getActivationHistory).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({
        history: {
          activations: { '1': [123, 456] },
          switchCounts: { '1-2': 5 },
        },
      });
      expect(result).toBe(true);
    });

    it('should handle clear message', () => {
      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'clear' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(mockObserver.clear).toHaveBeenCalled();
      expect(sendResponse).toHaveBeenCalledWith({ success: true });
      expect(result).toBe(true);
    });

    it('should handle ungroupAll message', async () => {
      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'ungroupAll' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(result).toBe(true);

      // Wait for async operation
      await new Promise((resolve) => setTimeout(resolve, 10));

      expect(sendResponse).toHaveBeenCalledWith({ success: true });
    });

    it('should handle getGroupMapping message', () => {
      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'getGroupMapping' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(sendResponse).toHaveBeenCalledWith({ mapping: [] });
      expect(result).toBe(true);
    });

    it('should return false for unknown messages', () => {
      const sendResponse = jest.fn();
      const result = messageListener(
        { action: 'unknown' },
        {} as chrome.runtime.MessageSender,
        sendResponse
      );

      expect(result).toBe(false);
      expect(sendResponse).not.toHaveBeenCalled();
    });
  });
});
