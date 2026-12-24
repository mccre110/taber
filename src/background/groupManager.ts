// Copyright 2024
// Group Manager for applying clusters to Chrome tab groups

import { Cluster } from './types';

/**
 * Maintains mapping between cluster IDs and Chrome tab group IDs
 */
class GroupMapping {
  private clusterToGroup = new Map<string, number>();
  private groupToCluster = new Map<number, string>();

  set(clusterId: string, groupId: number): void {
    this.clusterToGroup.set(clusterId, groupId);
    this.groupToCluster.set(groupId, clusterId);
  }

  getGroupId(clusterId: string): number | undefined {
    return this.clusterToGroup.get(clusterId);
  }

  getClusterId(groupId: number): string | undefined {
    return this.groupToCluster.get(groupId);
  }

  deleteByClusterId(clusterId: string): void {
    const groupId = this.clusterToGroup.get(clusterId);
    if (groupId !== undefined) {
      this.groupToCluster.delete(groupId);
    }
    this.clusterToGroup.delete(clusterId);
  }

  deleteByGroupId(groupId: number): void {
    const clusterId = this.groupToCluster.get(groupId);
    if (clusterId !== undefined) {
      this.clusterToGroup.delete(clusterId);
    }
    this.groupToCluster.delete(groupId);
  }

  has(clusterId: string): boolean {
    return this.clusterToGroup.has(clusterId);
  }

  clear(): void {
    this.clusterToGroup.clear();
    this.groupToCluster.clear();
  }

  getAllMappings(): Array<{ clusterId: string; groupId: number }> {
    return Array.from(this.clusterToGroup.entries()).map(
      ([clusterId, groupId]) => ({
        clusterId,
        groupId,
      })
    );
  }
}

// Singleton mapping instance
const groupMapping = new GroupMapping();

/**
 * Gets the current state of tab groups in Chrome
 * @returns Map of group IDs to their tab IDs
 */
async function getCurrentGroupState(): Promise<Map<number, number[]>> {
  const groupState = new Map<number, number[]>();

  try {
    const tabs = await chrome.tabs.query({});

    for (const tab of tabs) {
      if (
        tab.groupId !== undefined &&
        tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE
      ) {
        if (!groupState.has(tab.groupId)) {
          groupState.set(tab.groupId, []);
        }
        if (tab.id !== undefined) {
          groupState.get(tab.groupId)!.push(tab.id);
        }
      }
    }
  } catch (error) {
    console.error('Error getting current group state:', error);
  }

  return groupState;
}

/**
 * Checks if a tab is already in the correct group
 * @param tabId Tab ID
 * @param desiredGroupId Desired group ID
 * @returns True if tab is already in the correct group
 */
async function isTabInGroup(
  tabId: number,
  desiredGroupId: number
): Promise<boolean> {
  try {
    const tab = await chrome.tabs.get(tabId);
    return tab.groupId === desiredGroupId;
  } catch (error) {
    // Tab might have been closed
    return false;
  }
}

/**
 * Creates a new tab group with the given properties
 * @param tabIds Array of tab IDs to add to the group
 * @param name Group name
 * @param color Group color
 * @returns Group ID of the created group
 */
async function createGroup(
  tabIds: number[],
  name: string,
  color: chrome.tabGroups.ColorEnum
): Promise<number | undefined> {
  if (tabIds.length === 0) {
    return undefined;
  }

  try {
    // Group the tabs
    const groupId = await chrome.tabs.group({ tabIds });

    // Update group properties
    await chrome.tabGroups.update(groupId, {
      title: name,
      color: color,
    });

    return groupId;
  } catch (error) {
    console.error('Error creating group:', error);
    return undefined;
  }
}

/**
 * Updates an existing tab group
 * @param groupId Group ID
 * @param tabIds Desired tab IDs in the group
 * @param name Group name
 * @param color Group color
 */
async function updateGroup(
  groupId: number,
  tabIds: number[],
  name: string,
  color: chrome.tabGroups.ColorEnum
): Promise<void> {
  try {
    // Get current tabs in the group
    const currentTabs = await chrome.tabs.query({ groupId });
    const currentTabIds = new Set(
      currentTabs
        .map((t) => t.id)
        .filter((id): id is number => id !== undefined)
    );
    const desiredTabIds = new Set(tabIds);

    // Find tabs to add and remove
    const tabsToAdd = tabIds.filter((id) => !currentTabIds.has(id));
    const tabsToRemove = Array.from(currentTabIds).filter(
      (id) => !desiredTabIds.has(id)
    );

    // Remove tabs that shouldn't be in this group
    if (tabsToRemove.length > 0) {
      await chrome.tabs.ungroup(tabsToRemove);
    }

    // Add new tabs to the group
    if (tabsToAdd.length > 0) {
      // Verify tabs still exist before trying to group them
      const existingTabsToAdd = [];
      for (const tabId of tabsToAdd) {
        try {
          await chrome.tabs.get(tabId);
          existingTabsToAdd.push(tabId);
        } catch (error) {
          // Tab was closed, skip it
        }
      }

      if (existingTabsToAdd.length > 0) {
        await chrome.tabs.group({ groupId, tabIds: existingTabsToAdd });
      }
    }

    // Update group properties (name and color)
    await chrome.tabGroups.update(groupId, {
      title: name,
      color: color,
    });
  } catch (error) {
    console.error('Error updating group:', error);
  }
}

/**
 * Ungroups tabs that are not in any cluster
 * @param clusters Array of clusters
 */
async function ungroupOrphanedTabs(clusters: Cluster[]): Promise<void> {
  try {
    // Get all tab IDs that should be grouped
    const clusteredTabIds = new Set<number>();
    for (const cluster of clusters) {
      // Only include clusters with 2+ tabs
      if (cluster.tabIds.length >= 2) {
        for (const tabId of cluster.tabIds) {
          clusteredTabIds.add(tabId);
        }
      }
    }

    // Get all currently grouped tabs
    const tabs = await chrome.tabs.query({});
    const tabsToUngroup: number[] = [];

    for (const tab of tabs) {
      if (
        tab.id !== undefined &&
        tab.groupId !== undefined &&
        tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE &&
        !clusteredTabIds.has(tab.id)
      ) {
        tabsToUngroup.push(tab.id);
      }
    }

    // Ungroup orphaned tabs
    if (tabsToUngroup.length > 0) {
      await chrome.tabs.ungroup(tabsToUngroup);
      console.log(`Ungrouped ${tabsToUngroup.length} orphaned tabs`);
    }
  } catch (error) {
    console.error('Error ungrouping orphaned tabs:', error);
  }
}

/**
 * Applies clusters to Chrome tab groups
 * Non-disruptive: only makes necessary changes
 * @param clusters Array of clusters to apply
 * @param manualGroupAdditions Map of manually added tabs to their group IDs
 * @param manualGroupRemovals Map of manually removed tabs to their cluster IDs
 */
export async function applyGroups(
  clusters: Cluster[],
  manualGroupAdditions?: Map<number, number>,
  manualGroupRemovals?: Map<number, string>
): Promise<void> {
  try {
    // First, remove manually removed tabs from clusters
    let processedClusters = removeManuallyRemovedTabs(
      clusters,
      manualGroupRemovals || new Map()
    );

    // Then, merge manually added tabs into clusters
    processedClusters = await enrichClustersWithManualAdditions(
      processedClusters,
      manualGroupAdditions || new Map()
    );

    // Filter out single-tab clusters (don't create groups for single tabs)
    const multiTabClusters = processedClusters.filter(
      (c) => c.tabIds.length >= 2
    );

    console.log(`Applying ${multiTabClusters.length} clusters to tab groups`);

    // Process each cluster
    for (const cluster of multiTabClusters) {
      // Verify all tabs still exist
      const existingTabIds: number[] = [];
      for (const tabId of cluster.tabIds) {
        try {
          await chrome.tabs.get(tabId);
          existingTabIds.push(tabId);
        } catch (error) {
          // Tab was closed, skip it
        }
      }

      // Skip if not enough tabs remain
      if (existingTabIds.length < 2) {
        // Clean up mapping if it exists
        if (groupMapping.has(cluster.id)) {
          groupMapping.deleteByClusterId(cluster.id);
        }
        continue;
      }

      // Check if we already have a group for this cluster
      const existingGroupId = groupMapping.getGroupId(cluster.id);

      if (existingGroupId !== undefined) {
        // Update existing group
        await updateGroup(
          existingGroupId,
          existingTabIds,
          cluster.name,
          cluster.color
        );
        console.log(
          `Updated group "${cluster.name}" with ${existingTabIds.length} tabs`
        );
      } else {
        // Create new group
        const groupId = await createGroup(
          existingTabIds,
          cluster.name,
          cluster.color
        );
        if (groupId !== undefined) {
          groupMapping.set(cluster.id, groupId);
          console.log(
            `Created new group "${cluster.name}" with ${existingTabIds.length} tabs`
          );
        }
      }
    }

    // Clean up orphaned tabs (tabs in groups but not in any cluster)
    await ungroupOrphanedTabs(multiTabClusters);

    // Clean up stale mappings (groups that no longer exist)
    await cleanupStaleMappings(multiTabClusters);
  } catch (error) {
    console.error('Error applying groups:', error);
  }
}

/**
 * Removes manually removed tabs from their clusters
 * @param clusters Current clusters
 * @param manualGroupRemovals Map of manually removed tabs to their cluster IDs
 * @returns Clusters with manually removed tabs excluded
 */
function removeManuallyRemovedTabs(
  clusters: Cluster[],
  manualGroupRemovals: Map<number, string>
): Cluster[] {
  if (manualGroupRemovals.size === 0) {
    return clusters;
  }

  const processedClusters: Cluster[] = [];

  for (const cluster of clusters) {
    // Filter out tabs that were manually removed from this cluster
    const filteredTabIds = cluster.tabIds.filter((tabId) => {
      const removedFromClusterId = manualGroupRemovals.get(tabId);
      if (removedFromClusterId === cluster.id) {
        console.log(
          `Excluding manually removed tab ${tabId} from cluster ${cluster.id}`
        );
        return false;
      }
      return true;
    });

    // Only include cluster if it still has tabs
    if (filteredTabIds.length > 0) {
      processedClusters.push({
        ...cluster,
        tabIds: filteredTabIds,
      });
    }
  }

  return processedClusters;
}

/**
 * Enriches clusters with manually added tabs
 * @param clusters Current clusters
 * @param manualGroupAdditions Map of manually added tabs to their group IDs
 * @returns Enriched clusters
 */
async function enrichClustersWithManualAdditions(
  clusters: Cluster[],
  manualGroupAdditions: Map<number, number>
): Promise<Cluster[]> {
  if (manualGroupAdditions.size === 0) {
    return clusters;
  }

  const enrichedClusters = [...clusters];

  // Group manual additions by their target group ID
  const additionsByGroup = new Map<number, number[]>();
  for (const [tabId, groupId] of manualGroupAdditions.entries()) {
    if (!additionsByGroup.has(groupId)) {
      additionsByGroup.set(groupId, []);
    }
    additionsByGroup.get(groupId)!.push(tabId);
  }

  // For each manually added group, find the corresponding cluster and add the tabs
  for (const [groupId, tabIds] of additionsByGroup.entries()) {
    // Find which cluster owns this group
    const clusterId = groupMapping.getClusterId(groupId);
    if (clusterId) {
      const clusterIndex = enrichedClusters.findIndex(
        (c) => c.id === clusterId
      );
      if (clusterIndex !== -1) {
        const cluster = enrichedClusters[clusterIndex];
        // Add manually added tabs to this cluster if not already present
        const newTabIds = [...cluster.tabIds];
        for (const tabId of tabIds) {
          // Verify tab still exists
          try {
            await chrome.tabs.get(tabId);
            if (!newTabIds.includes(tabId)) {
              newTabIds.push(tabId);
              console.log(
                `Adding manually grouped tab ${tabId} to cluster ${clusterId}`
              );
            }
          } catch (error) {
            // Tab was closed, ignore
          }
        }
        enrichedClusters[clusterIndex] = {
          ...cluster,
          tabIds: newTabIds,
        };
      }
    }
  }

  return enrichedClusters;
}

/**
 * Cleans up mappings for clusters that no longer exist
 * @param currentClusters Current clusters
 */
async function cleanupStaleMappings(currentClusters: Cluster[]): Promise<void> {
  const currentClusterIds = new Set(currentClusters.map((c) => c.id));
  const mappings = groupMapping.getAllMappings();

  for (const { clusterId, groupId } of mappings) {
    // If cluster no longer exists, remove mapping
    if (!currentClusterIds.has(clusterId)) {
      groupMapping.deleteByClusterId(clusterId);
      console.log(`Removed stale mapping for cluster ${clusterId}`);
    } else {
      // Verify group still exists
      try {
        await chrome.tabGroups.get(groupId);
      } catch (error) {
        // Group was removed by user, clean up mapping
        groupMapping.deleteByGroupId(groupId);
        console.log(`Removed mapping for deleted group ${groupId}`);
      }
    }
  }
}

/**
 * Ungroups all tabs in the current window
 */
export async function ungroupAll(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({});
    const groupedTabIds = tabs
      .filter(
        (tab) =>
          tab.groupId !== undefined &&
          tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE &&
          tab.id !== undefined
      )
      .map((tab) => tab.id!);

    if (groupedTabIds.length > 0) {
      await chrome.tabs.ungroup(groupedTabIds);
      console.log(`Ungrouped ${groupedTabIds.length} tabs`);
    }

    // Clear all mappings
    groupMapping.clear();
  } catch (error) {
    console.error('Error ungrouping all tabs:', error);
  }
}

/**
 * Gets the current group mapping (for testing)
 */
export function getGroupMapping(): Array<{
  clusterId: string;
  groupId: number;
}> {
  return groupMapping.getAllMappings();
}

/**
 * Clears the group mapping (for testing)
 */
export function clearGroupMapping(): void {
  groupMapping.clear();
}
