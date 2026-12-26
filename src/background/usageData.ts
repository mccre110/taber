// Counts how often the user corrects Taber's groups. Off unless the user turns
// it on, and then the totals stay in this browser: this file never sends them.
import { reportError } from './developerLog';
import { currentTabId, followTabIds } from './tabIds';
import {
  buildReport,
  groupsBucket,
  newTotals,
  tabsBucket,
  TUNING_VERSION,
  USAGE_PERIOD_MS,
  type UsageDataState,
  type UsageTotals,
} from '../lib/usage-data';
import { getGroupMapping, getLastAppliedStyles } from './groupManager';
import { DEFAULT_SETTINGS } from './storage';

/** Present only while usage data is on. */
export const USAGE_DATA_KEY = 'usageData';
/** Tab and group ids for this browser session, used to recognise corrections. */
export const USAGE_SESSION_KEY = 'usageDataSession';

const SETTLE_MS = 1000;
/** A tab opened from a grouped tab joins that group by itself. */
const NEW_TAB_MS = 2000;

interface UsageSession {
  /** Taber group of each tab, by tab id, as last seen. */
  members: Record<string, number>;
  renamedGroups: number[];
}

let totals: UsageTotals | null = null;
let session: UsageSession = { members: {}, renamedGroups: [] };

let markLoaded: () => void;
let isLoaded = false;
const loaded = new Promise<void>((resolve) => {
  markLoaded = resolve;
});

/** Where each tab went in the current burst of events, by tab id. */
const moved = new Map<number, { groupId: number; isNewTab: boolean }>();
const changedGroups = new Set<number>();
const newTabs = new Set<number>();
let settleTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * New totals. Tabs already in Taber's groups can be corrected from the start, so
 * they count as grouped from the start.
 */
function startTotals(): UsageTotals {
  return {
    ...newTotals(chrome.runtime.getManifest().version, Date.now()),
    tabsGrouped: Object.keys(session.members).length,
  };
}

/** The totals of the current period, or null while usage data is off. */
function currentTotals(): UsageTotals | null {
  if (!totals) return null;
  const extension = chrome.runtime.getManifest().version;
  const age = Date.now() - totals.startedAt;
  // One report describes one version, so an update starts a new period too.
  if (
    !(age >= 0 && age < USAGE_PERIOD_MS) ||
    totals.extension !== extension ||
    totals.tuning !== TUNING_VERSION
  ) {
    totals = startTotals();
  }
  return totals;
}

async function save(): Promise<void> {
  if (!totals) return;
  await Promise.all([
    chrome.storage.local.set({ [USAGE_DATA_KEY]: totals }),
    chrome.storage.session.set({ [USAGE_SESSION_KEY]: session }),
  ]);
}

/** Keeps the groups of tabs that the browser gave a new id. */
export async function followUsageTabIds(): Promise<void> {
  followTabIds(moved);
  session.members = Object.fromEntries(
    Object.entries(session.members).map(([tabId, groupId]) => [
      currentTabId(Number(tabId)),
      groupId,
    ])
  );
  await save();
}

/** Tabs outside private windows, which must never be counted. */
async function countableTabs(): Promise<chrome.tabs.Tab[]> {
  return (await chrome.tabs.query({})).filter((tab) => !tab.incognito);
}

const taberGroups = () =>
  new Set(getGroupMapping().map((mapping) => mapping.groupId));

function membersOf(tabs: chrome.tabs.Tab[]): Record<string, number> {
  const groups = taberGroups();
  return Object.fromEntries(
    tabs
      .filter((tab) => groups.has(tab.groupId))
      .map((tab) => [String(currentTabId(tab.id!)), tab.groupId])
  );
}

async function renamedGroups(): Promise<number[]> {
  const styles = getLastAppliedStyles();
  const managed = taberGroups();
  return (await chrome.tabGroups.query({}))
    .filter(({ id, title }) => {
      const applied = styles[String(id)];
      return managed.has(id) && applied && (title ?? '') !== applied.title;
    })
    .map(({ id }) => id);
}

function countMoves(current: UsageTotals, tabs: chrome.tabs.Tab[]): void {
  const open = new Set(tabs.map((tab) => String(currentTabId(tab.id!))));
  const managed = taberGroups();
  const leavers = new Map<number, number>();

  for (const [id, { groupId, isNewTab }] of moved) {
    const tabId = String(id);
    const from = session.members[tabId];
    if (!open.has(tabId) || groupId === from) continue;

    if (from !== undefined) leavers.set(from, (leavers.get(from) ?? 0) + 1);
    if (managed.has(groupId)) {
      if (!isNewTab) current.tabsMovedIn += 1;
      session.members[tabId] = groupId;
    } else {
      delete session.members[tabId];
    }
  }

  const remaining = new Set(
    Object.entries(session.members)
      .filter(([tabId]) => open.has(tabId))
      .map(([, groupId]) => groupId)
  );
  for (const [groupId, count] of leavers) {
    // Ungrouping a whole group is one decision, not one per tab.
    if (count > 1 && !remaining.has(groupId)) current.groupsUngrouped += 1;
    else current.tabsMovedOut += count;
  }
}

async function settle(): Promise<void> {
  await loaded;
  if (totals) {
    const [tabs, renamed] = await Promise.all([
      countableTabs(),
      changedGroups.size > 0 ? renamedGroups() : [],
    ]);
    const current = currentTotals();
    if (current) {
      countMoves(current, tabs);
      const inNormalWindows = new Set(tabs.map((tab) => tab.groupId));
      for (const groupId of renamed) {
        if (
          changedGroups.has(groupId) &&
          inNormalWindows.has(groupId) &&
          !session.renamedGroups.includes(groupId)
        ) {
          current.groupsRenamed += 1;
          session.renamedGroups.push(groupId);
        }
      }
      moved.clear();
      changedGroups.clear();
      await save();
      return;
    }
  }
  moved.clear();
  changedGroups.clear();
}

function scheduleSettle(): void {
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    settle().catch((error) => reportError('Failed to count usage', error));
  }, SETTLE_MS);
}

/** Listens for corrections. `isTaberMoving` filters out Taber's own changes. */
export function watchUsageData(isTaberMoving: () => boolean): void {
  // An event can wake the worker, so keep events that arrive before the load.
  const ignore = () => (isLoaded && !totals) || isTaberMoving();

  chrome.tabs.onCreated?.addListener((tab) => {
    if ((isLoaded && !totals) || tab.id === undefined) return;
    const id = tab.id;
    newTabs.add(id);
    setTimeout(() => newTabs.delete(id), NEW_TAB_MS);
  });
  chrome.tabs.onUpdated?.addListener((tabId, change) => {
    if (change.groupId === undefined || ignore()) return;
    moved.set(tabId, {
      groupId: change.groupId,
      isNewTab: newTabs.has(tabId),
    });
    scheduleSettle();
  });
  chrome.tabGroups.onUpdated?.addListener((group) => {
    if (ignore()) return;
    changedGroups.add(group.id);
    scheduleSettle();
  });
}

/** Call once the group mapping is restored. */
export async function loadUsageData(): Promise<void> {
  try {
    const [local, stored] = await Promise.all([
      chrome.storage.local.get([USAGE_DATA_KEY]),
      chrome.storage.session.get([USAGE_SESSION_KEY]),
    ]);
    totals = local[USAGE_DATA_KEY] ?? null;
    session = stored[USAGE_SESSION_KEY] ?? session;
    if (totals && currentTotals() !== local[USAGE_DATA_KEY]) await save();
  } catch (error) {
    reportError('Failed to load usage data', error);
  } finally {
    isLoaded = true;
    markLoaded();
  }
}

export function getUsageData(): UsageDataState {
  const current = currentTotals();
  return {
    enabled: current !== null,
    report: current && buildReport(current),
  };
}

/** Turning usage data off deletes everything it kept. */
export async function setUsageData(enabled: boolean): Promise<void> {
  if (!enabled) {
    totals = null;
    session = { members: {}, renamedGroups: [] };
    await Promise.all([
      chrome.storage.local.remove(USAGE_DATA_KEY),
      chrome.storage.session.remove(USAGE_SESSION_KEY),
    ]);
    return;
  }
  if (totals) return;
  // Groups changed before now are not corrections made while this was on.
  session = {
    renamedGroups: await renamedGroups(),
    members: membersOf(await countableTabs()),
  };
  totals = startTotals();
  await save();
}

export async function clearUsageData(): Promise<void> {
  if (!totals) return;
  totals = startTotals();
  await save();
}

/** Counts a popup button. Both buttons act on private windows too, if allowed. */
export async function countUsage(
  counter: 'regroups' | 'ungroupAll'
): Promise<void> {
  if (!totals) return;
  try {
    const tabs = await chrome.tabs.query({});
    const current = currentTotals();
    if (!current) return;
    if (!tabs.some((tab) => tab.incognito)) current[counter] += 1;
    // Taber removed these groups, so the tabs did not leave them one by one.
    if (counter === 'ungroupAll') session.members = {};
    await save();
  } catch (error) {
    reportError('Failed to save usage', error);
  }
}

/** The group of each tab before Taber applies its groups. Null while off. */
export async function groupsBeforeRun(): Promise<Map<number, number> | null> {
  if (!totals) return null;
  try {
    const tabs = await countableTabs();
    return new Map(tabs.map((tab) => [tab.id!, tab.groupId]));
  } catch (error) {
    reportError('Failed to read groups for usage data', error);
    return null;
  }
}

export interface GroupingRun {
  before: Map<number, number> | null;
  includesPrivateTabs: boolean;
  threshold: number;
  usedFallback: boolean;
  titleMs: number;
  groupingMs: number;
}

/** Records one finished grouping run. Never throws into the grouping cycle. */
export async function countRun(run: GroupingRun): Promise<void> {
  if (!run.before) return;
  try {
    const tabs = await countableTabs();
    let current = currentTotals();
    if (!current || tabs.length === 0) return;

    const threshold =
      run.threshold === DEFAULT_SETTINGS.threshold
        ? 'default'
        : run.threshold < DEFAULT_SETTINGS.threshold
          ? 'lower'
          : 'higher';
    if (current.threshold && current.threshold !== threshold) {
      current = totals = startTotals();
    }
    current.threshold = threshold;
    if (!run.includesPrivateTabs) {
      current.usedFallback ||= run.usedFallback;
      current.titleMs = Math.max(current.titleMs, run.titleMs);
      current.groupingMs = Math.max(current.groupingMs, run.groupingMs);
    }

    followTabIds(run.before);
    const members = membersOf(tabs);
    current.tabs[tabsBucket(tabs.length)] += 1;
    current.groups[groupsBucket(new Set(Object.values(members)).size)] += 1;
    current.tabsGrouped += Object.entries(members).filter(
      ([tabId, groupId]) => run.before!.get(Number(tabId)) !== groupId
    ).length;

    // Moves still settling are compared with the group from before the move.
    for (const tabId of moved.keys()) {
      const previous = session.members[String(tabId)];
      if (previous === undefined) delete members[String(tabId)];
      else members[String(tabId)] = previous;
    }
    session.members = members;
    await save();
  } catch (error) {
    reportError('Failed to count a grouping run', error);
  }
}
