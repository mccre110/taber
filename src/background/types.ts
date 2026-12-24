// Copyright 2024
// Event types for tab management

export enum TabEventType {
  CREATED = 'created',
  ACTIVATED = 'activated',
  REMOVED = 'removed',
  UPDATED = 'updated',
}

export interface TabEvent {
  type: TabEventType;
  tabId: number;
  timestamp: number;
  metadata?: {
    url?: string;
    title?: string;
    windowId?: number;
    previousTabId?: number;
    changeInfo?: chrome.tabs.TabChangeInfo;
  };
}

export interface TabActivationHistory {
  // Map of tabId to array of activation timestamps
  activations: Map<number, number[]>;
  // Map of tab pairs to switch count (e.g., "1-2" -> 5 means tab 1 and 2 switched 5 times)
  switchCounts: Map<string, number>;
}

export interface TabMetadata {
  id: number;
  url: string;
  title: string;
  windowId: number;
  createdAt: number;
  keywords: string[];
}

export interface SimilarityScore {
  tab1Id: number;
  tab2Id: number;
  score: number;
  breakdown: {
    temporal: number;
    domain: number;
    title: number;
    switch: number;
  };
}

export interface Cluster {
  id: string;
  tabIds: number[];
  name: string;
  color: chrome.tabGroups.ColorEnum;
  createdAt: number;
  updatedAt: number;
}

export interface ObserverConfig {
  eventLogMaxAge?: number; // milliseconds, default 1 hour
  eventLogMaxSize?: number; // max events to keep, default 1000
}

export type EventListener = (event: TabEvent) => void;
