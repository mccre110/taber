// Copyright 2024
// Observer module for tracking tab events

import { reportError } from './developerLog';
import { currentTabId, followTabIds } from './tabIds';
import {
  TabEvent,
  TabEventType,
  TabActivationHistory,
  ObserverConfig,
  EventListener,
} from './types';

const SWITCH_HALF_LIFE_MS = 30 * 60 * 1000;
const DEFAULT_DWELL_MS = 1500;

interface DecayedSwitch {
  count: number;
  updatedAt: number;
}

export interface ObserverPersistState {
  switchCounts: Record<string, DecayedSwitch>;
  lastActivatedByWindow: Record<string, number>;
}

export class TabObserver {
  private eventLog: TabEvent[] = [];
  private activationHistory: TabActivationHistory = {
    activations: new Map(),
    switchCounts: new Map(),
  };
  private decayedSwitches = new Map<string, DecayedSwitch>();
  private listeners: Set<EventListener> = new Set();
  private config: Required<ObserverConfig> & { switchDwellMs: number };
  private cleanupInterval: ReturnType<typeof setInterval> | null = null;
  private lastActivatedByWindow = new Map<number, number>();
  private pendingDwell = new Map<
    number,
    { tabId: number; timer: ReturnType<typeof setTimeout> }
  >();
  private recentlyClosed = new Set<number>();

  constructor(config: ObserverConfig = {}) {
    this.config = {
      eventLogMaxAge: config.eventLogMaxAge ?? 60 * 60 * 1000, // 1 hour
      eventLogMaxSize: config.eventLogMaxSize ?? 1000,
      switchDwellMs: config.switchDwellMs ?? DEFAULT_DWELL_MS,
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

    for (const pending of this.pendingDwell.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingDwell.clear();
  }

  public addEventListener(listener: EventListener): void {
    this.listeners.add(listener);
  }

  public removeEventListener(listener: EventListener): void {
    this.listeners.delete(listener);
  }

  public getEventLog(): TabEvent[] {
    return [...this.eventLog];
  }

  public getActivationHistory(): TabActivationHistory {
    this.refreshDecayedCounts();
    return {
      activations: new Map(this.activationHistory.activations),
      switchCounts: new Map(this.activationHistory.switchCounts),
    };
  }

  public getEventsForTab(tabId: number): TabEvent[] {
    return this.eventLog.filter((event) => event.tabId === tabId);
  }

  public exportPersistState(): ObserverPersistState {
    this.refreshDecayedCounts();
    return {
      switchCounts: Object.fromEntries(this.decayedSwitches.entries()),
      lastActivatedByWindow: Object.fromEntries(
        Array.from(this.lastActivatedByWindow.entries()).map(
          ([windowId, tabId]) => [String(windowId), tabId]
        )
      ),
    };
  }

  public importPersistState(state: ObserverPersistState | undefined): void {
    if (!state) {
      return;
    }
    this.decayedSwitches = new Map(Object.entries(state.switchCounts || {}));
    this.lastActivatedByWindow = new Map(
      Object.entries(state.lastActivatedByWindow || {}).map(
        ([windowId, tabId]) => [Number(windowId), tabId]
      )
    );
    this.refreshDecayedCounts();
  }

  /** Keeps the history of tabs that the browser gave a new id. */
  public followTabIds(): void {
    followTabIds(this.activationHistory.activations);
    this.decayedSwitches = new Map(
      Array.from(this.decayedSwitches, ([pair, value]) => {
        const [a, b] = pair.split('-').map((id) => currentTabId(Number(id)));
        return [this.createTabPairKey(a, b), value];
      })
    );
    for (const [windowId, tabId] of this.lastActivatedByWindow) {
      this.lastActivatedByWindow.set(windowId, currentTabId(tabId));
    }
    for (const event of this.eventLog) {
      event.tabId = currentTabId(event.tabId);
    }
    this.refreshDecayedCounts();
  }

  /**
   * Clear all event history (useful for testing)
   */
  public clear(): void {
    this.eventLog = [];
    this.activationHistory.activations.clear();
    this.activationHistory.switchCounts.clear();
    this.decayedSwitches.clear();
    this.lastActivatedByWindow.clear();
    for (const pending of this.pendingDwell.values()) {
      clearTimeout(pending.timer);
    }
    this.pendingDwell.clear();
    this.recentlyClosed.clear();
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
    const previousTabId = this.lastActivatedByWindow.get(activeInfo.windowId);
    const event: TabEvent = {
      type: TabEventType.ACTIVATED,
      tabId: activeInfo.tabId,
      timestamp: Date.now(),
      metadata: {
        windowId: activeInfo.windowId,
        previousTabId: previousTabId ?? undefined,
      },
    };

    const activations =
      this.activationHistory.activations.get(activeInfo.tabId) || [];
    activations.push(event.timestamp);
    this.activationHistory.activations.set(activeInfo.tabId, activations);

    this.scheduleSwitchCount(
      activeInfo.windowId,
      activeInfo.tabId,
      previousTabId
    );
    this.addEvent(event);
  };

  private scheduleSwitchCount(
    windowId: number,
    tabId: number,
    previousTabId: number | undefined
  ): void {
    const existing = this.pendingDwell.get(windowId);
    if (existing) {
      clearTimeout(existing.timer);
      this.pendingDwell.delete(windowId);
    }

    const commit = () => {
      this.pendingDwell.delete(windowId);
      const to = currentTabId(tabId);
      const from = previousTabId && currentTabId(previousTabId);
      if (from !== undefined && from !== to && !this.recentlyClosed.has(from)) {
        this.incrementSwitch(from, to);
      }
      this.lastActivatedByWindow.set(windowId, to);
    };

    if (this.config.switchDwellMs <= 0) {
      commit();
      return;
    }

    const timer = setTimeout(commit, this.config.switchDwellMs);
    this.pendingDwell.set(windowId, { tabId, timer });
  }

  private incrementSwitch(tabId1: number, tabId2: number): void {
    const pair = this.createTabPairKey(tabId1, tabId2);
    const now = Date.now();
    const current = this.decayedSwitches.get(pair);
    const decayed = current
      ? current.count *
        Math.pow(0.5, (now - current.updatedAt) / SWITCH_HALF_LIFE_MS)
      : 0;
    const next = { count: decayed + 1, updatedAt: now };
    this.decayedSwitches.set(pair, next);
    this.activationHistory.switchCounts.set(pair, next.count);
  }

  private refreshDecayedCounts(): void {
    const now = Date.now();
    this.activationHistory.switchCounts.clear();
    for (const [pair, value] of this.decayedSwitches.entries()) {
      const decayed =
        value.count *
        Math.pow(0.5, (now - value.updatedAt) / SWITCH_HALF_LIFE_MS);
      if (decayed < 0.05) {
        this.decayedSwitches.delete(pair);
        continue;
      }
      this.activationHistory.switchCounts.set(pair, decayed);
    }
  }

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

    this.recentlyClosed.add(tabId);
    setTimeout(() => this.recentlyClosed.delete(tabId), 2000);

    this.activationHistory.activations.delete(tabId);

    const keysToDelete: string[] = [];
    this.decayedSwitches.forEach((_, key) => {
      if (key.startsWith(`${tabId}-`) || key.endsWith(`-${tabId}`)) {
        keysToDelete.push(key);
      }
    });
    keysToDelete.forEach((key) => {
      this.decayedSwitches.delete(key);
      this.activationHistory.switchCounts.delete(key);
    });

    for (const [windowId, lastTabId] of this.lastActivatedByWindow.entries()) {
      if (lastTabId === tabId) {
        this.lastActivatedByWindow.delete(windowId);
      }
    }

    this.addEvent(event);
  };

  private handleTabUpdated = (
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab
  ): void => {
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

    if (this.eventLog.length > this.config.eventLogMaxSize) {
      this.eventLog.shift();
    }

    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        reportError('Error in event listener', error);
      }
    });
  }

  private pruneOldEvents(): void {
    const cutoffTime = Date.now() - this.config.eventLogMaxAge;
    this.eventLog = this.eventLog.filter(
      (event) => event.timestamp > cutoffTime
    );

    this.activationHistory.activations.forEach((timestamps, tabId) => {
      const recentTimestamps = timestamps.filter((ts) => ts > cutoffTime);
      if (recentTimestamps.length === 0) {
        this.activationHistory.activations.delete(tabId);
      } else {
        this.activationHistory.activations.set(tabId, recentTimestamps);
      }
    });

    this.refreshDecayedCounts();
  }

  private createTabPairKey(tabId1: number, tabId2: number): string {
    const [a, b] = tabId1 < tabId2 ? [tabId1, tabId2] : [tabId2, tabId1];
    return `${a}-${b}`;
  }
}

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
