// Finds the groups Taber made before its session data was cleared, which an
// update, a reload, turning Taber off and a browser restart all do.
import { isPrivate, log, logGroupName, plural } from './developerLog';
import type { AppliedGroupStyle, GroupMappingRecord } from './storage';
import { currentTabId } from './tabIds';
import type { Cluster } from './types';

/** What the first run after a start needs to know. */
export interface RecognizedGroups {
  clusterIds: string[];
  /** Tabs that were in no group when Taber started. */
  looseTabIds: number[];
}

interface Recognized {
  clusters: Cluster[];
  mappings: GroupMappingRecord[];
  styles: Record<string, AppliedGroupStyle>;
  looseTabIds: number[];
}

interface OpenGroup {
  group: chrome.tabGroups.TabGroup;
  members: Awaited<ReturnType<typeof queryTabs>>;
}

const isLoose = (tab: chrome.tabs.Tab) =>
  (tab.groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE) ===
  chrome.tabGroups.TAB_GROUP_ID_NONE;

const queryTabs = async () =>
  (await chrome.tabs.query({})).map((tab) => ({
    ...tab,
    id: currentTabId(tab.id!),
  }));

const listIds = (groups: OpenGroup[]) =>
  groups.map(({ group }) => group.id).join(' and ');

/**
 * Matches saved clusters to open groups, and leaves out every group that might
 * be the user's.
 *
 * Records from 1.0.0-beta.1 do not say whether they came from a private window.
 * They can only match a group in a normal window that shows the same name, so
 * no private name is kept, and the log never names a record without a match.
 */
export async function recognizeGroups(
  saved: Cluster[],
  sawBrowserStart: boolean
): Promise<Recognized> {
  const [tabs, groups] = await Promise.all([
    queryTabs(),
    chrome.tabGroups.query({}),
  ]);
  const open: OpenGroup[] = groups
    .map((group) => ({
      group,
      members: tabs.filter((tab) => tab.groupId === group.id),
    }))
    .filter(({ members }) => members.length > 0 && !members.some(isPrivate));
  const records = saved
    .filter(({ name, tabIds }) => name && tabIds.length > 1)
    .map((record) => ({ ...record, tabIds: record.tabIds.map(currentTabId) }));

  // Browsers give tabs new ids when they restart, and Firefox can give an old
  // id to another tab. Chrome does not report its start to an extension that it
  // updates while starting, but then no saved tab or window is open.
  const browserRestarted =
    sawBrowserStart ||
    !tabs.some((tab) =>
      records.some(
        ({ tabIds, windowId }) =>
          tabIds.includes(tab.id) || windowId === tab.windowId
      )
    );
  const fits = (record: Cluster, { group, members }: OpenGroup) =>
    group.title === record.name &&
    (browserRestarted
      ? group.color === record.color
      : members.filter(({ id }) => record.tabIds.includes(id)).length > 1);
  const evidence = browserRestarted
    ? 'the same name and color'
    : 'the same name and at least two of the same tabs';

  const result: Recognized = {
    clusters: [],
    mappings: [],
    styles: {},
    looseTabIds: tabs
      .filter((tab) => isLoose(tab) && !isPrivate(tab))
      .map((tab) => tab.id),
  };
  for (const record of records) {
    const named = open.filter(({ group }) => group.title === record.name);
    const matches = named.filter((entry) => fits(record, entry));
    const [match] = matches;
    const refuse = (reason: string) =>
      log(
        'groups',
        () => ({
          message: `Did not recognize a saved group {name} of ${plural(record.tabIds.length, 'tab')}: ${reason}`,
          ...(named[0] && logGroupName(record.name, named[0].members)),
        }),
        'warning'
      );

    if (named.length === 0) {
      refuse('no open group outside private windows has its name');
    } else if (!match) {
      refuse(`group ${listIds(named)} does not have ${evidence}`);
    } else if (matches.length > 1) {
      refuse(`groups ${listIds(matches)} all have ${evidence}`);
    } else if (records.filter((other) => fits(other, match)).length > 1) {
      refuse(`group ${match.group.id} fits another saved group too`);
    } else {
      const { group, members } = match;
      result.clusters.push({
        id: record.id,
        name: record.name,
        color: record.color,
        tabIds: members.map((tab) => tab.id),
        createdAt: record.createdAt,
        updatedAt: Date.now(),
        windowId: group.windowId,
        userNamed: record.userNamed,
        userColored: record.userColored,
        incognito: false,
      });
      result.mappings.push({ clusterId: record.id, groupId: group.id });
      result.styles[group.id] = { title: record.name, color: record.color };
      log('groups', () => ({
        message: `Recognized group ${group.id} {name} in window ${group.windowId}, which Taber made earlier: it has ${evidence}`,
        ...logGroupName(record.name, members),
      }));
    }
  }
  return result;
}

/**
 * Which tabs the user dragged was cleared too. In the first run, a tab that
 * does not belong where it is counts as dragged there, so it stays. Returns
 * what to log.
 */
export async function keepTabsWhereFound(
  { clusterIds, looseTabIds }: RecognizedGroups,
  clusters: Cluster[],
  mappings: GroupMappingRecord[],
  manualAdditions: Map<number, number>,
  manualRemovals: Set<number>
): Promise<string[]> {
  const tabs = await queryTabs();
  const loose = looseTabIds.map(currentTabId);
  const lines: string[] = [];
  for (const { clusterId, groupId } of mappings) {
    const cluster = clusters.find(({ id }) => id === clusterId);
    if (!cluster || !clusterIds.includes(clusterId)) continue;
    cluster.tabIds = cluster.tabIds.map(currentTabId);
    for (const tab of tabs) {
      const { id } = tab;
      const belongs = cluster.tabIds.includes(id);
      if (tab.groupId === groupId && !belongs) {
        manualAdditions.set(id, groupId);
        lines.push(
          `Tab ${id} does not match group ${groupId}, but was in it when Taber started, so Taber leaves it there`
        );
      } else if (belongs && isLoose(tab) && loose.includes(id)) {
        manualRemovals.add(id);
        // Left in the cluster, it could draw the next related tab to itself.
        cluster.tabIds = cluster.tabIds.filter((member) => member !== id);
        lines.push(
          `Tab ${id} matches group ${groupId}, but was in no group when Taber started, so Taber leaves it out`
        );
      }
    }
  }
  return lines;
}
