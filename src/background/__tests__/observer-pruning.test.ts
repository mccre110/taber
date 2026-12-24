// Copyright 2024
// Additional tests for observer pruning functionality

import { TabObserver, resetObserver } from '../observer';

describe('TabObserver - Pruning and Cleanup', () => {
  let observer: TabObserver;
  let mockTabCreatedListener: (tab: chrome.tabs.Tab) => void;
  let mockTabActivatedListener: (activeInfo: chrome.tabs.TabActiveInfo) => void;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();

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
      () => {}
    );
    (chrome.tabs.onUpdated.addListener as jest.Mock).mockImplementation(
      () => {}
    );

    observer = new TabObserver({ eventLogMaxAge: 1000, switchDwellMs: 0 }); // 1 second for testing
    observer.start();
  });

  afterEach(() => {
    observer.stop();
    resetObserver();
    jest.useRealTimers();
  });

  it('should prune old events after max age', () => {
    // Create an event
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

    expect(observer.getEventLog()).toHaveLength(1);

    // Fast forward past max age (1 second) + cleanup interval (5 minutes)
    jest.advanceTimersByTime(5 * 60 * 1000 + 1100);

    // Event should be pruned
    expect(observer.getEventLog()).toHaveLength(0);
  });

  it('should prune old activation timestamps', () => {
    mockTabActivatedListener({ tabId: 1, windowId: 1 });

    let history = observer.getActivationHistory();
    expect(history.activations.get(1)).toHaveLength(1);

    // Fast forward past max age
    jest.advanceTimersByTime(5 * 60 * 1000 + 1100);

    history = observer.getActivationHistory();
    expect(history.activations.get(1)).toBeUndefined();
  });

  it('should keep recent events during pruning', () => {
    // Create first event
    const realDateNow = Date.now;
    let currentTime = Date.now();
    Date.now = jest.fn(() => currentTime);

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

    // Fast forward 500ms (half of max age)
    currentTime += 500;

    // Create second event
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

    // Fast forward another 600ms (total 1100ms, first event should be pruned)
    currentTime += 600;

    // Trigger cleanup
    jest.advanceTimersByTime(5 * 60 * 1000);

    const events = observer.getEventLog();
    expect(events).toHaveLength(1);
    expect(events[0].tabId).toBe(2);

    Date.now = realDateNow;
  });
});
