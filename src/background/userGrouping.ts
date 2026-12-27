// Lasting grouping choices: tabs the user put together, and tabs the user
// moved. Session memory still holds live tab ids. Local storage holds the
// addresses of those tabs so a restart can restore the same choices.
import { isPrivate, reportError } from './developerLog';
import { pairKey } from './similarity';
import type { GroupMappingRecord } from './storage';

export const USER_GROUPING_KEY = 'userGrouping';

export interface DragInRecord {
  url: string;
  clusterId: string;
}

export interface UserGrouping {
  /** Address pairs the user put in the same group. Each pair is sorted. */
  mustLink: Array<[string, string]>;
  draggedIn: DragInRecord[];
  draggedOut: string[];
}

export const EMPTY_USER_GROUPING: UserGrouping = {
  mustLink: [],
  draggedIn: [],
  draggedOut: [],
};

const pairOf = (a: string, b: string): [string, string] =>
  a < b ? [a, b] : [b, a];

const pairId = ([a, b]: [string, string]) => `${a}\n${b}`;

function uniquePairs(pairs: Array<[string, string]>): Array<[string, string]> {
  const seen = new Set<string>();
  const next: Array<[string, string]> = [];
  for (const pair of pairs) {
    if (!pair[0] || !pair[1] || pair[0] === pair[1]) continue;
    const sorted = pairOf(pair[0], pair[1]);
    const id = pairId(sorted);
    if (seen.has(id)) continue;
    seen.add(id);
    next.push(sorted);
  }
  return next;
}

function uniqueUrls(urls: string[]): string[] {
  return [...new Set(urls.filter(Boolean))];
}

function normalize(stored: unknown): UserGrouping {
  if (!stored || typeof stored !== 'object') {
    return { mustLink: [], draggedIn: [], draggedOut: [] };
  }
  const value = stored as Partial<UserGrouping>;
  const mustLink = Array.isArray(value.mustLink)
    ? uniquePairs(
        value.mustLink.filter(
          (pair): pair is [string, string] =>
            Array.isArray(pair) &&
            typeof pair[0] === 'string' &&
            typeof pair[1] === 'string'
        )
      )
    : [];
  const draggedIn = Array.isArray(value.draggedIn)
    ? value.draggedIn.filter(
        (entry): entry is DragInRecord =>
          Boolean(entry) &&
          typeof entry.url === 'string' &&
          entry.url.length > 0 &&
          typeof entry.clusterId === 'string' &&
          entry.clusterId.length > 0
      )
    : [];
  const draggedOut = Array.isArray(value.draggedOut)
    ? uniqueUrls(value.draggedOut.filter((url) => typeof url === 'string'))
    : [];
  return { mustLink, draggedIn, draggedOut };
}

export async function loadUserGrouping(): Promise<UserGrouping> {
  try {
    const result = await chrome.storage.local.get([USER_GROUPING_KEY]);
    return normalize(result[USER_GROUPING_KEY]);
  } catch (error) {
    reportError('Failed to load grouping choices', error);
    return {
      mustLink: [],
      draggedIn: [],
      draggedOut: [],
    };
  }
}

export async function saveUserGrouping(state: UserGrouping): Promise<void> {
  try {
    await chrome.storage.local.set({
      [USER_GROUPING_KEY]: normalize(state),
    });
  } catch (error) {
    reportError('Failed to save grouping choices', error);
  }
}

export async function clearUserGrouping(): Promise<void> {
  try {
    await chrome.storage.local.remove([USER_GROUPING_KEY]);
  } catch (error) {
    reportError('Failed to clear grouping choices', error);
  }
}

export function addMustLink(
  state: UserGrouping,
  url: string,
  others: string[]
): UserGrouping {
  return {
    ...state,
    mustLink: uniquePairs([
      ...state.mustLink,
      ...others.map((other) => pairOf(url, other)),
    ]),
    draggedOut: state.draggedOut.filter((entry) => entry !== url),
  };
}

export function dropMustLink(state: UserGrouping, url: string): UserGrouping {
  return {
    ...state,
    mustLink: state.mustLink.filter(([a, b]) => a !== url && b !== url),
  };
}

export function recordDragIn(
  state: UserGrouping,
  url: string,
  clusterId: string
): UserGrouping {
  return {
    ...state,
    draggedIn: [
      ...state.draggedIn.filter((entry) => entry.url !== url),
      { url, clusterId },
    ],
    draggedOut: state.draggedOut.filter((entry) => entry !== url),
  };
}

export function recordDragOut(state: UserGrouping, url: string): UserGrouping {
  return {
    ...dropMustLink(state, url),
    draggedIn: state.draggedIn.filter((entry) => entry.url !== url),
    draggedOut: uniqueUrls([...state.draggedOut, url]),
  };
}

export function clearDragOut(state: UserGrouping): UserGrouping {
  return { ...state, draggedOut: [] };
}

/** Pair keys for open tabs whose addresses match a stored must-link rule. */
export function mustLinkPairsForTabs(
  tabs: Array<{ id: number; url?: string; windowId: number }>,
  rules: Array<[string, string]>
): Set<string> {
  const pairs = new Set<string>();
  if (rules.length === 0) return pairs;
  const byUrl = new Map<string, typeof tabs>();
  for (const tab of tabs) {
    if (!tab.url) continue;
    const list = byUrl.get(tab.url) ?? [];
    list.push(tab);
    byUrl.set(tab.url, list);
  }
  for (const [urlA, urlB] of rules) {
    for (const tabA of byUrl.get(urlA) ?? []) {
      for (const tabB of byUrl.get(urlB) ?? []) {
        if (tabA.id === tabB.id || tabA.windowId !== tabB.windowId) continue;
        pairs.add(pairKey(tabA.id, tabB.id));
      }
    }
  }
  return pairs;
}

export function restoreDragDecisions(
  tabs: chrome.tabs.Tab[],
  state: UserGrouping,
  mappings: GroupMappingRecord[],
  additions: Map<number, number>,
  removals: Set<number>
): void {
  const groupByCluster = new Map(
    mappings.map((mapping) => [mapping.clusterId, mapping.groupId])
  );
  const draggedOut = new Set(state.draggedOut);
  const draggedIn = new Map(
    state.draggedIn.map((entry) => [entry.url, entry.clusterId])
  );
  for (const tab of tabs) {
    if (tab.id === undefined || isPrivate(tab) || !tab.url) continue;
    if (draggedOut.has(tab.url)) {
      removals.add(tab.id);
      additions.delete(tab.id);
      continue;
    }
    const clusterId = draggedIn.get(tab.url);
    if (!clusterId) continue;
    const groupId = groupByCluster.get(clusterId);
    if (groupId === undefined) continue;
    additions.set(tab.id, groupId);
    removals.delete(tab.id);
  }
}

export function lastingUrlsFromTabs(
  tabs: Array<{ url?: string; incognito?: boolean }>
): string[] {
  return uniqueUrls(
    tabs
      .filter((tab) => !isPrivate(tab) && Boolean(tab.url))
      .map((tab) => tab.url!)
  );
}
