// Copyright 2024
// Main background service worker entry point

import { getObserver } from './observer';
import { TabEvent, TabMetadata, SimilarityScore, Cluster } from './types';
import { calculateSimilarityMatrix } from './similarity';
import { extractKeywords } from './utils/keywords';
import { clusterTabs, updateClusters } from './clustering';
import {
  applyGroups,
  ungroupAll,
  getGroupMapping,
  clearGroupMapping,
} from './groupManager';
import {
  loadSettings,
  saveSettings,
  loadClusterState,
  saveClusterState,
  ClusteringSettings,
  DEFAULT_SETTINGS,
} from './storage';

console.log('Background service worker started');

// Initialize observer
const observer = getObserver();
observer.start();

// Store similarity scores for E2E testing
let similarityScores: SimilarityScore[] = [];

// Store clusters
let clusters: Cluster[] = [];

// Track tab creation times
const tabCreationTimes = new Map<number, number>();

// Track pause state
let isPaused = false;

// Track manual group additions: Map<tabId, groupId>
const manualGroupAdditions = new Map<number, number>();

// Track manual group removals: Map<tabId, clusterId>
const manualGroupRemovals = new Map<number, string>();

// Flag to indicate when we're programmatically changing groups
let isApplyingGroups = false;

// Timer ID for periodic clustering
let clusteringIntervalId: NodeJS.Timeout | null = null;

// Current settings
let currentSettings: ClusteringSettings = { ...DEFAULT_SETTINGS };

// Expose for E2E testing
(globalThis as any).observer = observer;
(globalThis as any).similarityScores = similarityScores;
(globalThis as any).clusters = clusters;
(globalThis as any).runClustering = runClustering;
(globalThis as any).calculateSimilarities = calculateSimilarities;
(globalThis as any).isPaused = () => isPaused;

// Log events for debugging (will be useful for E2E tests)
observer.addEventListener((event: TabEvent) => {
  console.log('Tab event:', event.type, 'tabId:', event.tabId);

  // Track tab creation times
  if (event.type === 'created' && event.tabId) {
    tabCreationTimes.set(event.tabId, event.timestamp);
  }

  // Remove from tracking when tab is removed
  if (event.type === 'removed' && event.tabId) {
    tabCreationTimes.delete(event.tabId);
    manualGroupAdditions.delete(event.tabId);
    manualGroupRemovals.delete(event.tabId);
  }
});

// Listen for tab group changes to detect manual additions and removals
chrome.tabs.onUpdated.addListener(
  (
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab
  ) => {
    // Only track group changes when we're not programmatically applying groups
    if (changeInfo.groupId !== undefined && !isApplyingGroups) {
      const groupId = changeInfo.groupId;

      // If tab was added to a group (not ungrouped)
      if (groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
        // Check if this tab is supposed to be in this group based on current clusters
        const expectedCluster = clusters.find((c) => c.tabIds.includes(tabId));

        // Get the group mapping directly
        const mappings = getGroupMapping();

        let isExpectedGroup = false;
        if (expectedCluster && mappings) {
          const mapping = mappings.find(
            (m) => m.clusterId === expectedCluster.id
          );
          if (mapping && mapping.groupId === groupId) {
            isExpectedGroup = true;
          }
        }

        // If this is not the expected group, it's a manual addition
        if (!isExpectedGroup) {
          console.log(
            `Manual addition detected: tab ${tabId} added to group ${groupId}`
          );
          manualGroupAdditions.set(tabId, groupId);
          // Clear any removal tracking for this tab
          manualGroupRemovals.delete(tabId);
        }
      } else {
        // Tab was ungrouped - check if it was manually removed from a cluster
        // Find which cluster this tab belongs to
        const cluster = clusters.find((c) => c.tabIds.includes(tabId));

        if (cluster) {
          // Get the group mapping
          const mappings = getGroupMapping();
          const mapping = mappings.find((m) => m.clusterId === cluster.id);

          // If this cluster has a group, this is a manual removal
          if (mapping) {
            console.log(
              `Manual removal detected: tab ${tabId} removed from cluster ${cluster.id}`
            );
            manualGroupRemovals.set(tabId, cluster.id);
          }
        }

        // Clear any addition tracking for this tab
        manualGroupAdditions.delete(tabId);
      }
    }
  }
);

/**
 * Get TabMetadata for all current tabs
 */
async function getTabMetadata(): Promise<TabMetadata[]> {
  const tabs = await chrome.tabs.query({});

  return tabs
    .filter((tab) => tab.id !== undefined && tab.url && tab.title)
    .map((tab) => ({
      id: tab.id!,
      url: tab.url!,
      title: tab.title!,
      windowId: tab.windowId,
      createdAt: tabCreationTimes.get(tab.id!) || Date.now(),
      keywords: extractKeywords(tab.title!, 5),
    }));
}

interface SimilaritySnapshot {
  tabMetadata: TabMetadata[];
  history: ReturnType<typeof observer.getActivationHistory>;
  matrix: Map<string, SimilarityScore>;
}

/**
 * Query tabs, score every pair once, and store the scores for the popup/E2E.
 */
async function computeSimilaritySnapshot(): Promise<SimilaritySnapshot> {
  const tabMetadata = await getTabMetadata();
  const history = observer.getActivationHistory();
  const matrix = calculateSimilarityMatrix(tabMetadata, history);

  similarityScores = Array.from(matrix.values());
  (globalThis as any).similarityScores = similarityScores;

  console.log(`Calculated ${similarityScores.length} similarity scores`);
  return { tabMetadata, history, matrix };
}

/**
 * Calculate similarity scores for all current tabs
 */
async function calculateSimilarities(): Promise<void> {
  try {
    await computeSimilaritySnapshot();
  } catch (error) {
    console.error('Error calculating similarities:', error);
  }
}

/**
 * Run clustering on current tabs and apply groups
 */
async function runClustering(
  force: boolean = false,
  snapshot?: SimilaritySnapshot
): Promise<void> {
  try {
    // Check if paused (unless forced)
    if (isPaused && !force) {
      console.log('Auto-grouping is paused, skipping clustering');
      return;
    }

    // Check if enabled
    if (!currentSettings.enabled && !force) {
      console.log('Auto-grouping is disabled, skipping clustering');
      return;
    }

    // Reuse the cycle snapshot when the caller already scored the tabs
    const tabMetadata = snapshot?.tabMetadata ?? (await getTabMetadata());

    if (tabMetadata.length === 0) {
      console.log('No tabs to cluster');
      return;
    }

    const history = snapshot?.history ?? observer.getActivationHistory();

    // Use threshold from settings
    const threshold = currentSettings.threshold;
    const clusteringConfig = snapshot
      ? { threshold, similarityMatrix: snapshot.matrix }
      : { threshold };

    // Run clustering
    if (clusters.length === 0) {
      // Initial clustering
      clusters = clusterTabs(tabMetadata, history, clusteringConfig);
    } else {
      // Update existing clusters
      clusters = updateClusters(
        clusters,
        tabMetadata,
        history,
        clusteringConfig
      );
    }

    (globalThis as any).clusters = clusters;

    console.log(
      `Created/updated ${clusters.length} clusters with threshold ${threshold}`
    );
    for (const cluster of clusters) {
      console.log(`  - ${cluster.name}: ${cluster.tabIds.length} tabs`);
    }

    // Apply clusters to Chrome tab groups
    isApplyingGroups = true;
    try {
      await applyGroups(clusters, manualGroupAdditions, manualGroupRemovals);
    } finally {
      isApplyingGroups = false;
    }

    // Save cluster state to storage
    await saveClusterState(clusters);
  } catch (error) {
    console.error('Error running clustering:', error);
  }
}

/**
 * Start the periodic clustering timer
 */
function startClusteringTimer(): void {
  if (clusteringIntervalId) {
    console.log('Clustering timer already running');
    return;
  }

  const intervalMs = currentSettings.intervalSeconds * 1000;
  console.log(
    `Starting clustering timer (${currentSettings.intervalSeconds}s interval)`
  );
  clusteringIntervalId = setInterval(() => {
    runBackgroundCycle();
  }, intervalMs);
}

/**
 * Score tabs once, then cluster from that same matrix.
 * Used by the timer, startup, settings reload, and regroup.
 */
async function runBackgroundCycle(force: boolean = false): Promise<void> {
  let snapshot: SimilaritySnapshot | undefined;
  try {
    snapshot = await computeSimilaritySnapshot();
  } catch (error) {
    console.error('Error calculating similarities:', error);
  }
  await runClustering(force, snapshot);
}

/**
 * Stop the periodic clustering timer
 */
function stopClusteringTimer(): void {
  if (clusteringIntervalId) {
    console.log('Stopping clustering timer');
    clearInterval(clusteringIntervalId);
    clusteringIntervalId = null;
  }
}

/**
 * Load settings and cluster state from storage and initialize timer
 */
async function initializeAutoGrouping(): Promise<void> {
  try {
    // Load settings
    currentSettings = await loadSettings();
    console.log('Loaded settings:', currentSettings);

    // Load cluster state
    const savedClusters = await loadClusterState();
    if (savedClusters.length > 0) {
      clusters = savedClusters;
      (globalThis as any).clusters = clusters;
      console.log(`Restored ${clusters.length} clusters from storage`);
    }

    // Check pause state
    isPaused = currentSettings.autogroupingPaused ?? false;
    console.log('Auto-grouping paused:', isPaused);

    if (!isPaused && currentSettings.enabled) {
      // Score and cluster once on startup
      await runBackgroundCycle();

      // Start periodic clustering
      startClusteringTimer();
    } else {
      console.log('Auto-grouping is paused or disabled, not starting timer');
    }
  } catch (error) {
    console.error('Failed to initialize auto-grouping:', error);
  }
}

/**
 * Reload settings from storage and restart timer if needed
 */
async function reloadSettings(): Promise<void> {
  try {
    // Stop current timer
    stopClusteringTimer();

    // Load new settings
    currentSettings = await loadSettings();
    console.log('Reloaded settings:', currentSettings);

    // Restart timer if not paused and enabled
    if (!isPaused && currentSettings.enabled) {
      startClusteringTimer();
      // Optionally run clustering immediately with new settings
      await runBackgroundCycle();
    }
  } catch (error) {
    console.error('Failed to reload settings:', error);
  }
}

// Initialize on startup
initializeAutoGrouping();

// Expose API for testing and future use
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === 'getEventLog') {
    sendResponse({ events: observer.getEventLog() });
    return true;
  }

  if (message.action === 'getActivationHistory') {
    const history = observer.getActivationHistory();
    // Convert Map to object for serialization
    const serializedHistory = {
      activations: Object.fromEntries(history.activations),
      switchCounts: Object.fromEntries(history.switchCounts),
    };
    sendResponse({ history: serializedHistory });
    return true;
  }

  if (message.action === 'getSimilarityScores') {
    sendResponse({ scores: similarityScores });
    return true;
  }

  if (message.action === 'recalculateSimilarities') {
    calculateSimilarities().then(() => {
      sendResponse({ success: true, count: similarityScores.length });
    });
    return true;
  }

  if (message.action === 'clear') {
    observer.clear();
    similarityScores = [];
    clusters = [];
    tabCreationTimes.clear();
    manualGroupAdditions.clear();
    manualGroupRemovals.clear();
    clearGroupMapping();
    (globalThis as any).similarityScores = similarityScores;
    (globalThis as any).clusters = clusters;
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'getClusters') {
    sendResponse({ clusters });
    return true;
  }

  if (message.action === 'runClustering') {
    runClustering().then(() => {
      sendResponse({ success: true, clusters });
    });
    return true;
  }

  if (message.action === 'ungroupAll') {
    ungroupAll().then(() => {
      sendResponse({ success: true });
    });
    return true;
  }

  if (message.action === 'getGroupMapping') {
    const mapping = getGroupMapping();
    sendResponse({ mapping });
    return true;
  }

  if (message.action === 'regroup') {
    // Force clustering regardless of pause state
    runBackgroundCycle(true)
      .then(() => {
        sendResponse({ success: true, clusters });
      })
      .catch((error) => {
        console.error('Regroup failed:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }

  if (message.action === 'pause') {
    isPaused = true;
    stopClusteringTimer();
    // Save pause state
    currentSettings.autogroupingPaused = true;
    saveSettings(currentSettings).catch(console.error);
    console.log('Auto-grouping paused');
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'unpause') {
    isPaused = false;
    startClusteringTimer();
    // Save pause state
    currentSettings.autogroupingPaused = false;
    saveSettings(currentSettings).catch(console.error);
    console.log('Auto-grouping resumed');
    sendResponse({ success: true });
    return true;
  }

  if (message.action === 'getPauseState') {
    sendResponse({ isPaused });
    return true;
  }

  if (message.action === 'reloadSettings') {
    reloadSettings()
      .then(() => {
        sendResponse({ success: true, settings: currentSettings });
      })
      .catch((error) => {
        console.error('Failed to reload settings:', error);
        sendResponse({ success: false, error: error.message });
      });
    return true;
  }

  if (message.action === 'getSettings') {
    sendResponse({ settings: currentSettings });
    return true;
  }

  return false;
});

// Keep service worker alive
chrome.runtime.onInstalled.addListener(() => {
  console.log('Extension installed/updated');
});
