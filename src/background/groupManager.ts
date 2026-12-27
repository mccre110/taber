// Copyright 2024
// Group Manager for applying clusters to Chrome tab groups

import { Cluster } from './types';
import { AppliedGroupStyle, GroupMappingRecord } from './storage';
import {
  errorText,
  isDeveloperModeOn,
  log,
  logGroupName,
  logTab,
  plural,
  reportError,
  windowName,
} from './developerLog';
import type { LogLine } from '../lib/developer-log';
import { currentTabId, withCurrentTabIds } from './tabIds';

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

  load(records: GroupMappingRecord[]): void {
    this.clear();
    for (const record of records) {
      this.set(record.clusterId, record.groupId);
    }
  }
}

const groupMapping = new GroupMapping();
const lastAppliedStyles = new Map<number, AppliedGroupStyle>();

export interface TabSnapshot {
  id: number;
  windowId: number;
  groupId: number;
  pinned: boolean;
}

export interface GroupSnapshot {
  id: number;
  title: string;
  color: chrome.tabGroups.ColorEnum;
  windowId: number;
}

export type GroupOperation =
  | {
      type: 'create';
      clusterId: string;
      tabIds: number[];
      windowId: number;
      title: string;
      color: chrome.tabGroups.ColorEnum;
    }
  | { type: 'add'; groupId: number; tabId: number }
  | { type: 'ungroup'; tabIds: number[] }
  | {
      type: 'update';
      groupId: number;
      title?: string;
      color?: chrome.tabGroups.ColorEnum;
    }
  | { type: 'forget'; clusterId: string; groupId?: number };

export interface PlanInput {
  clusters: Cluster[];
  tabs: TabSnapshot[];
  groups: GroupSnapshot[];
  mappings: GroupMappingRecord[];
  lastApplied: Record<string, AppliedGroupStyle>;
  manualAdditions: Map<number, number>;
  manualRemovals: Set<number>;
}

function managedGroupIds(mappings: GroupMappingRecord[]): Set<number> {
  return new Set(mappings.map((mapping) => mapping.groupId));
}

/**
 * Apply manual overrides so each tab belongs to at most one cluster.
 */
export function applyOverrides(
  clusters: Cluster[],
  mappings: GroupMappingRecord[],
  manualAdditions: Map<number, number>,
  manualRemovals: Set<number>
): Cluster[] {
  const mappingByGroup = new Map(
    mappings.map((mapping) => [mapping.groupId, mapping.clusterId])
  );

  let next = clusters.map((cluster) => ({
    ...cluster,
    tabIds: cluster.tabIds.filter((tabId) => !manualRemovals.has(tabId)),
  }));

  for (const [tabId, groupId] of manualAdditions.entries()) {
    const targetClusterId = mappingByGroup.get(groupId);
    if (!targetClusterId) {
      // User added the tab to a group we do not manage: leave it locked there.
      next = next.map((cluster) => ({
        ...cluster,
        tabIds: cluster.tabIds.filter((id) => id !== tabId),
      }));
      continue;
    }

    next = next.map((cluster) => ({
      ...cluster,
      tabIds: cluster.tabIds.filter((id) => id !== tabId),
    }));

    const target = next.find((cluster) => cluster.id === targetClusterId);
    if (target && !target.tabIds.includes(tabId)) {
      target.tabIds = [...target.tabIds, tabId];
    }
  }

  return next.filter((cluster) => cluster.tabIds.length > 0);
}

/**
 * Pure planner: decide Chrome group operations without calling the API.
 */
export function planGroupOperations(input: PlanInput): GroupOperation[] {
  const operations: GroupOperation[] = [];
  const tabById = new Map(input.tabs.map((tab) => [tab.id, tab]));
  const groupById = new Map(input.groups.map((group) => [group.id, group]));
  const mappingByCluster = new Map(
    input.mappings.map((mapping) => [mapping.clusterId, mapping.groupId])
  );
  const managed = managedGroupIds(input.mappings);

  const lockedTabIds = new Set<number>();
  for (const tab of input.tabs) {
    if (tab.pinned) {
      lockedTabIds.add(tab.id);
      continue;
    }
    if (
      tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE &&
      !managed.has(tab.groupId)
    ) {
      lockedTabIds.add(tab.id);
    }
  }

  const processed = applyOverrides(
    input.clusters,
    input.mappings,
    input.manualAdditions,
    input.manualRemovals
  );

  const claimedTabs = new Set<number>();
  const liveClusterIds = new Set<string>();

  for (const cluster of processed) {
    const eligible = cluster.tabIds.filter((tabId) => {
      const tab = tabById.get(tabId);
      if (!tab || lockedTabIds.has(tabId) || claimedTabs.has(tabId)) {
        return false;
      }
      return true;
    });

    // Keep clusters inside a single window. Prefer the mapped group's window,
    // otherwise the majority window.
    const mappedGroupId = mappingByCluster.get(cluster.id);
    const mappedGroup =
      mappedGroupId !== undefined ? groupById.get(mappedGroupId) : undefined;

    const windowCounts = new Map<number, number>();
    for (const tabId of eligible) {
      const windowId = tabById.get(tabId)!.windowId;
      windowCounts.set(windowId, (windowCounts.get(windowId) || 0) + 1);
    }

    let targetWindow = mappedGroup?.windowId;
    if (targetWindow === undefined) {
      let bestCount = -1;
      for (const [windowId, count] of windowCounts.entries()) {
        if (count > bestCount) {
          bestCount = count;
          targetWindow = windowId;
        }
      }
    }

    const tabIds = eligible.filter(
      (tabId) => tabById.get(tabId)!.windowId === targetWindow
    );

    if (tabIds.length < 2) {
      if (mappedGroupId !== undefined) {
        const currentMembers = input.tabs
          .filter(
            (tab) => tab.groupId === mappedGroupId && !claimedTabs.has(tab.id)
          )
          .map((tab) => tab.id);
        if (currentMembers.length > 0) {
          operations.push({ type: 'ungroup', tabIds: currentMembers });
        }
        operations.push({
          type: 'forget',
          clusterId: cluster.id,
          groupId: mappedGroupId,
        });
      }
      continue;
    }

    liveClusterIds.add(cluster.id);
    for (const tabId of tabIds) {
      claimedTabs.add(tabId);
    }

    const desiredTitle = cluster.name;
    const desiredColor = cluster.color;

    if (mappedGroupId !== undefined && groupById.has(mappedGroupId)) {
      const group = groupById.get(mappedGroupId)!;
      const currentMembers = input.tabs.filter(
        (tab) => tab.groupId === mappedGroupId
      );
      const currentIds = new Set(currentMembers.map((tab) => tab.id));

      const toRemove = currentMembers
        .filter((tab) => !claimedTabs.has(tab.id) && !tab.pinned)
        .map((tab) => tab.id);
      if (toRemove.length > 0) {
        operations.push({ type: 'ungroup', tabIds: toRemove });
      }

      for (const tabId of tabIds) {
        if (!currentIds.has(tabId)) {
          operations.push({ type: 'add', groupId: mappedGroupId, tabId });
        }
      }

      const last = input.lastApplied[String(mappedGroupId)];
      const userRenamed = Boolean(last && group.title !== last.title);
      const userRecoloured = Boolean(last && group.color !== last.color);
      const title = userRenamed || cluster.userNamed ? undefined : desiredTitle;
      const color =
        userRecoloured || cluster.userColored ? undefined : desiredColor;

      const titleChanged = title !== undefined && group.title !== title;
      const colorChanged = color !== undefined && group.color !== color;
      if (titleChanged || colorChanged) {
        operations.push({
          type: 'update',
          groupId: mappedGroupId,
          title: titleChanged ? title : undefined,
          color: colorChanged ? color : undefined,
        });
      }
    } else {
      if (mappedGroupId !== undefined) {
        operations.push({
          type: 'forget',
          clusterId: cluster.id,
          groupId: mappedGroupId,
        });
      }
      operations.push({
        type: 'create',
        clusterId: cluster.id,
        tabIds,
        windowId: targetWindow!,
        title: desiredTitle,
        color: desiredColor,
      });
    }
  }

  // Drop mappings for clusters that no longer produce a group
  for (const mapping of input.mappings) {
    if (!liveClusterIds.has(mapping.clusterId)) {
      const alreadyForgotten = operations.some(
        (op) => op.type === 'forget' && op.clusterId === mapping.clusterId
      );
      if (!alreadyForgotten) {
        const leftover = input.tabs
          .filter(
            (tab) =>
              tab.groupId === mapping.groupId &&
              !claimedTabs.has(tab.id) &&
              !tab.pinned
          )
          .map((tab) => tab.id);
        if (leftover.length > 0) {
          operations.push({ type: 'ungroup', tabIds: leftover });
        }
        operations.push({
          type: 'forget',
          clusterId: mapping.clusterId,
          groupId: mapping.groupId,
        });
      }
    }
  }

  // Ungroup managed tabs that are no longer in any live cluster
  const managedOrphans = input.tabs
    .filter(
      (tab) =>
        managed.has(tab.groupId) && !claimedTabs.has(tab.id) && !tab.pinned
    )
    .map((tab) => tab.id);
  if (managedOrphans.length > 0) {
    operations.push({ type: 'ungroup', tabIds: managedOrphans });
  }

  return operations;
}

interface BrowserSnapshot {
  chromeTabs: chrome.tabs.Tab[];
  tabs: TabSnapshot[];
  groups: GroupSnapshot[];
}

function logExistingName(
  { id, title }: GroupSnapshot,
  members: chrome.tabs.Tab[]
): { groupName?: string } {
  const last = lastAppliedStyles.get(id);
  return logGroupName(title, members, !!last && last.title !== title);
}

/** Says what an operation does, for the developer log and the preview. */
export function describeOperation(
  operation: GroupOperation,
  { chromeTabs, groups }: BrowserSnapshot
): LogLine {
  const pick = (ids: number[]) =>
    chromeTabs.filter((tab) => ids.includes(tab.id!));
  const existing = (groupId: number | undefined) => {
    const group = groups.find((entry) => entry.id === groupId);
    const members = chromeTabs.filter((tab) => tab.groupId === groupId);
    return {
      exists: group !== undefined,
      members,
      name: group ? logExistingName(group, members) : {},
      place: group ? ` in ${windowName(group.windowId, members)}` : '',
    };
  };

  switch (operation.type) {
    case 'create': {
      const tabs = pick(operation.tabIds);
      return {
        message: `Create a group {name} in ${windowName(operation.windowId, tabs)} with ${plural(operation.tabIds.length, 'tab')}`,
        ...logGroupName(operation.title, tabs),
        tabs: tabs.map((tab) => logTab(tab)),
      };
    }
    case 'add': {
      const { name, place } = existing(operation.groupId);
      return {
        message: `Add tab ${operation.tabId} to group ${operation.groupId} {name}${place}`,
        ...name,
        tabs: pick([operation.tabId]).map((tab) => logTab(tab)),
      };
    }
    case 'ungroup': {
      const tabs = pick(operation.tabIds);
      const from = [...new Set(tabs.map((tab) => tab.groupId))].join(', ');
      return {
        message: `Take ${plural(tabs.length, 'tab')} out of group ${from}`,
        tabs: tabs.map((tab) => logTab(tab)),
      };
    }
    case 'update': {
      const { members, name, place } = existing(operation.groupId);
      const group = `group ${operation.groupId}`;
      const color = operation.color ? `color ${operation.color}` : '';
      return operation.title === undefined
        ? { message: `Give ${group} {name}${place} the ${color}`, ...name }
        : {
            message: `Name ${group}${place} {name}${color && ` and give it the ${color}`}`,
            ...logGroupName(operation.title, members),
          };
    }
    case 'forget': {
      const { exists, name, place } = existing(operation.groupId);
      return {
        message: exists
          ? `Remove group ${operation.groupId} {name}${place}: fewer than two of its tabs still belong together`
          : `Forget group ${operation.groupId}: it is no longer open`,
        ...name,
      };
    }
  }
}

function logDone(operation: GroupOperation, before: BrowserSnapshot): void {
  log('groups', () => {
    const line = describeOperation(operation, before);
    return { ...line, message: `Done: ${line.message}` };
  });
}

/** Logs the groups that Taber already had and still uses. */
function logReusedGroups(
  operations: GroupOperation[],
  { chromeTabs, groups }: BrowserSnapshot
): void {
  const forgotten = new Set(
    operations.map((entry) => entry.type === 'forget' && entry.groupId)
  );
  for (const { groupId } of groupMapping.getAllMappings()) {
    const group = groups.find((entry) => entry.id === groupId);
    if (!group || forgotten.has(groupId)) continue;
    log('groups', () => {
      const members = chromeTabs.filter((tab) => tab.groupId === groupId);
      return {
        message: `Reuse group ${groupId} {name} in ${windowName(group.windowId, members)}, which has ${plural(members.length, 'tab')}`,
        ...logExistingName(group, members),
      };
    });
  }
}

/** Taber must never move a tab to another window, so say so if one moved. */
async function logWindowChanges(before: chrome.tabs.Tab[]): Promise<void> {
  try {
    const windows = new Map(before.map((tab) => [tab.id, tab.windowId]));
    const moved = (await chrome.tabs.query({})).filter(
      (tab) => (windows.get(tab.id) ?? tab.windowId) !== tab.windowId
    );
    if (moved.length === 0) return;
    log(
      'tabs',
      () => ({
        message: `${plural(moved.length, 'tab')} changed window while Taber was changing groups`,
        tabs: moved.map((tab) =>
          logTab(tab, `was in window ${windows.get(tab.id)}`)
        ),
      }),
      'warning'
    );
  } catch (error) {
    reportError('Failed to check the windows of tabs', error);
  }
}

async function snapshotState(): Promise<BrowserSnapshot> {
  const chromeTabs = await chrome.tabs.query({});
  const tabs: TabSnapshot[] = [];
  for (const tab of chromeTabs) {
    if (tab.id === undefined) continue;
    tabs.push({
      id: tab.id,
      windowId: tab.windowId,
      groupId: tab.groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE,
      pinned: Boolean(tab.pinned),
    });
  }

  const groups: GroupSnapshot[] = [];
  if (chrome.tabGroups?.query) {
    try {
      const chromeGroups = await chrome.tabGroups.query({});
      for (const group of chromeGroups) {
        groups.push({
          id: group.id,
          title: group.title || '',
          color: group.color,
          windowId: group.windowId,
        });
      }
    } catch (error) {
      reportError('Error querying tab groups', error);
    }
  }

  // Tests may mock tabs without tabGroups.query; reconstruct from tabs.
  if (groups.length === 0) {
    const seen = new Set<number>();
    for (const tab of tabs) {
      if (
        tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE &&
        !seen.has(tab.groupId)
      ) {
        seen.add(tab.groupId);
        try {
          const group = await chrome.tabGroups.get(tab.groupId);
          groups.push({
            id: group.id,
            title: group.title || '',
            color: group.color,
            windowId: group.windowId,
          });
        } catch {
          groups.push({
            id: tab.groupId,
            title: '',
            color: 'grey',
            windowId: tab.windowId,
          });
        }
      }
    }
  }

  for (const tab of [...tabs, ...chromeTabs]) {
    if (tab.id !== undefined) tab.id = currentTabId(tab.id);
  }
  return { chromeTabs, tabs, groups };
}

/**
 * Groups tabs that are all still in the given window, and throws otherwise.
 * The browser would move tabs to the group's window, and it puts a new group
 * in the focused window unless told which one.
 */
export async function groupInWindow(
  tabIds: number[],
  windowId: number,
  groupId?: number
): Promise<number> {
  const inWindow = new Set(
    (await chrome.tabs.query({ windowId })).map((tab) => currentTabId(tab.id!))
  );
  if (!tabIds.every((tabId) => inWindow.has(currentTabId(tabId)))) {
    throw new Error(`Not every tab is still in window ${windowId}`);
  }
  const group = (options: Omit<chrome.tabs.GroupOptions, 'tabIds'>) =>
    withCurrentTabIds(tabIds, (ids) =>
      chrome.tabs.group({ ...options, tabIds: ids })
    );
  const createProperties = { windowId };
  if (groupId === undefined) {
    return group({ createProperties });
  }
  try {
    return await group({ groupId });
  } catch (error) {
    log(
      'browser',
      () =>
        `The browser refused to add tabs to group ${groupId} in window ${windowId}, so Taber tries again with the window: ${errorText(error)}`,
      'warning'
    );
    // Firefox refuses to add private tabs while a normal window is in front,
    // and the other way around, unless it is told which window the group is in.
    // Chrome never accepts both options, so there this fails again.
    try {
      return await group({ groupId, createProperties });
    } catch {
      throw error;
    }
  }
}

/**
 * Adds tabs to a group in one call. If that fails, for example because one tab
 * has moved to another window, adds the tabs that still can be added.
 */
async function groupTabsIntoExisting(
  groupId: number,
  tabIds: number[],
  before: BrowserSnapshot
): Promise<void> {
  const add = async (ids: number[]) => {
    const { windowId } = await chrome.tabGroups.get(groupId);
    await groupInWindow(ids, windowId, groupId);
    for (const tabId of ids) logDone({ type: 'add', groupId, tabId }, before);
  };
  try {
    await add(tabIds);
  } catch (error) {
    console.warn('Could not add all tabs at once, adding one by one:', error);
    log(
      'browser',
      () =>
        `Could not add ${plural(tabIds.length, 'tab')} to group ${groupId} at once, so Taber adds them one by one: ${errorText(error)}`,
      'warning'
    );
    for (const tabId of tabIds) {
      try {
        await add([tabId]);
      } catch (singleError) {
        console.error(
          'Failed to add tab to group:',
          tabId,
          groupId,
          singleError
        );
        log(
          'browser',
          () =>
            `Failed to add tab ${tabId} to group ${groupId}: ${errorText(singleError)}`,
          'error'
        );
      }
    }
  }
}

async function executeOperations(
  operations: GroupOperation[],
  before: BrowserSnapshot
): Promise<void> {
  const pendingAdds = new Map<number, number[]>();

  const flushAdds = async () => {
    for (const [groupId, tabIds] of pendingAdds.entries()) {
      await groupTabsIntoExisting(groupId, tabIds, before);
    }
    pendingAdds.clear();
  };

  for (const operation of operations) {
    try {
      if (operation.type === 'ungroup') {
        await flushAdds();
        if (operation.tabIds.length > 0) {
          await withCurrentTabIds(operation.tabIds, (ids) =>
            chrome.tabs.ungroup(ids)
          );
          logDone(operation, before);
        }
      } else if (operation.type === 'add') {
        const list = pendingAdds.get(operation.groupId) ?? [];
        list.push(operation.tabId);
        pendingAdds.set(operation.groupId, list);
      } else if (operation.type === 'create') {
        await flushAdds();
        const groupId = await groupInWindow(
          operation.tabIds,
          operation.windowId
        );
        await chrome.tabGroups.update(groupId, {
          title: operation.title,
          color: operation.color,
        });
        groupMapping.set(operation.clusterId, groupId);
        log('groups', () => {
          const line = describeOperation(operation, before);
          return {
            ...line,
            message: `Done: ${line.message}. It is group ${groupId}`,
          };
        });
        lastAppliedStyles.set(groupId, {
          title: operation.title,
          color: operation.color,
        });
      } else if (operation.type === 'update') {
        await flushAdds();
        const update: chrome.tabGroups.UpdateProperties = {};
        if (operation.title !== undefined) update.title = operation.title;
        if (operation.color !== undefined) update.color = operation.color;
        if (Object.keys(update).length > 0) {
          await chrome.tabGroups.update(operation.groupId, update);
          const previous = lastAppliedStyles.get(operation.groupId);
          lastAppliedStyles.set(operation.groupId, {
            title: operation.title ?? previous?.title ?? '',
            color: operation.color ?? previous?.color ?? 'grey',
          });
          logDone(operation, before);
        }
      } else if (operation.type === 'forget') {
        await flushAdds();
        groupMapping.deleteByClusterId(operation.clusterId);
        if (operation.groupId !== undefined) {
          lastAppliedStyles.delete(operation.groupId);
        }
        logDone(operation, before);
      }
    } catch (error) {
      console.error('Error executing group operation:', operation, error);
      log(
        'browser',
        () => {
          const line = describeOperation(operation, before);
          return {
            ...line,
            message: `Failed: ${line.message}. ${errorText(error)}`,
          };
        },
        'error'
      );
    }
  }
  await flushAdds();
}

/** Works out the changes for these clusters without making any. */
export async function planGroups(
  clusters: Cluster[],
  manualAdditions: Map<number, number>,
  manualRemovals: Set<number>
): Promise<{ operations: GroupOperation[]; before: BrowserSnapshot }> {
  const before = await snapshotState();
  const operations = planGroupOperations({
    clusters: clusters.map((cluster) => ({
      ...cluster,
      tabIds: cluster.tabIds.map(currentTabId),
    })),
    tabs: before.tabs,
    groups: before.groups,
    mappings: groupMapping.getAllMappings(),
    lastApplied: getLastAppliedStyles(),
    manualAdditions,
    manualRemovals,
  });
  return { operations, before };
}

/**
 * Applies clusters to Chrome tab groups.
 * Touches only groups this extension created. Never moves tabs across windows
 * or unpins them, and never overwrites a title or colour the user changed.
 */
export async function applyGroups(
  clusters: Cluster[],
  manualGroupAdditions?: Map<number, number>,
  manualGroupRemovals?: Map<number, string> | Set<number>
): Promise<void> {
  const removals =
    manualGroupRemovals instanceof Set
      ? manualGroupRemovals
      : new Set(manualGroupRemovals ? manualGroupRemovals.keys() : []);

  const { operations, before } = await planGroups(
    clusters,
    manualGroupAdditions || new Map(),
    removals
  );
  if (isDeveloperModeOn()) logReusedGroups(operations, before);
  await executeOperations(operations, before);
  if (isDeveloperModeOn() && operations.length > 0) {
    await logWindowChanges(before.chromeTabs);
  }
  await cleanupStaleMappings();
}

async function cleanupStaleMappings(): Promise<void> {
  const mappings = groupMapping.getAllMappings();
  if (mappings.length === 0) {
    return;
  }
  let liveGroupIds: Set<number>;
  try {
    const groups = await chrome.tabGroups.query({});
    liveGroupIds = new Set(groups.map((group) => group.id));
  } catch (error) {
    console.warn(
      'Skipping stale mapping cleanup; tabGroups.query failed:',
      error
    );
    log(
      'browser',
      () => `Could not list the groups: ${errorText(error)}`,
      'warning'
    );
    return;
  }
  for (const { groupId } of mappings) {
    if (!liveGroupIds.has(groupId)) {
      log(
        'groups',
        () => `Forgot group ${groupId}: it is no longer open`,
        'warning'
      );
      groupMapping.deleteByGroupId(groupId);
      lastAppliedStyles.delete(groupId);
    }
  }
}

/**
 * Takes tabs out of groups this extension created and forgets those groups.
 * Leaves groups Taber did not create. Does not record the result as a user
 * removal.
 */
async function ungroupManagedTabs(): Promise<number> {
  const managed = getManagedGroupIds();
  const tabs = await chrome.tabs.query({});
  const groupedTabIds = tabs
    .filter(
      (tab) =>
        tab.groupId !== undefined &&
        tab.groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE &&
        managed.has(tab.groupId) &&
        tab.id !== undefined
    )
    .map((tab) => tab.id!);

  if (groupedTabIds.length > 0) {
    await chrome.tabs.ungroup(groupedTabIds);
    console.log(`Ungrouped ${groupedTabIds.length} tabs`);
  }

  groupMapping.clear();
  lastAppliedStyles.clear();
  return groupedTabIds.length;
}

/**
 * Ungroups tabs in groups this extension created.
 * Leaves groups Taber did not create. Does not record the result as a user
 * removal.
 */
export async function ungroupAll(): Promise<void> {
  const count = await ungroupManagedTabs();
  log(
    'groups',
    () => `Ungroup all: took ${plural(count, 'tab')} out of Taber's groups`
  );
}

/**
 * Releases Taber's claim on its groups by taking those tabs out, so a later
 * grouping run can group them again. Leaves groups the user made.
 */
export async function releaseManagedGroups(): Promise<void> {
  const count = await ungroupManagedTabs();
  log(
    'groups',
    () =>
      `Reset session: took ${plural(count, 'tab')} out of Taber's groups so they can be grouped again`
  );
}

export function getGroupMapping(): Array<{
  clusterId: string;
  groupId: number;
}> {
  return groupMapping.getAllMappings();
}

export function clearGroupMapping(): void {
  groupMapping.clear();
  lastAppliedStyles.clear();
}

export function loadGroupMapping(records: GroupMappingRecord[]): void {
  groupMapping.load(records);
}

/**
 * Rebuilds the clusters of private groups that are still open. They are never
 * saved to disk, so a restarted worker has to read them from the browser.
 */
export async function readPrivateClusters(): Promise<Cluster[]> {
  const mappings = groupMapping.getAllMappings();
  if (mappings.length === 0) {
    return [];
  }
  const privateTabs = (await chrome.tabs.query({})).filter(
    (tab) => tab.incognito && tab.id !== undefined
  );
  const now = Date.now();
  const clusters: Cluster[] = [];
  for (const { clusterId, groupId } of mappings) {
    const members = privateTabs.filter((tab) => tab.groupId === groupId);
    if (members.length === 0) {
      continue;
    }
    const style = lastAppliedStyles.get(groupId);
    let title = style?.title ?? '';
    let color = style?.color ?? 'grey';
    let userNamed = false;
    let userColored = false;
    try {
      const group = await chrome.tabGroups.get(groupId);
      title = group.title || title;
      color = group.color || color;
      userNamed = Boolean(style && (group.title || '') !== style.title);
      userColored = Boolean(style && group.color !== style.color);
    } catch {
      // The group closed while the worker was starting.
    }
    clusters.push({
      id: clusterId,
      tabIds: members.map((tab) => tab.id!),
      name: title,
      color,
      createdAt: now,
      updatedAt: now,
      windowId: members[0].windowId,
      userNamed: userNamed || undefined,
      userColored: userColored || undefined,
      incognito: true,
    });
  }
  return clusters;
}

export function getLastAppliedStyles(): Record<string, AppliedGroupStyle> {
  return Object.fromEntries(
    Array.from(lastAppliedStyles.entries()).map(([groupId, style]) => [
      String(groupId),
      style,
    ])
  );
}

export function rememberAppliedColor(
  groupId: number,
  color: chrome.tabGroups.ColorEnum,
  title?: string
): void {
  const previous = lastAppliedStyles.get(groupId);
  lastAppliedStyles.set(groupId, {
    title: title ?? previous?.title ?? '',
    color,
  });
}

export function loadLastAppliedStyles(
  styles: Record<string, AppliedGroupStyle>
): void {
  lastAppliedStyles.clear();
  for (const [groupId, style] of Object.entries(styles || {})) {
    lastAppliedStyles.set(Number(groupId), style);
  }
}

export function getManagedGroupIds(): Set<number> {
  return new Set(
    groupMapping.getAllMappings().map((mapping) => mapping.groupId)
  );
}

export function isManagedGroup(groupId: number): boolean {
  return groupMapping.getClusterId(groupId) !== undefined;
}
