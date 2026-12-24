// Copyright 2024
// Unit tests for TabObserver

import { TabObserver, resetObserver } from '../observer';
import { TabEventType, TabEvent } from '../types';

describe('TabObserver', () => {
  let observer: TabObserver;
  let mockTabCreatedListener: (tab: chrome.tabs.Tab) => void;
  let mockTabActivatedListener: (activeInfo: chrome.tabs.TabActiveInfo) => void;
  let mockTabRemovedListener: (
    tabId: number,
    removeInfo: chrome.tabs.TabRemoveInfo
  ) => void;
  let mockTabUpdatedListener: (
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab
  ) => void;

  beforeEach(() => {
    // Clear all mocks
    jest.clearAllMocks();

    // Capture listener callbacks
    (chrome.tabs.onCreated.addListener as jest.Mock).mockImplementation(
      (cb) => {
        mockTabCreatedListener = cb;
      }
    );
    (chrome.tabs.onActivated.addListener as jest.Mock).mockImplementation(
      (cb) => {
        mockTabActivatedListener = cb;
      }
    );
    (chrome.tabs.onRemoved.addListener as jest.Mock).mockImplementation(
      (cb) => {
        mockTabRemovedListener = cb;
      }
    );
    (chrome.tabs.onUpdated.addListener as jest.Mock).mockImplementation(
      (cb) => {
        mockTabUpdatedListener = cb;
      }
    );

    observer = new TabObserver({ switchDwellMs: 0 });
    observer.start();
  });

  afterEach(() => {
    observer.stop();
    resetObserver();
  });

  describe('Initialization', () => {
    it('should register all tab event listeners on start', () => {
      expect(chrome.tabs.onCreated.addListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onActivated.addListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onRemoved.addListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onUpdated.addListener).toHaveBeenCalledTimes(1);
    });

    it('should remove all tab event listeners on stop', () => {
      observer.stop();
      expect(chrome.tabs.onCreated.removeListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onActivated.removeListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onRemoved.removeListener).toHaveBeenCalledTimes(1);
      expect(chrome.tabs.onUpdated.removeListener).toHaveBeenCalledTimes(1);
    });
  });

  describe('Tab Created Events', () => {
    it('should capture tab creation events with correct timestamps', () => {
      const mockTab: chrome.tabs.Tab = {
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        url: 'https://github.com',
        title: 'GitHub',
        groupId: -1,
      };

      const beforeTime = Date.now();
      mockTabCreatedListener(mockTab);
      const afterTime = Date.now();

      const events = observer.getEventLog();
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(TabEventType.CREATED);
      expect(events[0].tabId).toBe(1);
      expect(events[0].timestamp).toBeGreaterThanOrEqual(beforeTime);
      expect(events[0].timestamp).toBeLessThanOrEqual(afterTime);
      expect(events[0].metadata?.url).toBe('https://github.com');
      expect(events[0].metadata?.title).toBe('GitHub');
    });

    it('should capture multiple tab creation events', () => {
      const tabs = [
        { id: 1, url: 'https://github.com', title: 'GitHub' },
        { id: 2, url: 'https://google.com', title: 'Google' },
        { id: 3, url: 'https://stackoverflow.com', title: 'Stack Overflow' },
      ];

      tabs.forEach((tab) => {
        mockTabCreatedListener({
          ...tab,
          index: 0,
          windowId: 1,
          highlighted: false,
          active: false,
          pinned: false,
          incognito: false,
          groupId: -1,
        });
      });

      const events = observer.getEventLog();
      expect(events).toHaveLength(3);
      expect(events.map((e) => e.tabId)).toEqual([1, 2, 3]);
    });
  });

  describe('Tab Activation Events', () => {
    it('should capture tab activation events', () => {
      mockTabActivatedListener({ tabId: 1, windowId: 1 });

      const events = observer.getEventLog();
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(TabEventType.ACTIVATED);
      expect(events[0].tabId).toBe(1);
    });

    it('should track activation history for tabs', () => {
      mockTabActivatedListener({ tabId: 1, windowId: 1 });
      mockTabActivatedListener({ tabId: 2, windowId: 1 });
      mockTabActivatedListener({ tabId: 1, windowId: 1 });

      const history = observer.getActivationHistory();
      expect(history.activations.get(1)).toHaveLength(2);
      expect(history.activations.get(2)).toHaveLength(1);
    });

    it('should track switch patterns (A -> B -> A)', () => {
      mockTabActivatedListener({ tabId: 1, windowId: 1 });
      mockTabActivatedListener({ tabId: 2, windowId: 1 });
      mockTabActivatedListener({ tabId: 1, windowId: 1 });
      mockTabActivatedListener({ tabId: 2, windowId: 1 });

      const history = observer.getActivationHistory();
      // Should track switches between tab 1 and 2
      const switchKey = history.switchCounts.get('1-2');
      expect(switchKey).toBeGreaterThan(2.9); // 1->2, 2->1, 1->2, allowing decay
    });

    it('should detect multiple switches between the same tabs', () => {
      // Simulate user switching between two tabs multiple times
      for (let i = 0; i < 5; i++) {
        mockTabActivatedListener({ tabId: 1, windowId: 1 });
        mockTabActivatedListener({ tabId: 2, windowId: 1 });
      }

      const history = observer.getActivationHistory();
      const switchCount = history.switchCounts.get('1-2');
      expect(switchCount).toBeGreaterThan(8.9); // 9 switches total, allowing decay
    });
  });

  describe('Tab Removed Events', () => {
    it('should capture tab removal events', () => {
      mockTabRemovedListener(1, { windowId: 1, isWindowClosing: false });

      const events = observer.getEventLog();
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(TabEventType.REMOVED);
      expect(events[0].tabId).toBe(1);
    });

    it('should clean up activation history when tab is removed', () => {
      mockTabActivatedListener({ tabId: 1, windowId: 1 });
      mockTabActivatedListener({ tabId: 2, windowId: 1 });

      let history = observer.getActivationHistory();
      expect(history.activations.get(1)).toHaveLength(1);

      mockTabRemovedListener(1, { windowId: 1, isWindowClosing: false });

      history = observer.getActivationHistory();
      expect(history.activations.get(1)).toBeUndefined();
      expect(history.activations.get(2)).toHaveLength(1);
    });
  });

  describe('Tab Updated Events', () => {
    it('should capture tab update events for URL changes', () => {
      const changeInfo: chrome.tabs.TabChangeInfo = {
        url: 'https://github.com/new-repo',
      };
      const tab: chrome.tabs.Tab = {
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        url: 'https://github.com/new-repo',
        title: 'GitHub',
        groupId: -1,
      };

      mockTabUpdatedListener(1, changeInfo, tab);

      const events = observer.getEventLog();
      expect(events).toHaveLength(1);
      expect(events[0].type).toBe(TabEventType.UPDATED);
      expect(events[0].metadata?.changeInfo?.url).toBe(
        'https://github.com/new-repo'
      );
    });

    it('should capture tab update events for title changes', () => {
      const changeInfo: chrome.tabs.TabChangeInfo = {
        title: 'New Title',
      };
      const tab: chrome.tabs.Tab = {
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        url: 'https://github.com',
        title: 'New Title',
        groupId: -1,
      };

      mockTabUpdatedListener(1, changeInfo, tab);

      const events = observer.getEventLog();
      expect(events).toHaveLength(1);
      expect(events[0].metadata?.changeInfo?.title).toBe('New Title');
    });

    it('should ignore tab updates without meaningful changes', () => {
      const changeInfo: chrome.tabs.TabChangeInfo = {
        status: 'complete',
      };
      const tab: chrome.tabs.Tab = {
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        url: 'https://github.com',
        title: 'GitHub',
        groupId: -1,
      };

      mockTabUpdatedListener(1, changeInfo, tab);

      const events = observer.getEventLog();
      expect(events).toHaveLength(0); // Should not log status changes
    });
  });

  describe('Event Listeners', () => {
    it('should notify listeners when events occur', () => {
      const listener = jest.fn();
      observer.addEventListener(listener);

      mockTabCreatedListener({
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        url: 'https://github.com',
        title: 'GitHub',
        groupId: -1,
      });

      expect(listener).toHaveBeenCalledTimes(1);
      expect(listener.mock.calls[0][0].type).toBe(TabEventType.CREATED);
    });

    it('should support multiple listeners', () => {
      const listener1 = jest.fn();
      const listener2 = jest.fn();
      observer.addEventListener(listener1);
      observer.addEventListener(listener2);

      mockTabActivatedListener({ tabId: 1, windowId: 1 });

      expect(listener1).toHaveBeenCalledTimes(1);
      expect(listener2).toHaveBeenCalledTimes(1);
    });

    it('should remove listeners', () => {
      const listener = jest.fn();
      observer.addEventListener(listener);
      observer.removeEventListener(listener);

      mockTabCreatedListener({
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        groupId: -1,
      });

      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('Memory Management', () => {
    it('should enforce max event log size', () => {
      const smallObserver = new TabObserver({
        eventLogMaxSize: 5,
        switchDwellMs: 0,
      });
      smallObserver.start();

      // Create 10 tabs
      for (let i = 1; i <= 10; i++) {
        mockTabCreatedListener({
          id: i,
          index: i - 1,
          windowId: 1,
          highlighted: false,
          active: false,
          pinned: false,
          incognito: false,
          groupId: -1,
        });
      }

      const events = smallObserver.getEventLog();
      expect(events).toHaveLength(5);
      expect(events[0].tabId).toBe(6); // First 5 should be dropped
      expect(events[4].tabId).toBe(10);

      smallObserver.stop();
    });

    it('should clear all history with clear method', () => {
      mockTabCreatedListener({
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        groupId: -1,
      });
      mockTabActivatedListener({ tabId: 1, windowId: 1 });

      expect(observer.getEventLog()).toHaveLength(2);
      expect(observer.getActivationHistory().activations.size).toBe(1);

      observer.clear();

      expect(observer.getEventLog()).toHaveLength(0);
      expect(observer.getActivationHistory().activations.size).toBe(0);
      expect(observer.getActivationHistory().switchCounts.size).toBe(0);
    });
  });

  describe('Event Querying', () => {
    it('should retrieve events for specific tab', () => {
      mockTabCreatedListener({
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        groupId: -1,
      });
      mockTabCreatedListener({
        id: 2,
        index: 1,
        windowId: 1,
        highlighted: false,
        active: false,
        pinned: false,
        incognito: false,
        groupId: -1,
      });
      mockTabActivatedListener({ tabId: 1, windowId: 1 });

      const tab1Events = observer.getEventsForTab(1);
      expect(tab1Events).toHaveLength(2); // created + activated
      expect(tab1Events.every((e) => e.tabId === 1)).toBe(true);
    });
  });

  describe('Timestamp Accuracy', () => {
    it('should have timestamps within 100ms of actual time', () => {
      const beforeTime = Date.now();

      mockTabCreatedListener({
        id: 1,
        index: 0,
        windowId: 1,
        highlighted: false,
        active: true,
        pinned: false,
        incognito: false,
        groupId: -1,
      });

      const afterTime = Date.now();
      const events = observer.getEventLog();

      expect(events[0].timestamp - beforeTime).toBeLessThanOrEqual(100);
      expect(afterTime - events[0].timestamp).toBeLessThanOrEqual(100);
    });
  });
});
