// Copyright 2024
// Storage management for cluster state and settings

import { Cluster } from './types';

export interface ClusteringSettings {
  enabled: boolean;
  threshold: number; // 0.3 - 0.6
  intervalSeconds: number; // 30 - 300
  autogroupingPaused: boolean;
}

export const DEFAULT_SETTINGS: ClusteringSettings = {
  enabled: true,
  threshold: 0.4,
  intervalSeconds: 60,
  autogroupingPaused: false,
};

const SETTINGS_KEY = 'clusteringSettings';
const CLUSTER_STATE_KEY = 'clusterState';

/**
 * Load settings from chrome.storage.local
 */
export async function loadSettings(): Promise<ClusteringSettings> {
  try {
    const result = await chrome.storage.local.get([SETTINGS_KEY]);

    if (!result[SETTINGS_KEY]) {
      return { ...DEFAULT_SETTINGS };
    }

    // Merge with defaults to handle new settings added over time
    return {
      ...DEFAULT_SETTINGS,
      ...result[SETTINGS_KEY],
    };
  } catch (error) {
    console.error('Failed to load settings:', error);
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
    // Validate settings
    const validatedSettings = {
      ...settings,
      threshold: Math.max(0.3, Math.min(0.6, settings.threshold)),
      intervalSeconds: Math.max(30, Math.min(300, settings.intervalSeconds)),
    };

    await chrome.storage.local.set({ [SETTINGS_KEY]: validatedSettings });
    console.log('Settings saved:', validatedSettings);
  } catch (error) {
    console.error('Failed to save settings:', error);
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

/**
 * Load cluster state from storage
 */
export async function loadClusterState(): Promise<Cluster[]> {
  try {
    const result = await chrome.storage.local.get([CLUSTER_STATE_KEY]);

    if (!result[CLUSTER_STATE_KEY]) {
      return [];
    }

    return result[CLUSTER_STATE_KEY] as Cluster[];
  } catch (error) {
    console.error('Failed to load cluster state:', error);
    return [];
  }
}

/**
 * Save cluster state to storage
 */
export async function saveClusterState(clusters: Cluster[]): Promise<void> {
  try {
    await chrome.storage.local.set({ [CLUSTER_STATE_KEY]: clusters });
    console.log(`Saved ${clusters.length} clusters to storage`);
  } catch (error) {
    console.error('Failed to save cluster state:', error);
    throw error;
  }
}

/**
 * Clear all stored data
 */
export async function clearStorage(): Promise<void> {
  try {
    await chrome.storage.local.remove([SETTINGS_KEY, CLUSTER_STATE_KEY]);
    console.log('Storage cleared');
  } catch (error) {
    console.error('Failed to clear storage:', error);
    throw error;
  }
}
