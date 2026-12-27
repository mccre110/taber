// Copyright 2024
// Storage management for cluster state and settings

import { normalizeSkipSites } from '../lib/skip-sites';
import { reportError } from './developerLog';
import { Cluster } from './types';
import { ObserverPersistState } from './observer';
import type { RecognizedGroups } from './recognizeGroups';
import { USER_GROUPING_KEY } from './userGrouping';

export interface ClusteringSettings {
  enabled: boolean;
  threshold: number; // 0.3 - 0.6
  intervalSeconds: number; // 30 - 300
  autogroupingPaused: boolean;
  skipSites: string[];
}

export const DEFAULT_SETTINGS: ClusteringSettings = {
  enabled: true,
  threshold: 0.325,
  intervalSeconds: 60,
  autogroupingPaused: false,
  skipSites: [],
};

const SETTINGS_KEY = 'clusteringSettings';
const CLUSTER_STATE_KEY = 'clusterState';
const SESSION_STATE_KEY = 'taberSessionState';

export interface GroupMappingRecord {
  clusterId: string;
  groupId: number;
}

export interface AppliedGroupStyle {
  title: string;
  color: chrome.tabGroups.ColorEnum;
}

export interface SessionState {
  tabCreationTimes: Record<string, number>;
  groupMappings: GroupMappingRecord[];
  lastAppliedStyles: Record<string, AppliedGroupStyle>;
  manualGroupAdditions: Record<string, number>;
  manualGroupRemovals: number[];
  observer: ObserverPersistState;
  lastCycleFingerprint?: string;
  lastCycleCompletedAt?: number;
  /** Set until the first run after groups were recognized at a start. */
  recognized?: RecognizedGroups;
  /** Must-link tab-id pairs from private windows, kept for this session only. */
  privateMustLink?: string[];
}

export const EMPTY_SESSION_STATE: SessionState = {
  tabCreationTimes: {},
  groupMappings: [],
  lastAppliedStyles: {},
  manualGroupAdditions: {},
  manualGroupRemovals: [],
  observer: { switchCounts: {}, lastActivatedByWindow: {} },
};

function clampSettings(settings: ClusteringSettings): ClusteringSettings {
  const threshold = Number.isFinite(settings.threshold)
    ? settings.threshold
    : DEFAULT_SETTINGS.threshold;
  const intervalSeconds = Number.isFinite(settings.intervalSeconds)
    ? settings.intervalSeconds
    : DEFAULT_SETTINGS.intervalSeconds;

  return {
    enabled: settings.enabled ?? DEFAULT_SETTINGS.enabled,
    threshold: Math.max(0.3, Math.min(0.6, threshold)),
    intervalSeconds: Math.max(30, Math.min(300, intervalSeconds)),
    autogroupingPaused:
      settings.autogroupingPaused ?? DEFAULT_SETTINGS.autogroupingPaused,
    skipSites: normalizeSkipSites(settings.skipSites),
  };
}

/**
 * Load settings from chrome.storage.local
 */
export async function loadSettings(): Promise<ClusteringSettings> {
  try {
    const result = await chrome.storage.local.get([SETTINGS_KEY]);

    if (!result[SETTINGS_KEY]) {
      return { ...DEFAULT_SETTINGS };
    }

    return clampSettings({
      ...DEFAULT_SETTINGS,
      ...result[SETTINGS_KEY],
    });
  } catch (error) {
    reportError('Failed to load settings', error);
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Save settings to chrome.storage.local
 */
export async function saveSettings(
  settings: ClusteringSettings
): Promise<void> {
  try {
    const validatedSettings = clampSettings(settings);

    await chrome.storage.local.set({ [SETTINGS_KEY]: validatedSettings });
    console.log('Settings saved:', validatedSettings);
  } catch (error) {
    reportError('Failed to save settings', error);
    throw error;
  }
}

/**
 * Update specific setting
 */
export async function updateSetting<K extends keyof ClusteringSettings>(
  key: K,
  value: ClusteringSettings[K]
): Promise<void> {
  const currentSettings = await loadSettings();
  currentSettings[key] = value;
  await saveSettings(currentSettings);
}

const isNormalCluster = (cluster: Cluster) => cluster.incognito === false;

/** Reads every saved cluster, also those that loadClusterState deletes. */
export async function readSavedClusters(): Promise<Cluster[]> {
  const { [CLUSTER_STATE_KEY]: stored } = await chrome.storage.local.get([
    CLUSTER_STATE_KEY,
  ]);
  return Array.isArray(stored) ? stored : [];
}

/**
 * Load cluster state from storage
 */
export async function loadClusterState(): Promise<Cluster[]> {
  try {
    const result = await chrome.storage.local.get([CLUSTER_STATE_KEY]);

    if (!result[CLUSTER_STATE_KEY]) {
      return [];
    }

    const stored = result[CLUSTER_STATE_KEY] as Cluster[];
    const normal = stored.filter(isNormalCluster);
    // Earlier versions saved private clusters too, and did not mark them.
    if (normal.length < stored.length) {
      await saveClusterState(normal);
    }
    return normal;
  } catch (error) {
    reportError('Failed to load cluster state', error);
    return [];
  }
}

function clusterPersistenceSignature(clusters: Cluster[]): string {
  return JSON.stringify(
    clusters
      .map(
        ({
          id,
          name,
          tabIds,
          color,
          windowId,
          userNamed,
          userColored,
          incognito,
        }) => ({
          id,
          name,
          tabIds: [...tabIds].sort((a, b) => a - b),
          color,
          windowId,
          userNamed,
          userColored,
          incognito,
        })
      )
      .sort((a, b) => a.id.localeCompare(b.id))
  );
}

/**
 * Save cluster state to storage, leaving out clusters from private windows
 */
export async function saveClusterState(clusters: Cluster[]): Promise<void> {
  try {
    const normal = clusters.filter(isNormalCluster);
    // Reads the raw records: loadClusterState saves when it drops old ones.
    const { [CLUSTER_STATE_KEY]: stored } = await chrome.storage.local.get([
      CLUSTER_STATE_KEY,
    ]);
    if (
      Array.isArray(stored) &&
      clusterPersistenceSignature(stored) ===
        clusterPersistenceSignature(normal)
    ) {
      return;
    }
    await chrome.storage.local.set({ [CLUSTER_STATE_KEY]: normal });
    console.log(`Saved ${normal.length} clusters to storage`);
  } catch (error) {
    reportError('Failed to save cluster state', error);
    throw error;
  }
}

function sessionArea(): chrome.storage.StorageArea | undefined {
  return chrome.storage?.session;
}

/**
 * Load worker-session state (creation times, group maps, overrides).
 */
export async function loadSessionState(): Promise<SessionState> {
  try {
    const area = sessionArea();
    if (!area) {
      return { ...EMPTY_SESSION_STATE };
    }
    const result = await area.get([SESSION_STATE_KEY]);
    if (!result[SESSION_STATE_KEY]) {
      return { ...EMPTY_SESSION_STATE };
    }
    return {
      ...EMPTY_SESSION_STATE,
      ...result[SESSION_STATE_KEY],
    };
  } catch (error) {
    reportError('Failed to load session state', error);
    return { ...EMPTY_SESSION_STATE };
  }
}

/**
 * Persist worker-session state so a restart does not rebuild every group.
 */
export async function saveSessionState(state: SessionState): Promise<void> {
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    await area.set({ [SESSION_STATE_KEY]: state });
  } catch (error) {
    reportError('Failed to save session state', error);
  }
}

export async function clearSessionState(): Promise<void> {
  try {
    const area = sessionArea();
    if (!area) {
      return;
    }
    await area.remove([SESSION_STATE_KEY, 'taberTitleEmbeddings']);
  } catch (error) {
    reportError('Failed to clear session state', error);
  }
}

/**
 * Clear all stored data
 */
export async function clearStorage(): Promise<void> {
  try {
    await chrome.storage.local.remove([
      SETTINGS_KEY,
      CLUSTER_STATE_KEY,
      USER_GROUPING_KEY,
    ]);
    await clearSessionState();
    console.log('Storage cleared');
  } catch (error) {
    reportError('Failed to clear storage', error);
    throw error;
  }
}
