// What the developer menu shows besides the log. Nothing here changes a tab,
// a group or Taber's own state.
import {
  formatDateTime,
  type LogLine,
  type TabComparison,
} from '../lib/developer-log';
import {
  isPrivate,
  log,
  logTab,
  plural,
  tabStates,
  windowName,
} from './developerLog';
import { rememberedTitles } from './embeddings';
import {
  applyOverrides,
  describeOperation,
  getGroupMapping,
  planGroups,
} from './groupManager';
import { findProjects } from './projects';
import {
  explainSimilarity,
  pairKey,
  type SimilarityConfig,
  type TabSimilarityStore,
} from './similarity';
import type { ClusteringSettings } from './storage';
import type { Cluster, TabActivationHistory, TabMetadata } from './types';
import { isSkippedSite } from '../lib/skip-sites';

/** Why Taber leaves a tab out of grouping, or nothing if it does not. */
export function skipReason(
  tab: chrome.tabs.Tab,
  managedGroups: Set<number>,
  skipSites: readonly string[] = []
): string | undefined {
  if (tab.id === undefined) return 'no tab id';
  if (!tab.url) return 'no address yet';
  if (!tab.title) return 'no title yet';
  if (tab.pinned) return 'pinned';
  if (isSkippedSite(tab.url, skipSites)) return 'on a skipped site';
  const groupId = tab.groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE;
  return groupId === chrome.tabGroups.TAB_GROUP_ID_NONE ||
    managedGroups.has(groupId)
    ? undefined
    : `in group ${groupId}, which Taber did not make`;
}

export const managedGroupIds = () =>
  new Set(getGroupMapping().map((mapping) => mapping.groupId));

function byWindow<T extends { windowId: number }>(tabs: T[]): Map<number, T[]> {
  const windows = new Map<number, T[]>();
  for (const tab of tabs) {
    const members = windows.get(tab.windowId);
    if (members) members.push(tab);
    else windows.set(tab.windowId, [tab]);
  }
  return windows;
}

const capitalize = (text: string) => text[0].toUpperCase() + text.slice(1);

/** "3 suspended by the browser, 1 loading" */
function countStates(tabs: chrome.tabs.Tab[]): string {
  const counts = new Map<string, number>();
  for (const state of tabs.flatMap(tabStates)) {
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  return [...counts].map(([state, count]) => `${count} ${state}`).join(', ');
}

/** Logs every tab of a run by window, with the reason when it is skipped. */
export function logConsideredTabs(
  tabs: chrome.tabs.Tab[],
  managedGroups: Set<number>,
  skipSites: readonly string[] = []
): void {
  for (const [windowId, members] of byWindow(tabs)) {
    const reasons = members.map((tab) =>
      skipReason(tab, managedGroups, skipSites)
    );
    const skipped = reasons.filter(Boolean).length;
    const states = countStates(members);
    log(
      'tabs',
      () => ({
        message: `${capitalize(windowName(windowId, members))} has ${plural(members.length, 'tab')}${states && ` (${states})`}. Considered ${members.length - skipped}, skipped ${skipped}`,
        tabs: members.map((tab, index) =>
          logTab(
            tab,
            [...tabStates(tab), reasons[index] && `skipped: ${reasons[index]}`]
              .filter(Boolean)
              .join(', ')
          )
        ),
      }),
      skipped === members.length && members.length > 1 ? 'warning' : 'info'
    );
  }
}

/** Logs what each window ends up with, and why tabs stay on their own. */
export function logMatches(
  tabs: TabMetadata[],
  clusters: Cluster[],
  matrix: TabSimilarityStore,
  threshold: number,
  cannotLink: Set<string>
): void {
  const clusterOf = new Map(
    clusters.flatMap((cluster) => cluster.tabIds.map((id) => [id, cluster]))
  );
  for (const [windowId, members] of byWindow(tabs)) {
    log('run', () => {
      const alone = members.filter(
        (tab) => (clusterOf.get(tab.id)?.tabIds.length ?? 0) < 2
      );
      const groups = new Set(
        members
          .filter((tab) => !alone.includes(tab))
          .map(({ id }) => clusterOf.get(id))
      ).size;
      const place = capitalize(windowName(windowId, members));
      return {
        message:
          groups === 0
            ? `${place} gets no group: no two tabs belong together`
            : `${place} gets ${plural(groups, 'group')} with ${plural(members.length - alone.length, 'tab')}. Tabs left ungrouped: ${alone.length}`,
        tabs: alone.map((tab) =>
          logTab(tab, closestMatch(tab, members, matrix, threshold, cannotLink))
        ),
      };
    });
  }
}

function closestMatch(
  tab: TabMetadata,
  others: TabMetadata[],
  matrix: TabSimilarityStore,
  threshold: number,
  cannotLink: Set<string>
): string {
  let closest: { id: number; score: number } | undefined;
  for (const { id } of others) {
    if (id === tab.id) continue;
    const score = matrix.getScore(tab.id, id);
    if (!closest || score > closest.score) closest = { id, score };
  }
  if (!closest) return 'the only tab here that can be grouped';
  const match = `closest is tab ${closest.id} at ${closest.score.toFixed(3)}`;
  if (closest.score < threshold) return `${match}, needs ${threshold}`;
  return cannotLink.has(pairKey(tab.id, closest.id))
    ? `${match}, but you took one of them out of that group`
    : `${match}, but too far from the rest of its group`;
}

/** What a run would work with and end up with. */
export interface PlannedRun {
  tabs: TabMetadata[];
  history: TabActivationHistory;
  similarityConfig: Partial<SimilarityConfig>;
  clusters: Cluster[];
  threshold: number;
  manualAdditions: Map<number, number>;
  manualRemovals: Set<number>;
}

export async function describeRun(run: PlannedRun): Promise<LogLine[]> {
  // A run without any tabs stops before it touches groups.
  if (run.tabs.length === 0) return [];
  const { operations, before } = await planGroups(
    run.clusters,
    run.manualAdditions,
    run.manualRemovals
  );
  return operations.map((operation) => describeOperation(operation, before));
}

export async function compareTabs(
  run: PlannedRun,
  tabIds: [number, number],
  skipSites: readonly string[] = []
): Promise<TabComparison> {
  const { threshold, manualAdditions, manualRemovals } = run;
  const notCompared = (verdict: string) => ({
    verdict: `Not compared. ${verdict}`,
    threshold,
    signals: [],
  });

  const open = await chrome.tabs.query({});
  const managed = managedGroupIds();
  for (const tabId of tabIds) {
    const tab = open.find(({ id }) => id === tabId);
    if (!tab) return notCompared(`Tab ${tabId} is closed.`);
    const reason = skipReason(tab, managed, skipSites);
    if (reason) return notCompared(`Taber skips tab ${tabId}: ${reason}.`);
  }
  const [first, second] = tabIds.map((tabId) =>
    run.tabs.find(({ id }) => id === tabId)
  );
  if (!first || !second) return notCompared('A tab changed. Try again.');
  if (first.id === second.id) return notCompared('Choose two different tabs.');
  if (first.windowId !== second.windowId) {
    return notCompared(
      `Tab ${first.id} is in window ${first.windowId} and tab ${second.id} is in window ${second.windowId}. Taber only groups tabs in the same window.`
    );
  }

  const { score, signals } = explainSimilarity(first, second, run.history, {
    ...run.similarityConfig,
    projects: findProjects(run.tabs),
  });
  const together = applyOverrides(
    run.clusters,
    getGroupMapping(),
    manualAdditions,
    manualRemovals
  ).some(
    ({ tabIds: ids }) => ids.includes(first.id) && ids.includes(second.id)
  );
  const placed = tabIds.filter(
    (id) => manualAdditions.has(id) || manualRemovals.has(id)
  );
  const close = score >= threshold;

  let verdict: string;
  if (placed.length > 0) {
    verdict = `You moved tab ${placed.join(' and tab ')} yourself, so Taber leaves it where you put it.`;
  } else if (together && close) {
    verdict = 'They match, and Taber puts them in the same group.';
  } else if (together) {
    verdict =
      'They do not match each other, but both match the rest of their group, so Taber puts them together.';
  } else if (close) {
    verdict =
      'They match each other, but not the other tabs around them, so Taber keeps them apart. A group needs a high enough score on average.';
  } else {
    verdict = 'They do not match, so Taber keeps them apart.';
  }
  return { verdict, score, threshold, signals };
}

async function orUnknown<T>(read: () => Promise<T>): Promise<T | 'unknown'> {
  try {
    return (await read()) ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** A summary without titles, addresses or group names. */
export async function describeState(state: {
  settings: ClusteringSettings;
  isPaused: boolean;
  alarmName: string;
  lastRunAt: number | undefined;
  tabsMovedIn: number;
  tabsMovedOut: number;
}): Promise<string> {
  const { settings, isPaused } = state;
  const tabs = await chrome.tabs.query({});
  const managed = managedGroupIds();
  const alarm = await orUnknown(() => chrome.alarms.get(state.alarmName));
  const privateAccess = await orUnknown(() =>
    chrome.extension.isAllowedIncognitoAccess()
  );
  const focused = await orUnknown(() => chrome.windows.getLastFocused());
  const sessionBytes = await orUnknown(() =>
    chrome.storage.session.getBytesInUse(null)
  );
  const yesNo = (value: boolean | 'unknown') =>
    value === 'unknown' ? value : value ? 'yes' : 'no';

  return [
    `Taber ${chrome.runtime.getManifest().version} diagnostics, ${formatDateTime(Date.now())}`,
    'Tab titles, addresses and group names are left out.',
    '',
    `Browser: ${navigator.userAgent}`,
    `Auto-grouping: ${isPaused || !settings.enabled ? 'paused' : 'on'}, every ${settings.intervalSeconds} seconds`,
    `Match threshold: ${settings.threshold}`,
    `Next timed check: ${alarm === 'unknown' ? 'none' : formatDateTime(alarm.scheduledTime)}`,
    `Last complete run: ${state.lastRunAt === undefined ? 'none since a change' : formatDateTime(state.lastRunAt)}`,
    `Allowed in private windows: ${yesNo(privateAccess)}`,
    `Taber's groups: ${managed.size}`,
    `Tabs you moved into a group: ${state.tabsMovedIn}, out of a group: ${state.tabsMovedOut}`,
    `Title vectors in memory: ${rememberedTitles()}`,
    `Session storage used: ${sessionBytes === 'unknown' ? sessionBytes : `${Math.round(sessionBytes / 1024)} KB`}`,
    ...[...byWindow(tabs)].flatMap(([windowId, members]) => {
      const groups = new Set(members.map((tab) => tab.groupId ?? -1));
      groups.delete(chrome.tabGroups.TAB_GROUP_ID_NONE);
      const taberGroups = [...groups].filter((id) => managed.has(id)).length;
      const reasons = new Map<string, number>();
      for (const tab of members) {
        const reason = skipReason(tab, managed, settings.skipSites ?? []);
        if (reason) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
      }
      const isFocused = focused !== 'unknown' && focused.id === windowId;
      return [
        '',
        `${capitalize(windowName(windowId, members))}${isFocused ? ' (last used)' : ''}: ${plural(members.length, 'tab')}, ${plural(taberGroups, 'Taber group')}, ${plural(groups.size - taberGroups, 'other group')}`,
        `  States: ${countStates(members) || 'all loaded'}`,
        `  Skipped: ${[...reasons].map(([reason, count]) => `${count} ${reason}`).join(', ') || 'none'}`,
      ];
    }),
    ...(tabs.some(isPrivate) || privateAccess !== false
      ? []
      : ['', 'Taber cannot see private windows, so none are listed.']),
  ].join('\n');
}
