// Copyright 2024
// Observer module for tracking tab events

import {
  TabEvent,
  TabEventType,
  TabActivationHistory,
  ObserverConfig,
  EventListener,
} from './types';

export class TabObserver {
  private eventLog: TabEvent[] = [];
  private activationHistory: TabActivationHistory = {
    activations: new Map(),
    switchCounts: new Map(),
  };
  private listeners: Set<EventListener> = new Set();
  private config: Required<ObserverConfig>;
  private cleanupInterval: NodeJS.Timeout | null = null;
  private lastActivatedTabId: number | null = null;

  constructor(config: ObserverConfig = {}) {
    this.config = {
      eventLogMaxAge: config.eventLogMaxAge ?? 60 * 60 * 1000, // 1 hour
      eventLogMaxSize: config.eventLogMaxSize ?? 1000,
    };
  }

  /**
   * Initialize the observer and start listening to tab events
   */
  public start(): void {
    chrome.tabs.onCreated.addListener(this.handleTabCreated);
    chrome.tabs.onActivated.addListener(this.handleTabActivated);
    chrome.tabs.onRemoved.addListener(this.handleTabRemoved);
    chrome.tabs.onUpdated.addListener(this.handleTabUpdated);

    // Start cleanup interval to prune old events
    this.cleanupInterval = setInterval(
      () => {
        this.pruneOldEvents();
      },
      5 * 60 * 1000
    ); // every 5 minutes
  }

  /**
   * Stop the observer and clean up listeners
   */
  public stop(): void {
    chrome.tabs.onCreated.removeListener(this.handleTabCreated);
    chrome.tabs.onActivated.removeListener(this.handleTabActivated);
    chrome.tabs.onRemoved.removeListener(this.handleTabRemoved);
    chrome.tabs.onUpdated.removeListener(this.handleTabUpdated);

    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }

  /**
   * Add a listener to be notified of tab events
   */
  public addEventListener(listener: EventListener): void {
    this.listeners.add(listener);
  }

  /**
   * Remove a listener
   */
  public removeEventListener(listener: EventListener): void {
    this.listeners.delete(listener);
  }

  /**
   * Get the full event log
   */
  public getEventLog(): TabEvent[] {
    return [...this.eventLog];
  }

  /**
   * Get activation history
   */
  public getActivationHistory(): TabActivationHistory {
    return {
      activations: new Map(this.activationHistory.activations),
      switchCounts: new Map(this.activationHistory.switchCounts),
    };
  }

  /**
   * Get events for a specific tab
   */
  public getEventsForTab(tabId: number): TabEvent[] {
    return this.eventLog.filter((event) => event.tabId === tabId);
  }

  /**
   * Clear all event history (useful for testing)
   */
  public clear(): void {
    this.eventLog = [];
    this.activationHistory.activations.clear();
    this.activationHistory.switchCounts.clear();
    this.lastActivatedTabId = null;
  }

  private handleTabCreated = (tab: chrome.tabs.Tab): void => {
    const event: TabEvent = {
      type: TabEventType.CREATED,
      tabId: tab.id!,
      timestamp: Date.now(),
      metadata: {
        url: tab.url,
        title: tab.title,
        windowId: tab.windowId,
      },
    };
    this.addEvent(event);
  };

  private handleTabActivated = (
    activeInfo: chrome.tabs.TabActiveInfo
  ): void => {
    const event: TabEvent = {
      type: TabEventType.ACTIVATED,
      tabId: activeInfo.tabId,
      timestamp: Date.now(),
      metadata: {
        windowId: activeInfo.windowId,
        previousTabId: this.lastActivatedTabId ?? undefined,
      },
    };

    // Track activation history
    const activations =
      this.activationHistory.activations.get(activeInfo.tabId) || [];
    activations.push(event.timestamp);
    this.activationHistory.activations.set(activeInfo.tabId, activations);

    // Track switch patterns (A -> B, then B -> A)
    if (this.lastActivatedTabId !== null) {
      const pair = this.createTabPairKey(
        this.lastActivatedTabId,
        activeInfo.tabId
      );
      const currentCount = this.activationHistory.switchCounts.get(pair) || 0;
      this.activationHistory.switchCounts.set(pair, currentCount + 1);
    }

    this.lastActivatedTabId = activeInfo.tabId;
    this.addEvent(event);
  };

  private handleTabRemoved = (
    tabId: number,
    removeInfo: chrome.tabs.TabRemoveInfo
  ): void => {
    const event: TabEvent = {
      type: TabEventType.REMOVED,
      tabId: tabId,
      timestamp: Date.now(),
      metadata: {
        windowId: removeInfo.windowId,
      },
    };

    // Clean up activation history for removed tab
    this.activationHistory.activations.delete(tabId);

    // Clean up switch counts involving this tab
    const keysToDelete: string[] = [];
    this.activationHistory.switchCounts.forEach((_, key) => {
      if (
        key.includes(`-${tabId}-`) ||
        key.startsWith(`${tabId}-`) ||
        key.endsWith(`-${tabId}`)
      ) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach((key) =>
      this.activationHistory.switchCounts.delete(key)
    );

    this.addEvent(event);
  };

  private handleTabUpdated = (
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab
  ): void => {
    // Only log meaningful updates (url or title changes)
    if (!changeInfo.url && !changeInfo.title) {
      return;
    }

    const event: TabEvent = {
      type: TabEventType.UPDATED,
      tabId: tabId,
      timestamp: Date.now(),
      metadata: {
        url: tab.url,
        title: tab.title,
        windowId: tab.windowId,
        changeInfo: changeInfo,
      },
    };
    this.addEvent(event);
  };

  private addEvent(event: TabEvent): void {
    this.eventLog.push(event);

    // Enforce max size
    if (this.eventLog.length > this.config.eventLogMaxSize) {
      this.eventLog.shift();
    }

    // Notify listeners
    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        console.error('Error in event listener:', error);
      }
    });
  }

  private pruneOldEvents(): void {
    const cutoffTime = Date.now() - this.config.eventLogMaxAge;
    this.eventLog = this.eventLog.filter(
      (event) => event.timestamp > cutoffTime
    );

    // Prune old activation timestamps
    this.activationHistory.activations.forEach((timestamps, tabId) => {
      const recentTimestamps = timestamps.filter((ts) => ts > cutoffTime);
      if (recentTimestamps.length === 0) {
        this.activationHistory.activations.delete(tabId);
      } else {
        this.activationHistory.activations.set(tabId, recentTimestamps);
      }
    });
  }

  private createTabPairKey(tabId1: number, tabId2: number): string {
    // Create a consistent key for tab pairs (order doesn't matter)
    const [a, b] = tabId1 < tabId2 ? [tabId1, tabId2] : [tabId2, tabId1];
    return `${a}-${b}`;
  }
}

// Singleton instance
let observerInstance: TabObserver | null = null;

export function getObserver(config?: ObserverConfig): TabObserver {
  if (!observerInstance) {
    observerInstance = new TabObserver(config);
  }
  return observerInstance;
}

export function resetObserver(): void {
  if (observerInstance) {
    observerInstance.stop();
    observerInstance = null;
  }
}
