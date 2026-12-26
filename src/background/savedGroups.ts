// Keeps closed tab groups so they can be reopened from the new tab page.
// Chrome saves closed groups too, but gives extensions no way to reach them.
import {
  SAVED_GROUPS_KEY,
  readSavedGroups,
  type SavedGroup,
  type SavedTab,
} from '../lib/saved-groups';
import { isNewTabUrl } from '../lib/tabs';
import { errorText, log, reportError } from './developerLog';
import { currentTabId, withCurrentTabIds } from './tabIds';
import { groupInWindow } from './groupManager';

const OPEN_GROUPS_KEY = 'openGroups';
const REFRESH_DELAY_MS = 500;
const CLOSE_SETTLE_MS = 300;
/** Groups the user minimized are never dropped, only automatic copies. */
export const AUTO_LIMIT = 20;

interface OpenGroup {
  title: string;
  color: chrome.tabGroups.ColorEnum;
  tabIds: number[];
  tabs: SavedTab[];
}
type OpenGroups = Record<string, OpenGroup>;

// Every read-then-write below runs alone, so none overwrites another's result.
let queue: Promise<unknown> = Promise.resolve();
function runAlone<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work);
  queue = result.catch(() => {});
  return result;
}

async function writeSavedGroups(groups: SavedGroup[]): Promise<void> {
  await chrome.storage.local.set({ [SAVED_GROUPS_KEY]: groups });
}

async function readOpenGroups(): Promise<OpenGroups> {
  const result = await chrome.storage.session.get([OPEN_GROUPS_KEY]);
  return (result[OPEN_GROUPS_KEY] as OpenGroups | undefined) ?? {};
}

async function writeOpenGroups(groups: OpenGroups): Promise<void> {
  await chrome.storage.session.set({ [OPEN_GROUPS_KEY]: groups });
}

function openGroupsEqual(a: OpenGroups, b: OpenGroups): boolean {
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every((key, index) => {
    if (key !== keysB[index]) {
      return false;
    }
    const left = a[key];
    const right = b[key];
    return (
      left.title === right.title &&
      left.color === right.color &&
      left.tabIds.length === right.tabIds.length &&
      left.tabIds.every((id, i) => id === right.tabIds[i]) &&
      sameTabs(left.tabs, right.tabs) &&
      left.tabs.every((tab, i) => tab.title === right.tabs[i].title)
    );
  });
}

function toSavedTabs(tabs: chrome.tabs.Tab[]): SavedTab[] {
  return tabs
    .map((tab) => ({ url: tab.pendingUrl || tab.url || '', title: tab.title }))
    .filter(({ url }) => !isNewTabUrl(url))
    .map(({ url, title }) => ({ url, title: title || url }));
}

const sameTabs = (a: SavedTab[], b: SavedTab[]) =>
  a.length === b.length && a.every((tab, index) => tab.url === b[index].url);

/** Puts a group first, in place of an older copy with the same tabs. */
export function addSavedGroup(
  saved: SavedGroup[],
  group: SavedGroup
): SavedGroup[] {
  const others = saved.filter(
    (other) => other.title !== group.title || !sameTabs(other.tabs, group.tabs)
  );
  let automatic = 0;
  return [group, ...others].filter(
    (entry) => !entry.auto || ++automatic <= AUTO_LIMIT
  );
}

/** Records what is open now, and drops saved groups that are open again. */
async function refreshOpenGroups(): Promise<void> {
  const [tabs, groups] = await Promise.all([
    chrome.tabs.query({}),
    chrome.tabGroups.query({}),
  ]);
  const open: OpenGroups = {};
  for (const group of groups) {
    const members = tabs.filter(
      (tab) => tab.groupId === group.id && !tab.incognito
    );
    if (members.length === 0) continue;
    open[group.id] = {
      title: group.title ?? '',
      color: group.color,
      tabIds: members.map((tab) => tab.id!),
      tabs: toSavedTabs(members),
    };
  }
  const previousOpen = await readOpenGroups();
  if (!openGroupsEqual(previousOpen, open)) {
    await writeOpenGroups(open);
  }

  const saved = await readSavedGroups();
  const stillClosed = saved.filter(
    (entry) =>
      !Object.values(open).some(
        (group) =>
          group.title === entry.title &&
          entry.tabs.every(({ url }) =>
            group.tabs.some((tab) => tab.url === url)
          )
      )
  );
  if (stillClosed.length < saved.length) await writeSavedGroups(stillClosed);
}

/** Keeps a group whose tabs were closed in Chrome, but not one ungrouped. */
async function captureClosedGroup(groupId: number): Promise<void> {
  const { [groupId]: closed, ...rest } = await readOpenGroups();
  if (!closed) return;
  await new Promise((resolve) => setTimeout(resolve, CLOSE_SETTLE_MS));

  const liveIds = new Set((await chrome.tabs.query({})).map((tab) => tab.id));
  await writeOpenGroups(rest);
  // A lone last tab is found in recently closed, so it needs no saved group.
  if (
    closed.tabs.length < 2 ||
    closed.tabIds.some((id) => liveIds.has(currentTabId(id)))
  ) {
    return;
  }
  await writeSavedGroups(
    addSavedGroup(await readSavedGroups(), {
      id: crypto.randomUUID(),
      title: closed.title,
      color: closed.color,
      tabs: closed.tabs,
      savedAt: Date.now(),
      auto: true,
    })
  );
}

export function minimizeGroup(groupId: number): Promise<void> {
  return runAlone(async () => {
    const group = await chrome.tabGroups.get(groupId);
    const members = await chrome.tabs.query({ groupId });
    if (members.some((tab) => tab.incognito)) {
      throw new Error('Groups in private windows are not saved');
    }
    const tabs = toSavedTabs(members);
    if (tabs.length === 0) throw new Error('The group has no tabs to save');

    // Save first: if closing fails, nothing is lost.
    await writeSavedGroups(
      addSavedGroup(await readSavedGroups(), {
        id: crypto.randomUUID(),
        title: group.title ?? '',
        color: group.color,
        tabs,
        savedAt: Date.now(),
      })
    );
    const { [groupId]: _minimized, ...rest } = await readOpenGroups();
    await writeOpenGroups(rest);

    const tabIds = members.map((tab) => tab.id!);
    // Chrome saves its own copy of a group closed with its tabs. Ungrouping
    // first avoids a new copy there each time a group is minimized.
    await withCurrentTabIds(tabIds, (ids) => chrome.tabs.ungroup(ids));
    await withCurrentTabIds(tabIds, (ids) => chrome.tabs.remove(ids));
  });
}

export function restoreGroup(id: string, windowId?: number): Promise<void> {
  return runAlone(async () => {
    const group = (await readSavedGroups()).find((entry) => entry.id === id);
    if (!group) throw new Error('The group is no longer saved');

    const tabIds: number[] = [];
    const failed: SavedTab[] = [];
    for (const tab of group.tabs) {
      try {
        const created = await chrome.tabs.create({
          url: tab.url,
          windowId,
          active: false,
        });
        tabIds.push(created.id!);
        // Without a given window, the rest follow the first tab, not the focus.
        windowId ??= created.windowId;
      } catch (error) {
        console.error('Failed to reopen tab:', tab.url, error);
        log(
          'browser',
          () => `Failed to reopen a saved tab: ${errorText(error)}`,
          'error'
        );
        failed.push(tab);
      }
    }
    if (tabIds.length === 0) throw new Error('No tab could be reopened');

    const groupId = await groupInWindow(tabIds, windowId!);
    await chrome.tabGroups.update(groupId, {
      title: group.title,
      color: group.color,
    });

    // Tabs that Chrome refused to open stay saved.
    const saved = await readSavedGroups();
    await writeSavedGroups(
      failed.length > 0
        ? saved.map((entry) =>
            entry.id === id ? { ...entry, tabs: failed } : entry
          )
        : saved.filter((entry) => entry.id !== id)
    );
  });
}

export function forgetSavedGroup(id: string): Promise<void> {
  return runAlone(async () => {
    const saved = await readSavedGroups();
    await writeSavedGroups(saved.filter((entry) => entry.id !== id));
  });
}

/** Watches open groups so that one closed in Chrome can still be saved. */
export function watchOpenGroups(): void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    timer = undefined;
    runAlone(refreshOpenGroups).catch((error) =>
      reportError('Failed to record open groups', error)
    );
  };
  const schedule = () => {
    timer ??= setTimeout(refresh, REFRESH_DELAY_MS);
  };
  // Closing a group removes its tabs first. Wait for the burst to end, so the
  // record still holds all of them when the group itself is removed.
  const postpone = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, REFRESH_DELAY_MS);
  };

  chrome.tabs.onUpdated?.addListener((_tabId, change) => {
    if (change.url || change.title || change.groupId !== undefined) schedule();
  });
  chrome.tabs.onReplaced?.addListener(schedule);
  chrome.tabs.onRemoved?.addListener(postpone);
  chrome.tabGroups.onCreated?.addListener(schedule);
  chrome.tabGroups.onUpdated?.addListener(schedule);
  chrome.tabGroups.onRemoved?.addListener((group) => {
    runAlone(() => captureClosedGroup(group.id)).catch((error) =>
      reportError('Failed to save closed group', error)
    );
  });
  schedule();
}
