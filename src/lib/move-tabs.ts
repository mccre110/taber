// Moves tabs and groups the way a drag in the browser does. Taber's
// background worker already records those group changes as the user's.

const NONE = -1;

export type TabDrop =
  | { kind: 'before-tab'; tabId: number }
  | { kind: 'after-tab'; tabId: number }
  | { kind: 'into-group'; groupId: number }
  | { kind: 'out'; windowId?: number };

export type GroupDrop =
  | { kind: 'before-group'; groupId: number }
  | { kind: 'after-group'; groupId: number };

export interface MoveSlot {
  id: number;
  windowId: number;
  groupId: number;
  index: number;
  pinned: boolean;
  incognito: boolean;
}

const none = () =>
  typeof chrome !== 'undefined' && chrome.tabGroups?.TAB_GROUP_ID_NONE != null
    ? chrome.tabGroups.TAB_GROUP_ID_NONE
    : NONE;

export function isLoose(groupId: number | undefined): boolean {
  return groupId === undefined || groupId === none();
}

function byIndex(a: MoveSlot, b: MoveSlot): number {
  return a.index - b.index;
}

function windowTabs(tabs: MoveSlot[], windowId: number): MoveSlot[] {
  return tabs.filter((tab) => tab.windowId === windowId).sort(byIndex);
}

function groupMembers(tabs: MoveSlot[], groupId: number): MoveSlot[] {
  return tabs.filter((tab) => tab.groupId === groupId).sort(byIndex);
}

/** Destination index for chrome.tabs.move after the tab has left its old slot. */
export function moveIndex(
  fromIndex: number,
  toIndex: number,
  sameWindow: boolean
): number {
  if (!sameWindow) return toIndex;
  return fromIndex < toIndex ? toIndex - 1 : toIndex;
}

async function groupTab(
  tabId: number,
  groupId: number,
  windowId: number
): Promise<void> {
  try {
    await chrome.tabs.group({ tabIds: tabId, groupId });
  } catch {
    // Firefox refuses to add private tabs unless it is told the window.
    await chrome.tabs.group({
      tabIds: tabId,
      groupId,
      createProperties: { windowId },
    });
  }
}

async function liveTabs(): Promise<MoveSlot[]> {
  const tabs = await chrome.tabs.query({});
  return tabs
    .filter((tab) => tab.id !== undefined)
    .map((tab) => ({
      id: tab.id!,
      windowId: tab.windowId,
      groupId: tab.groupId ?? none(),
      index: tab.index,
      pinned: Boolean(tab.pinned),
      incognito: Boolean(tab.incognito),
    }));
}

async function resolveTabDrop(
  tab: MoveSlot,
  drop: TabDrop,
  tabs: MoveSlot[]
): Promise<{
  windowId: number;
  groupId: number;
  index: number;
  incognito: boolean;
} | null> {
  if (drop.kind === 'before-tab' || drop.kind === 'after-tab') {
    const anchor = tabs.find((candidate) => candidate.id === drop.tabId);
    if (!anchor || anchor.id === tab.id || anchor.pinned) return null;
    const index = drop.kind === 'before-tab' ? anchor.index : anchor.index + 1;
    return {
      windowId: anchor.windowId,
      groupId: anchor.groupId,
      index,
      incognito: anchor.incognito,
    };
  }
  if (drop.kind === 'into-group') {
    const members = groupMembers(tabs, drop.groupId);
    if (members.length === 0) return null;
    const last = members[members.length - 1];
    return {
      windowId: last.windowId,
      groupId: drop.groupId,
      index: last.id === tab.id ? last.index : last.index + 1,
      incognito: last.incognito,
    };
  }
  const windowId = drop.windowId ?? tab.windowId;
  const loose = windowTabs(tabs, windowId).filter(
    (candidate) => isLoose(candidate.groupId) && !candidate.pinned
  );
  const last = loose[loose.length - 1];
  const windowSample = windowTabs(tabs, windowId)[0] ?? tab;
  return {
    windowId,
    groupId: none(),
    index: last
      ? last.index + (last.id === tab.id ? 0 : 1)
      : windowSample.index,
    incognito: windowSample.incognito,
  };
}

/**
 * Puts a tab where the drop asks, using the same browser calls as a drag in
 * the tab strip. Group changes reach the background through tabs.onUpdated.
 */
export async function applyTabDrop(
  tabId: number,
  drop: TabDrop
): Promise<void> {
  const tabs = await liveTabs();
  const tab = tabs.find((candidate) => candidate.id === tabId);
  if (!tab || tab.pinned) return;

  const dest = await resolveTabDrop(tab, drop, tabs);
  if (!dest) return;
  if (tab.incognito !== dest.incognito) return;

  if (tab.windowId !== dest.windowId) {
    await chrome.tabs.move(tabId, { windowId: dest.windowId, index: -1 });
  }

  let current = (await liveTabs()).find((candidate) => candidate.id === tabId);
  if (!current) return;

  if (isLoose(dest.groupId)) {
    if (!isLoose(current.groupId)) await chrome.tabs.ungroup(tabId);
  } else if (current.groupId !== dest.groupId) {
    await groupTab(tabId, dest.groupId, dest.windowId);
  }

  const afterGroup = await liveTabs();
  current = afterGroup.find((candidate) => candidate.id === tabId);
  if (!current) return;

  const refreshed = await resolveTabDrop(current, drop, afterGroup);
  if (!refreshed) return;
  const index = moveIndex(
    current.index,
    refreshed.index,
    current.windowId === refreshed.windowId
  );
  if (current.index !== index) {
    await chrome.tabs.move(tabId, { index });
  }
}

/** Moves a whole group to sit before or after another group in its window. */
export async function applyGroupDrop(
  groupId: number,
  drop: GroupDrop
): Promise<void> {
  const [group, target] = await Promise.all([
    chrome.tabGroups.get(groupId),
    chrome.tabGroups.get(drop.groupId),
  ]);
  if (group.id === target.id) return;

  const tabs = await liveTabs();
  const sample = tabs.find((tab) => tab.groupId === groupId);
  const targetSample = tabs.find((tab) => tab.groupId === drop.groupId);
  if (!sample || !targetSample) return;
  if (sample.incognito !== targetSample.incognito) return;

  if (group.windowId !== target.windowId) {
    await chrome.tabGroups.move(groupId, {
      windowId: target.windowId,
      index: -1,
    });
  }

  const after = await liveTabs();
  const members = groupMembers(after, groupId);
  const targetMembers = groupMembers(after, drop.groupId);
  if (members.length === 0 || targetMembers.length === 0) return;

  const first = members[0].index;
  const targetIndex =
    drop.kind === 'before-group'
      ? targetMembers[0].index
      : targetMembers[targetMembers.length - 1].index + 1;
  const index =
    first < targetIndex ? targetIndex - members.length : targetIndex;
  await chrome.tabGroups.move(groupId, { index });
}

function orderedSlots(tabs: MoveSlot[], windowId: number): MoveSlot[] {
  return windowTabs(tabs, windowId).filter((tab) => !tab.pinned);
}

/** Next keyboard step for a tab: reorder, join a neighbour group, or leave. */
export function keyboardTabDrop(
  tabs: MoveSlot[],
  tabId: number,
  direction: -1 | 1
): TabDrop | null {
  const tab = tabs.find((candidate) => candidate.id === tabId);
  if (!tab || tab.pinned) return null;
  const slots = orderedSlots(tabs, tab.windowId);
  const at = slots.findIndex((candidate) => candidate.id === tabId);
  if (at < 0) return null;

  const neighbour = slots[at + direction];
  if (!neighbour) {
    if (direction === 1 && !isLoose(tab.groupId)) {
      return { kind: 'out', windowId: tab.windowId };
    }
    return null;
  }
  return direction === -1
    ? { kind: 'before-tab', tabId: neighbour.id }
    : { kind: 'after-tab', tabId: neighbour.id };
}

export function keyboardTabOut(
  tabs: MoveSlot[],
  tabId: number
): TabDrop | null {
  const tab = tabs.find((candidate) => candidate.id === tabId);
  if (!tab || tab.pinned || isLoose(tab.groupId)) return null;
  return { kind: 'out', windowId: tab.windowId };
}

export function keyboardGroupDrop(
  tabs: MoveSlot[],
  groupIds: number[],
  groupId: number,
  direction: -1 | 1
): GroupDrop | null {
  const members = groupMembers(tabs, groupId);
  if (members.length === 0) return null;
  const windowId = members[0].windowId;
  const ordered = groupIds
    .map((id) => {
      const groupTabs = groupMembers(tabs, id).filter(
        (tab) => tab.windowId === windowId
      );
      return groupTabs.length > 0
        ? { id, index: groupTabs[0].index }
        : undefined;
    })
    .filter((group): group is { id: number; index: number } => Boolean(group))
    .sort((a, b) => a.index - b.index);
  const at = ordered.findIndex((group) => group.id === groupId);
  const neighbour = ordered[at + direction];
  if (!neighbour) return null;
  return direction === -1
    ? { kind: 'before-group', groupId: neighbour.id }
    : { kind: 'after-group', groupId: neighbour.id };
}

export function slotsFromTabs(tabs: chrome.tabs.Tab[]): MoveSlot[] {
  return tabs
    .filter((tab) => tab.id !== undefined)
    .map((tab) => ({
      id: tab.id!,
      windowId: tab.windowId,
      groupId: tab.groupId ?? none(),
      index: tab.index,
      pinned: Boolean(tab.pinned),
      incognito: Boolean(tab.incognito),
    }));
}
