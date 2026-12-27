// Copyright 2024
// Main background service worker entry point

import { isGroupColor } from '../lib/group-colors';
import { getObserver } from './observer';
import { TabEvent, TabMetadata, SimilarityScore, Cluster } from './types';
import {
  calculateSimilarityMatrix,
  pairKey,
  SimilarityConfig,
  similarityScoresFromMatrix,
  TabSimilarityStore,
} from './similarity';
import { extractKeywords } from './utils/keywords';
import {
  clearEmbeddingCache,
  embedTabs,
  MINILM_SIMILARITY_CONFIG,
} from './embeddings';
import { clusterTabs, updateClusters } from './clustering';
import {
  applyGroups,
  ungroupAll,
  releaseManagedGroups,
  getGroupMapping,
  clearGroupMapping,
  loadGroupMapping,
  getLastAppliedStyles,
  loadLastAppliedStyles,
  readPrivateClusters,
  rememberAppliedColor,
} from './groupManager';
import {
  keepTabsWhereFound,
  recognizeGroups,
  type RecognizedGroups,
} from './recognizeGroups';
import {
  addMustLink,
  clearDragOut,
  clearUserGrouping,
  lastingUrlsFromTabs,
  loadUserGrouping,
  mustLinkPairsForTabs,
  recordDragIn,
  recordDragOut,
  restoreDragDecisions,
  saveUserGrouping,
  type UserGrouping,
  EMPTY_USER_GROUPING,
} from './userGrouping';
import {
  loadSettings,
  saveSettings,
  loadClusterState,
  saveClusterState,
  readSavedClusters,
  loadSessionState,
  saveSessionState,
  clearSessionState,
  ClusteringSettings,
  DEFAULT_SETTINGS,
  SessionState,
} from './storage';

import {
  forgetSavedGroup,
  minimizeGroup,
  restoreGroup,
  watchOpenGroups,
} from './savedGroups';
import {
  buildCycleFingerprint,
  buildCycleOutsideFingerprint,
  CYCLE_FINGERPRINT_MAX_AGE_MS,
  sessionHadPersistedState,
} from './cycleFingerprint';
import {
  clearUsageData,
  countRun,
  countUsage,
  followUsageTabIds,
  getUsageData,
  groupsBeforeRun,
  loadUsageData,
  setUsageData,
  watchUsageData,
} from './usageData';
import {
  clearDeveloperLog,
  errorText,
  isDeveloperModeOn,
  isPrivate,
  loadDeveloperLog,
  log,
  logNewTabId,
  plural,
  reportError,
  setDeveloperMode,
  setTaberMovingCheck,
} from './developerLog';
import {
  compareTabs,
  describeRun,
  describeState,
  logConsideredTabs,
  logMatches,
  managedGroupIds,
  skipReason,
  type PlannedRun,
} from './developerTools';
import { currentTabId, followTabIds, recordNewTabId } from './tabIds';

console.log('Background service worker started');

const observer = getObserver();
observer.start();

let similarityScores: SimilarityScore[] = [];
let lastSimilarityMatrix: TabSimilarityStore | null = null;
let clusters: Cluster[] = [];
const tabCreationTimes = new Map<number, number>();
let isPaused = false;
const manualGroupAdditions = new Map<number, number>();
const manualGroupRemovals = new Set<number>();
let lastingChoices: UserGrouping = { ...EMPTY_USER_GROUPING };
const privateMustLink = new Set<string>();
let applyingGroupsCount = 0;
let currentSettings: ClusteringSettings = { ...DEFAULT_SETTINGS };

let cycleRunning = false;
let pendingCycle: { force: boolean; triggers: string[] } | null = null;
let cycleWaiters: Array<() => void> = [];
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let debounceFirstScheduledAt: number | null = null;
/** Tab events since the last scheduled cycle, by type, for the log. */
const debouncedEvents = new Map<string, number>();
/** The first event this worker got, which is what woke it. */
let wokenBy: string | undefined;
let sawBrowserStart = false;
let recognized: RecognizedGroups | undefined;
const ALARM_NAME = 'taber-clustering';
const DEBOUNCE_MS = 3000;
const DEBOUNCE_MAX_MS = 15000;
let lastCycleFingerprint: string | undefined;
let lastCycleCompletedAt: number | undefined;

const DEBUG_HOOK_NAMES = [
  'observer',
  'similarityScores',
  'clusters',
  'runClustering',
  'calculateSimilarities',
  'isPaused',
] as const;

function clearDebugHooks(): void {
  const worker = globalThis as Record<string, unknown>;
  for (const name of DEBUG_HOOK_NAMES) {
    delete worker[name];
  }
}

/** Console handles for grouping internals. Present only while Developer mode is on. */
function syncDebugHooks(): void {
  if (!isDeveloperModeOn()) {
    clearDebugHooks();
    return;
  }
  const worker = globalThis as Record<string, unknown>;
  worker.observer = observer;
  Object.defineProperty(worker, 'similarityScores', {
    configurable: true,
    enumerable: true,
    get: () => similarityScores,
  });
  Object.defineProperty(worker, 'clusters', {
    configurable: true,
    enumerable: true,
    get: () => clusters,
  });
  worker.runClustering = runClustering;
  worker.calculateSimilarities = calculateSimilarities;
  worker.isPaused = () => isPaused;
}

clearDebugHooks();

function isApplyingGroups(): boolean {
  return applyingGroupsCount > 0;
}

async function persistSessionState(): Promise<void> {
  const state: SessionState = {
    tabCreationTimes: Object.fromEntries(
      Array.from(tabCreationTimes.entries()).map(([id, time]) => [
        String(id),
        time,
      ])
    ),
    groupMappings: getGroupMapping(),
    lastAppliedStyles: getLastAppliedStyles(),
    manualGroupAdditions: Object.fromEntries(
      Array.from(manualGroupAdditions.entries()).map(([id, groupId]) => [
        String(id),
        groupId,
      ])
    ),
    manualGroupRemovals: Array.from(manualGroupRemovals),
    observer: observer.exportPersistState(),
    lastCycleFingerprint,
    lastCycleCompletedAt,
    recognized,
    privateMustLink: Array.from(privateMustLink),
  };
  await saveSessionState(state);
}

async function restoreSessionState(state: SessionState): Promise<void> {
  tabCreationTimes.clear();
  for (const [id, time] of Object.entries(state.tabCreationTimes || {})) {
    tabCreationTimes.set(Number(id), time);
  }
  loadGroupMapping(state.groupMappings || []);
  loadLastAppliedStyles(state.lastAppliedStyles || {});
  manualGroupAdditions.clear();
  for (const [id, groupId] of Object.entries(
    state.manualGroupAdditions || {}
  )) {
    manualGroupAdditions.set(Number(id), groupId);
  }
  manualGroupRemovals.clear();
  for (const tabId of state.manualGroupRemovals || []) {
    manualGroupRemovals.add(tabId);
  }
  observer.importPersistState(state.observer);
  recognized = state.recognized;
  privateMustLink.clear();
  for (const pair of state.privateMustLink || []) {
    privateMustLink.add(pair);
  }
  followNewTabIds();
  lastCycleFingerprint = state.lastCycleFingerprint;
  lastCycleCompletedAt = state.lastCycleCompletedAt;
}

/** Keeps what Taber knows about tabs that the browser gave a new id. */
function followNewTabIds(): void {
  followTabIds(tabCreationTimes);
  followTabIds(manualGroupAdditions);
  const removals = [...manualGroupRemovals].map(currentTabId);
  manualGroupRemovals.clear();
  removals.forEach((tabId) => manualGroupRemovals.add(tabId));
  const privatePairs = [...privateMustLink].map((pair) => {
    const [left, right] = pair.split('-').map(Number);
    return pairKey(currentTabId(left), currentTabId(right));
  });
  privateMustLink.clear();
  privatePairs.forEach((pair) => privateMustLink.add(pair));
  clusters = clusters.map((cluster) => ({
    ...cluster,
    tabIds: cluster.tabIds.map(currentTabId),
  }));
  if (recognized) {
    recognized.looseTabIds = recognized.looseTabIds.map(currentTabId);
  }
  observer.followTabIds();
}

chrome.tabs.onReplaced?.addListener((newId, oldId) => {
  wokenBy ??= 'a new tab id';
  recordNewTabId(oldId, newId);
  followNewTabIds();
  stateRestored
    .then(async () => {
      void logNewTabId(oldId, newId);
      await Promise.all([
        persistSessionState(),
        clusters.length > 0 && saveClusterState(clusters),
        followUsageTabIds(),
      ]);
    })
    .catch((error) => reportError('Failed to save a new tab id', error));
});

function fingerprintContext() {
  return {
    settings: currentSettings,
    manualGroupAdditions,
    manualGroupRemovals,
    mustLinkUrls: lastingChoices.mustLink,
    privateMustLink,
  };
}

function applyLastingDragDecisions(tabs: chrome.tabs.Tab[]): void {
  restoreDragDecisions(
    tabs,
    lastingChoices,
    getGroupMapping(),
    manualGroupAdditions,
    manualGroupRemovals
  );
}

let lastingWrites: Promise<unknown> = Promise.resolve();
function writeLasting(work: () => Promise<void>): Promise<void> {
  const result = lastingWrites.then(work);
  lastingWrites = result.catch(() => {});
  return result;
}

async function persistLastingChoices(): Promise<void> {
  await saveUserGrouping(lastingChoices);
}

async function rememberPrivateMustLink(
  tabId: number,
  groupId: number
): Promise<void> {
  const currentId = currentTabId(tabId);
  const members = await chrome.tabs.query({});
  for (const member of members) {
    if (member.id === undefined || member.groupId !== groupId) {
      continue;
    }
    const memberId = currentTabId(member.id);
    if (memberId === currentId) continue;
    privateMustLink.add(pairKey(currentId, memberId));
  }
}

function forgetPrivateMustLink(tabId: number): void {
  for (const pair of [...privateMustLink]) {
    const [left, right] = pair.split('-').map(Number);
    if (left === tabId || right === tabId) privateMustLink.delete(pair);
  }
}

async function rememberUserMove(
  tabId: number,
  groupId: number,
  tab: chrome.tabs.Tab
): Promise<void> {
  await writeLasting(async () => {
    const currentId = currentTabId(tabId);
    if (isPrivate(tab)) {
      if (groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
        await rememberPrivateMustLink(currentId, groupId);
      } else {
        forgetPrivateMustLink(currentId);
        forgetPrivateMustLink(tabId);
      }
      await persistSessionState();
      return;
    }
    const url = tab.url;
    if (!url) return;
    if (groupId === chrome.tabGroups.TAB_GROUP_ID_NONE) {
      lastingChoices = recordDragOut(lastingChoices, url);
      await persistLastingChoices();
      return;
    }
    const clusterId = getGroupMapping().find(
      (mapping) => mapping.groupId === groupId
    )?.clusterId;
    const members = await chrome.tabs.query({});
    const others = lastingUrlsFromTabs(
      members.filter(
        (member) =>
          member.groupId === groupId &&
          member.id !== tabId &&
          currentTabId(member.id ?? -1) !== currentId
      )
    );
    if (clusterId) {
      lastingChoices = recordDragIn(lastingChoices, url, clusterId);
    } else {
      lastingChoices = {
        ...lastingChoices,
        draggedOut: lastingChoices.draggedOut.filter((entry) => entry !== url),
      };
    }
    if (others.length > 0) {
      lastingChoices = addMustLink(lastingChoices, url, others);
    }
    await persistLastingChoices();
  });
}

async function restoreLastingDragDecisions(
  tabs?: chrome.tabs.Tab[]
): Promise<void> {
  lastingChoices = await loadUserGrouping();
  restoreDragDecisions(
    tabs ?? (await chrome.tabs.query({})),
    lastingChoices,
    getGroupMapping(),
    manualGroupAdditions,
    manualGroupRemovals
  );
}

function handleObserverEvent(event: TabEvent): void {
  console.log('Tab event:', event.type, 'tabId:', event.tabId);
  debouncedEvents.set(event.type, (debouncedEvents.get(event.type) ?? 0) + 1);

  if (event.type === 'created' && event.tabId) {
    tabCreationTimes.set(event.tabId, event.timestamp);
    persistSessionState().catch(console.error);
  }

  if (event.type === 'removed' && event.tabId) {
    tabCreationTimes.delete(event.tabId);
    manualGroupAdditions.delete(event.tabId);
    manualGroupRemovals.delete(event.tabId);
    forgetPrivateMustLink(event.tabId);
    persistSessionState().catch(console.error);
  }

  scheduleDebouncedCycle();
}

const observerEventBuffer: TabEvent[] = [];
const tabUpdateBuffer: Array<{
  tabId: number;
  changeInfo: chrome.tabs.TabChangeInfo;
  applyingGroupsAtEvent: boolean;
  tab: chrome.tabs.Tab;
}> = [];
let stateRestoredDone = false;
let resolveStateRestored!: () => void;
const stateRestored = new Promise<void>((resolve) => {
  resolveStateRestored = resolve;
});

function flushBufferedEvents(): void {
  // Closing a grouped tab also reports it leaving the group, so replay that
  // first and let the close clean up after it.
  for (const update of tabUpdateBuffer) {
    handleTabUpdated(
      currentTabId(update.tabId),
      update.changeInfo,
      update.applyingGroupsAtEvent,
      update.tab,
      Boolean(update.tab.incognito)
    );
  }
  tabUpdateBuffer.length = 0;
  for (const event of observerEventBuffer) {
    handleObserverEvent(event);
  }
  observerEventBuffer.length = 0;
}

observer.addEventListener((event: TabEvent) => {
  wokenBy ??= `a tab event (${event.type})`;
  if (!stateRestoredDone) {
    observerEventBuffer.push(event);
    return;
  }
  handleObserverEvent(event);
});

/**
 * Private clusters are never saved, so after a restart they are read from the
 * groups as they are by then. They already include any move that happened
 * before that, and cannot be used to tell whether the user made it.
 */
function handleTabUpdated(
  tabId: number,
  changeInfo: chrome.tabs.TabChangeInfo,
  applyingGroupsAtEvent: boolean,
  tab: chrome.tabs.Tab,
  clustersIncludeMove = false
): void {
  if (changeInfo.groupId !== undefined && !applyingGroupsAtEvent) {
    const groupId = changeInfo.groupId;

    if (groupId !== chrome.tabGroups.TAB_GROUP_ID_NONE) {
      const expectedCluster = clusters.find((c) => c.tabIds.includes(tabId));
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

      if (
        !isExpectedGroup ||
        clustersIncludeMove ||
        manualGroupRemovals.has(tabId) ||
        // A tab that was dragged out is in no cluster of the runs since.
        manualGroupAdditions.has(tabId)
      ) {
        console.log(
          `Manual addition detected: tab ${tabId} added to group ${groupId}`
        );
        log(
          'groups',
          () =>
            `Tab ${tabId} was moved into group ${groupId}, not by Taber, so Taber leaves it there`
        );
        manualGroupAdditions.set(tabId, groupId);
        manualGroupRemovals.delete(tabId);
        persistSessionState().catch(console.error);
        rememberUserMove(tabId, groupId, tab).catch(console.error);
      }
    } else {
      const cluster = clusters.find((c) => c.tabIds.includes(tabId));
      const wasGrouped =
        cluster && getGroupMapping().some((m) => m.clusterId === cluster.id);
      // A tab that the user dragged in is in no cluster until the next run.
      const draggedIn = manualGroupAdditions.has(tabId);
      if (wasGrouped || clustersIncludeMove || draggedIn) {
        console.log(`Manual removal detected: tab ${tabId}`);
        log(
          'groups',
          () =>
            `Tab ${tabId} was taken out of its group, not by Taber, so Taber leaves it out`
        );
        manualGroupRemovals.add(tabId);
        rememberUserMove(tabId, chrome.tabGroups.TAB_GROUP_ID_NONE, tab).catch(
          console.error
        );
      }
      manualGroupAdditions.delete(tabId);
      persistSessionState().catch(console.error);
    }
  }
}

chrome.tabs.onUpdated.addListener(
  (
    tabId: number,
    changeInfo: chrome.tabs.TabChangeInfo,
    tab: chrome.tabs.Tab
  ) => {
    wokenBy ??= 'a tab change';
    const applyingGroupsAtEvent = isApplyingGroups();
    if (!stateRestoredDone) {
      tabUpdateBuffer.push({
        tabId,
        changeInfo,
        applyingGroupsAtEvent,
        tab,
      });
      return;
    }
    handleTabUpdated(tabId, changeInfo, applyingGroupsAtEvent, tab);
  }
);

async function getTabMetadata(isRun = false): Promise<TabMetadata[]> {
  const tabs = await chrome.tabs.query({});
  applyLastingDragDecisions(tabs);
  const managed = managedGroupIds();
  if (isRun && isDeveloperModeOn()) {
    logConsideredTabs(tabs, managed, currentSettings.skipSites ?? []);
  }

  return tabs
    .filter(
      (tab) =>
        skipReason(tab, managed, currentSettings.skipSites ?? []) === undefined
    )
    .map((tab) => {
      const knownTime = tabCreationTimes.get(tab.id!);
      return {
        id: tab.id!,
        url: tab.url!,
        title: tab.title!,
        windowId: tab.windowId,
        createdAt: knownTime ?? 0,
        createdAtKnown: knownTime !== undefined,
        keywords: extractKeywords(tab.title!, 5),
        pinned: Boolean(tab.pinned),
        incognito: Boolean(tab.incognito),
        openerTabId: tab.openerTabId,
      };
    });
}

interface SimilaritySnapshot {
  tabMetadata: TabMetadata[];
  history: ReturnType<typeof observer.getActivationHistory>;
  matrix: TabSimilarityStore;
  similarityConfig: Partial<SimilarityConfig>;
  usedTitleModel: boolean;
  titleMs: number;
  scoringMs: number;
}

async function similarityConfigForTabs(
  tabMetadata: TabMetadata[]
): Promise<Partial<SimilarityConfig>> {
  if (tabMetadata.length === 0) {
    await embedTabs(tabMetadata);
    return {};
  }
  try {
    const titleEmbeddings = await embedTabs(tabMetadata);
    return { ...MINILM_SIMILARITY_CONFIG, titleEmbeddings };
  } catch (error) {
    console.error(
      'MiniLM title embedding failed, falling back to keyword titles:',
      error
    );
    log(
      'titles',
      () =>
        `The title model failed, so this run compares the words in titles instead: ${errorText(error)}`,
      'error'
    );
    return {};
  }
}

async function computeSimilaritySnapshot(
  isRun = false
): Promise<SimilaritySnapshot> {
  const tabMetadata = await getTabMetadata(isRun);
  const startedAt = performance.now();
  const similarityConfig = await similarityConfigForTabs(tabMetadata);
  const titlesDoneAt = performance.now();
  for (const tab of tabMetadata) tab.id = currentTabId(tab.id);
  if (similarityConfig.titleEmbeddings) {
    followTabIds(similarityConfig.titleEmbeddings);
  }
  const history = observer.getActivationHistory();
  const matrix = calculateSimilarityMatrix(
    tabMetadata,
    history,
    similarityConfig
  );
  const scoringMs = performance.now() - titlesDoneAt;

  console.log(`Calculated ${matrix.size} same-window similarity pairs`);
  return {
    tabMetadata,
    history,
    matrix,
    similarityConfig,
    usedTitleModel: similarityConfig.titleEmbeddings !== undefined,
    titleMs: titlesDoneAt - startedAt,
    scoringMs,
  };
}

async function calculateSimilarities(): Promise<void> {
  try {
    const snapshot = await computeSimilaritySnapshot();
    lastSimilarityMatrix = snapshot.matrix;
    similarityScores = similarityScoresFromMatrix(snapshot.matrix);
  } catch (error) {
    reportError('Error calculating similarities', error);
    throw error;
  }
}

function cannotLinkPairs(): Set<string> {
  const pairs = new Set<string>();
  const removed = Array.from(manualGroupRemovals);
  for (const cluster of clusters) {
    for (const tabId of removed) {
      if (cluster.tabIds.includes(tabId)) {
        for (const otherId of cluster.tabIds) {
          if (otherId !== tabId) {
            pairs.add(pairKey(tabId, otherId));
          }
        }
      }
    }
  }
  return pairs;
}

/** Works out the clusters of a run without changing any state. */
function nextClusters(
  tabMetadata: TabMetadata[],
  history: SimilaritySnapshot['history'],
  config: {
    threshold: number;
    cannotLink: Set<string>;
    similarityMatrix?: TabSimilarityStore;
    similarityConfig?: Partial<SimilarityConfig>;
  }
): Cluster[] {
  const clusteringConfig = {
    ...config,
    groupedClusterIds: new Set(
      getGroupMapping().map((mapping) => mapping.clusterId)
    ),
    manualTabIds: new Set(manualGroupAdditions.keys()),
  };
  // Names and colors depend on every tab in a pass, so private tabs get their
  // own and cannot shape what is saved for normal windows.
  return [false, true].flatMap((incognito) => {
    const tabs = tabMetadata.filter(
      (tab) =>
        Boolean(tab.incognito) === incognito &&
        !manualGroupRemovals.has(currentTabId(tab.id))
    );
    const existing = clusters.filter(
      (cluster) => Boolean(cluster.incognito) === incognito
    );
    const next =
      existing.length === 0
        ? clusterTabs(tabs, history, {
            ...clusteringConfig,
            mustLink: incognito
              ? privateMustLink
              : mustLinkPairsForTabs(tabs, lastingChoices.mustLink),
          })
        : updateClusters(existing, tabs, history, {
            ...clusteringConfig,
            mustLink: incognito
              ? privateMustLink
              : mustLinkPairsForTabs(tabs, lastingChoices.mustLink),
          });
    return next.map((cluster) => ({ ...cluster, incognito }));
  });
}

async function runClustering(
  force: boolean = false,
  snapshot?: SimilaritySnapshot
): Promise<void> {
  if (isPaused && !force) {
    console.log('Auto-grouping is paused, skipping clustering');
    return;
  }

  if (!currentSettings.enabled && !force) {
    console.log('Auto-grouping is disabled, skipping clustering');
    return;
  }

  const tabMetadata = snapshot?.tabMetadata ?? (await getTabMetadata());

  if (tabMetadata.length === 0) {
    console.log('No tabs to cluster');
    log('run', () => 'No tab can be grouped, so groups stay as they are');
    return;
  }

  const history = snapshot?.history ?? observer.getActivationHistory();
  const threshold = currentSettings.threshold;
  const cannotLink = cannotLinkPairs();
  const similarity = snapshot
    ? { similarityMatrix: snapshot.matrix }
    : { similarityConfig: await similarityConfigForTabs(tabMetadata) };

  const clusteringStartedAt = performance.now();
  clusters = nextClusters(tabMetadata, history, {
    threshold,
    cannotLink,
    ...similarity,
  });
  const clusteringMs = performance.now() - clusteringStartedAt;
  if (recognized) {
    const kept = await keepTabsWhereFound(
      recognized,
      clusters,
      getGroupMapping(),
      manualGroupAdditions,
      manualGroupRemovals
    );
    recognized = undefined;
    for (const line of kept) log('groups', () => line);
  }

  console.log(
    `Created/updated ${clusters.length} clusters with threshold ${threshold}`
  );
  for (const cluster of clusters) {
    console.log(`  - ${cluster.name}: ${cluster.tabIds.length} tabs`);
  }

  if (snapshot && isDeveloperModeOn()) {
    logMatches(tabMetadata, clusters, snapshot.matrix, threshold, cannotLink);
  }

  const groupsBefore = await groupsBeforeRun();
  const applyStartedAt = performance.now();
  applyingGroupsCount++;
  try {
    await applyGroups(clusters, manualGroupAdditions, manualGroupRemovals);
  } finally {
    applyingGroupsCount = Math.max(0, applyingGroupsCount - 1);
  }

  log('run', () => {
    const ms = (value = 0) => `${Math.round(value)} ms`;
    return `Timing: titles ${ms(snapshot?.titleMs)}, scoring ${ms(snapshot?.scoringMs)}, matching ${ms(clusteringMs)}, changing groups ${ms(performance.now() - applyStartedAt)}`;
  });

  await saveClusterState(clusters);

  if (snapshot) {
    await countRun({
      before: groupsBefore,
      includesPrivateTabs: tabMetadata.some((tab) => tab.incognito),
      threshold,
      usedFallback: !snapshot.usedTitleModel,
      titleMs: snapshot.titleMs,
      groupingMs: snapshot.scoringMs + clusteringMs,
    });
  }
}

async function runBackgroundCycle(
  force: boolean,
  triggers: string[]
): Promise<void> {
  const trigger = () => [...new Set(triggers)].join(' and ');
  if (!force && (isPaused || !currentSettings.enabled)) {
    log(
      'run',
      () => `Skipped a run: auto-grouping is paused. Trigger: ${trigger()}`
    );
    return;
  }

  if (!force) {
    const age =
      lastCycleCompletedAt === undefined
        ? Number.POSITIVE_INFINITY
        : Date.now() - lastCycleCompletedAt;
    if (age <= CYCLE_FINGERPRINT_MAX_AGE_MS) {
      try {
        // Includes Taber's own groups, so Ungroup all leads to a new cycle.
        const fingerprint = await buildCycleFingerprint(fingerprintContext());
        if (
          lastCycleFingerprint !== undefined &&
          fingerprint === lastCycleFingerprint
        ) {
          console.log('Skipping clustering cycle; inputs unchanged');
          log(
            'run',
            () =>
              `Skipped a run: nothing changed since the last one. Trigger: ${trigger()}`
          );
          return;
        }
      } catch (error) {
        reportError('Cycle fingerprint check failed', error);
      }
    }
  }

  const startedAt = performance.now();
  log('run', () => `Started a run. Trigger: ${trigger()}`);

  const ctx = fingerprintContext();
  const outsideBefore = await buildCycleOutsideFingerprint(ctx);

  let snapshot: SimilaritySnapshot | undefined;
  try {
    snapshot = await computeSimilaritySnapshot(true);
    lastSimilarityMatrix = snapshot.matrix;
  } catch (error) {
    reportError('Error calculating similarities', error);
    throw error;
  }
  try {
    await runClustering(force, snapshot);
    const afterCtx = fingerprintContext();
    const outsideAfter = await buildCycleOutsideFingerprint(afterCtx);
    if (snapshot.usedTitleModel && outsideBefore === outsideAfter) {
      lastCycleFingerprint = await buildCycleFingerprint(afterCtx);
      lastCycleCompletedAt = Date.now();
    } else {
      lastCycleFingerprint = undefined;
    }
    log('run', () => {
      const ms = Math.round(performance.now() - startedAt);
      const again = snapshot?.usedTitleModel
        ? 'Tabs or settings changed meanwhile, so the next check runs again'
        : 'The title model was not used, so the next check runs again';
      return `Finished the run in ${ms} ms${lastCycleFingerprint === undefined ? `. ${again}` : ''}`;
    });
    await persistSessionState();
  } catch (error) {
    reportError('Clustering cycle failed', error);
    throw error;
  }
}

/** Resolves once no cycle is running. */
async function whenIdle(): Promise<void> {
  if (!cycleRunning) return;
  await new Promise<void>((resolve) => {
    cycleWaiters.push(resolve);
  });
}

async function enqueueCycle(force: boolean, trigger: string): Promise<void> {
  if (cycleRunning) {
    pendingCycle = {
      force: Boolean(pendingCycle?.force || force),
      triggers: [...(pendingCycle?.triggers ?? []), trigger],
    };
    log(
      'run',
      () => `A run is still going, so another follows it. Trigger: ${trigger}`
    );
    await whenIdle();
    return;
  }

  cycleRunning = true;
  try {
    let next = { force, triggers: [trigger] };
    do {
      pendingCycle = null;
      await runBackgroundCycle(next.force, next.triggers);
      next = pendingCycle ?? next;
    } while (pendingCycle);
  } finally {
    cycleRunning = false;
    const waiters = cycleWaiters;
    cycleWaiters = [];
    waiters.forEach((resolve) => resolve());
  }
}

const EVENT_NAMES: Record<string, string> = {
  created: 'opened',
  activated: 'switched to',
  removed: 'closed',
  updated: 'changed title or address',
};

function debounceTrigger(): string {
  const events = [...debouncedEvents].map(
    ([type, count]) => `${count} ${EVENT_NAMES[type] ?? type}`
  );
  return events.length > 0
    ? `tab events (${events.join(', ')})`
    : 'Taber waking up';
}

function scheduleDebouncedCycle(): void {
  if (isPaused || !currentSettings.enabled) {
    debouncedEvents.clear();
    return;
  }
  const now = Date.now();
  if (debounceFirstScheduledAt === null) {
    debounceFirstScheduledAt = now;
  }
  const elapsed = now - debounceFirstScheduledAt;
  const delay =
    elapsed >= DEBOUNCE_MAX_MS
      ? 0
      : Math.min(DEBOUNCE_MS, DEBOUNCE_MAX_MS - elapsed);
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    debounceFirstScheduledAt = null;
    const trigger = debounceTrigger();
    debouncedEvents.clear();
    enqueueCycle(false, trigger).catch((error) => {
      reportError('Debounced clustering failed', error);
    });
  }, delay);
}

async function ensureClusteringAlarm(): Promise<void> {
  if (!chrome.alarms) {
    return;
  }
  const periodInMinutes = Math.max(0.5, currentSettings.intervalSeconds / 60);
  const existing =
    typeof chrome.alarms.get === 'function'
      ? await chrome.alarms.get(ALARM_NAME)
      : undefined;
  if (
    existing &&
    existing.periodInMinutes !== undefined &&
    Math.abs(existing.periodInMinutes - periodInMinutes) < 1e-6
  ) {
    return;
  }
  await chrome.alarms.create(ALARM_NAME, { periodInMinutes });
  console.log(
    `Started clustering alarm (${currentSettings.intervalSeconds}s interval)`
  );
}

async function stopClusteringAlarm(): Promise<void> {
  if (!chrome.alarms) {
    return;
  }
  await chrome.alarms.clear(ALARM_NAME);
}

if (chrome.alarms?.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name !== ALARM_NAME) {
      return;
    }
    wokenBy ??= 'the timer';
    void stateRestored.then(() => {
      if (isPaused || !currentSettings.enabled) {
        log('run', () => 'The timer fired, but auto-grouping is paused');
        return;
      }
      enqueueCycle(false, 'the timer').catch((error) => {
        reportError('Alarm clustering failed', error);
      });
    });
  });
}

const describeSettings = () =>
  `Auto-grouping is ${isPaused || !currentSettings.enabled ? 'paused' : 'on'}, every ${currentSettings.intervalSeconds} seconds, match threshold ${currentSettings.threshold}`;

/** Continues with the groups Taber had before its session data was cleared. */
async function takeUpEarlierGroups(): Promise<void> {
  const found = await recognizeGroups(
    await readSavedClusters(),
    sawBrowserStart
  );
  clusters = found.clusters;
  loadGroupMapping(found.mappings);
  loadLastAppliedStyles(found.styles);
  if (clusters.length > 0) {
    recognized = {
      clusterIds: clusters.map(({ id }) => id),
      looseTabIds: found.looseTabIds,
    };
  }
  // Saved first: without the session data, the next start can try again.
  await saveClusterState(clusters);
  if (recognized) await persistSessionState();
}

async function initializeAutoGrouping(): Promise<void> {
  try {
    const [sessionState, hadLog] = await Promise.all([
      loadSessionState(),
      loadDeveloperLog(),
    ]);
    syncDebugHooks();
    const hadPersistedSession = sessionHadPersistedState(sessionState);
    await restoreSessionState(sessionState);
    lastingChoices = await loadUserGrouping();
    await loadUsageData();

    currentSettings = await loadSettings();
    console.log('Loaded settings:', currentSettings);

    log(
      'start',
      () =>
        `${
          hadPersistedSession || hadLog
            ? 'Taber woke up'
            : 'Taber started for the first time since the browser opened, or since Taber was installed, updated or reloaded'
        }. Cause: ${wokenBy ?? 'the browser started it'}`
    );
    if (!hadPersistedSession) {
      try {
        await takeUpEarlierGroups();
      } catch (error) {
        reportError('Failed to recognize earlier groups', error);
      }
      await restoreLastingDragDecisions(await chrome.tabs.query({}));
    }
    const savedClusters = await loadClusterState();
    if (savedClusters.length > 0) {
      const liveTabs = await chrome.tabs.query({});
      const liveIds = new Set(
        liveTabs
          .filter((tab) => tab.id !== undefined)
          .map((tab) => currentTabId(tab.id!))
      );
      clusters = savedClusters
        .map((cluster) => ({
          ...cluster,
          tabIds: cluster.tabIds
            .map(currentTabId)
            .filter((tabId) => liveIds.has(tabId)),
        }))
        .filter((cluster) => cluster.tabIds.length > 0);
      console.log(`Restored ${clusters.length} clusters from storage`);
    }
    const privateClusters = await readPrivateClusters();
    clusters = [...clusters, ...privateClusters];

    isPaused = currentSettings.autogroupingPaused ?? false;
    console.log('Auto-grouping paused:', isPaused);

    log(
      'start',
      () =>
        `Restored ${plural(clusters.length, 'set')} of related tabs and ${plural(getGroupMapping().length, 'group')}. ${describeSettings()}`
    );

    if (!isPaused && currentSettings.enabled) {
      await ensureClusteringAlarm();
    } else {
      console.log('Auto-grouping is paused or disabled, not starting alarm');
    }

    stateRestoredDone = true;
    resolveStateRestored();
    flushBufferedEvents();

    if (!isPaused && currentSettings.enabled) {
      if (hadPersistedSession) {
        scheduleDebouncedCycle();
      } else {
        await enqueueCycle(false, 'Taber starting');
      }
    }
  } catch (error) {
    reportError('Failed to initialize auto-grouping', error);
    if (!stateRestoredDone) {
      stateRestoredDone = true;
      resolveStateRestored();
      flushBufferedEvents();
    }
  }
}

async function reloadSettings(): Promise<void> {
  try {
    await stopClusteringAlarm();
    currentSettings = await loadSettings();
    isPaused = currentSettings.autogroupingPaused ?? false;
    console.log('Reloaded settings:', currentSettings);
    log('start', () => `Settings were saved. ${describeSettings()}`);

    if (!isPaused && currentSettings.enabled) {
      await ensureClusteringAlarm();
      await enqueueCycle(false, 'settings being saved');
    }
  } catch (error) {
    reportError('Failed to reload settings', error);
    throw error;
  }
}

watchOpenGroups();
watchUsageData(isApplyingGroups);
setTaberMovingCheck(isApplyingGroups);

/** What a run would do now. */
async function planRun(): Promise<PlannedRun> {
  await whenIdle();
  const { tabMetadata, history, matrix, similarityConfig } =
    await computeSimilaritySnapshot();
  const threshold = currentSettings.threshold;
  const planned = nextClusters(tabMetadata, history, {
    threshold,
    cannotLink: cannotLinkPairs(),
    similarityMatrix: matrix,
  });
  const manualAdditions = new Map(manualGroupAdditions);
  const manualRemovals = new Set(manualGroupRemovals);
  if (recognized) {
    await keepTabsWhereFound(
      recognized,
      planned,
      getGroupMapping(),
      manualAdditions,
      manualRemovals
    );
  }
  return {
    tabs: tabMetadata,
    history,
    similarityConfig,
    clusters: planned,
    threshold,
    manualAdditions,
    manualRemovals,
  };
}

/** Forgets everything Taber learned in this browser session. */
async function forgetSession(): Promise<void> {
  observer.clear();
  similarityScores = [];
  lastSimilarityMatrix = null;
  clusters = [];
  tabCreationTimes.clear();
  manualGroupAdditions.clear();
  manualGroupRemovals.clear();
  privateMustLink.clear();
  clearGroupMapping();
  recognized = undefined;
  lastCycleFingerprint = undefined;
  lastCycleCompletedAt = undefined;
  await clearSessionState();
  await clearEmbeddingCache();
}

void initializeAutoGrouping();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  wokenBy ??= `a Taber page (${message.action})`;
  const respond = (work: () => Promise<void> | void) => {
    stateRestored
      .then(() => work())
      .catch((error) => {
        reportError(`Message ${message.action} failed`, error);
        sendResponse({
          success: false,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    return true;
  };

  if (message.action === 'getEventLog') {
    return respond(() => {
      sendResponse({ events: observer.getEventLog() });
    });
  }

  if (message.action === 'getActivationHistory') {
    return respond(() => {
      const history = observer.getActivationHistory();
      sendResponse({
        history: {
          activations: Object.fromEntries(history.activations),
          switchCounts: Object.fromEntries(history.switchCounts),
        },
      });
    });
  }

  if (message.action === 'getSimilarityScores') {
    return respond(() => {
      if (lastSimilarityMatrix) {
        similarityScores = lastSimilarityMatrix.toSimilarityScores();
      }
      sendResponse({ scores: similarityScores });
    });
  }

  if (message.action === 'recalculateSimilarities') {
    return respond(async () => {
      await calculateSimilarities();
      sendResponse({ success: true, count: similarityScores.length });
    });
  }

  if (message.action === 'clear') {
    return respond(async () => {
      await forgetSession();
      await clearUsageData();
      sendResponse({ success: true });
    });
  }

  if (message.action === 'getClusters') {
    return respond(() => {
      sendResponse({ clusters });
    });
  }

  if (message.action === 'runClustering') {
    return respond(async () => {
      lastCycleFingerprint = undefined;
      await enqueueCycle(false, 'a runClustering message');
      sendResponse({ success: true, clusters });
    });
  }

  if (message.action === 'ungroupAll') {
    return respond(async () => {
      applyingGroupsCount++;
      try {
        await ungroupAll();
        clusters = [];
        manualGroupAdditions.clear();
        manualGroupRemovals.clear();
        privateMustLink.clear();
        lastingChoices = {
          mustLink: [],
          draggedIn: [],
          draggedOut: [],
        };
        await clearUserGrouping();
        await saveClusterState([]);
        await persistSessionState();
      } finally {
        applyingGroupsCount = Math.max(0, applyingGroupsCount - 1);
      }
      await countUsage('ungroupAll');
      sendResponse({ success: true });
    });
  }

  if (message.action === 'getUsageData') {
    return respond(() => {
      sendResponse({ success: true, usageData: getUsageData() });
    });
  }

  if (message.action === 'setUsageData') {
    return respond(async () => {
      await setUsageData(message.enabled === true);
      sendResponse({ success: true, usageData: getUsageData() });
    });
  }

  if (message.action === 'clearUsageData') {
    return respond(async () => {
      await clearUsageData();
      sendResponse({ success: true, usageData: getUsageData() });
    });
  }

  if (message.action === 'setDeveloperMode') {
    return respond(async () => {
      await setDeveloperMode(message.enabled === true);
      syncDebugHooks();
      log('start', describeSettings);
      sendResponse({ success: true });
    });
  }

  if (message.action === 'clearDeveloperLog') {
    return respond(async () => {
      await clearDeveloperLog();
      sendResponse({ success: true });
    });
  }

  if (message.action === 'getDiagnostics') {
    return respond(async () => {
      const result = await describeState({
        settings: currentSettings,
        isPaused,
        alarmName: ALARM_NAME,
        lastRunAt: lastCycleCompletedAt,
        tabsMovedIn: manualGroupAdditions.size,
        tabsMovedOut: manualGroupRemovals.size,
      });
      sendResponse({ success: true, result });
    });
  }

  if (message.action === 'previewGrouping') {
    return respond(async () => {
      sendResponse({
        success: true,
        result: await describeRun(await planRun()),
      });
    });
  }

  if (message.action === 'runGroupingNow') {
    return respond(async () => {
      await enqueueCycle(true, 'Run now in the developer menu');
      sendResponse({ success: true });
    });
  }

  if (message.action === 'compareTabs') {
    return respond(async () => {
      sendResponse({
        success: true,
        result: await compareTabs(
          await planRun(),
          message.tabIds,
          currentSettings.skipSites ?? []
        ),
      });
    });
  }

  if (message.action === 'resetSession') {
    return respond(async () => {
      await whenIdle();
      applyingGroupsCount++;
      try {
        await releaseManagedGroups();
        await forgetSession();
        await saveClusterState([]);
      } finally {
        applyingGroupsCount = Math.max(0, applyingGroupsCount - 1);
      }
      log(
        'start',
        () =>
          "Session data was reset. Taber's groups were taken apart so the next grouping run can group those tabs again"
      );
      sendResponse({ success: true });
    });
  }

  // Moves Taber makes itself must not count as the user regrouping tabs.
  const respondWhileMoving = (work: () => Promise<void>) =>
    respond(async () => {
      applyingGroupsCount++;
      try {
        await work();
      } finally {
        applyingGroupsCount = Math.max(0, applyingGroupsCount - 1);
      }
      sendResponse({ success: true });
    });

  if (message.action === 'minimizeGroup') {
    return respondWhileMoving(() => minimizeGroup(message.groupId));
  }

  if (message.action === 'restoreGroup') {
    return respondWhileMoving(() => restoreGroup(message.id, message.windowId));
  }

  if (message.action === 'forgetSavedGroup') {
    return respond(async () => {
      await forgetSavedGroup(message.id);
      sendResponse({ success: true });
    });
  }

  if (message.action === 'getGroupMapping') {
    return respond(() => {
      sendResponse({ mapping: getGroupMapping() });
    });
  }

  if (message.action === 'regroup') {
    return respond(async () => {
      await groupTabsNow();
      sendResponse({ success: true, clusters });
    });
  }

  if (message.action === 'pause') {
    return respond(async () => {
      await pauseAutoGrouping();
      sendResponse({ success: true });
    });
  }

  if (message.action === 'unpause') {
    return respond(async () => {
      await unpauseAutoGrouping();
      sendResponse({ success: true });
    });
  }

  if (message.action === 'renameGroup') {
    return respond(async () => {
      await renameGroup(message.groupId, message.title);
      sendResponse({ success: true });
    });
  }

  if (message.action === 'recolorGroup') {
    return respond(async () => {
      await recolorGroup(message.groupId, message.color);
      sendResponse({ success: true });
    });
  }

  if (message.action === 'getPauseState') {
    return respond(() => {
      sendResponse({ isPaused });
    });
  }

  if (message.action === 'reloadSettings') {
    return respond(async () => {
      await reloadSettings();
      sendResponse({ success: true, settings: currentSettings });
    });
  }

  if (message.action === 'getSettings') {
    return respond(() => {
      sendResponse({ settings: currentSettings });
    });
  }

  return false;
});

async function groupTabsNow(): Promise<void> {
  manualGroupRemovals.clear();
  lastingChoices = clearDragOut(lastingChoices);
  await persistLastingChoices();
  if (recognized) recognized.looseTabIds = [];
  await countUsage('regroups');
  await enqueueCycle(true, 'Group tabs now');
}

async function pauseAutoGrouping(): Promise<void> {
  isPaused = true;
  await stopClusteringAlarm();
  currentSettings.autogroupingPaused = true;
  await saveSettings(currentSettings);
  console.log('Auto-grouping paused');
  log('start', () => 'Auto-grouping was paused');
}

async function unpauseAutoGrouping(): Promise<void> {
  isPaused = false;
  currentSettings.enabled = true;
  currentSettings.autogroupingPaused = false;
  await saveSettings(currentSettings);
  await ensureClusteringAlarm();
  console.log('Auto-grouping resumed');
  log('start', () => 'Auto-grouping was turned on');
}

async function renameGroup(groupId: unknown, title: unknown): Promise<void> {
  if (typeof groupId !== 'number' || !Number.isInteger(groupId)) {
    throw new Error('Missing group');
  }
  if (typeof title !== 'string') {
    throw new Error('Missing group name');
  }
  const name = title.trim();
  if (!name) {
    throw new Error('Group name cannot be empty');
  }

  await chrome.tabGroups.update(groupId, { title: name });

  const clusterId = getGroupMapping().find(
    (mapping) => mapping.groupId === groupId
  )?.clusterId;
  if (!clusterId) {
    return;
  }

  const now = Date.now();
  clusters = clusters.map((cluster) =>
    cluster.id === clusterId
      ? { ...cluster, name, userNamed: true, updatedAt: now }
      : cluster
  );
  // saveClusterState leaves out private windows, so their names stay in memory.
  await saveClusterState(clusters);
  log('groups', () => `Renamed group ${groupId}`);
}

async function recolorGroup(groupId: unknown, color: unknown): Promise<void> {
  if (typeof groupId !== 'number' || !Number.isInteger(groupId)) {
    throw new Error('Missing group');
  }
  if (!isGroupColor(color)) {
    throw new Error('Unknown group color');
  }

  const group = await chrome.tabGroups.get(groupId);
  await chrome.tabGroups.update(groupId, { color });
  rememberAppliedColor(groupId, color, group.title || '');

  const clusterId = getGroupMapping().find(
    (mapping) => mapping.groupId === groupId
  )?.clusterId;
  if (!clusterId) {
    return;
  }

  const now = Date.now();
  clusters = clusters.map((cluster) =>
    cluster.id === clusterId
      ? { ...cluster, color, userColored: true, updatedAt: now }
      : cluster
  );
  // saveClusterState leaves out private windows, so their colors stay in memory.
  await saveClusterState(clusters);
  log('groups', () => `Recolored group ${groupId}`);
}

if (chrome.commands?.onCommand) {
  chrome.commands.onCommand.addListener((command) => {
    wokenBy ??= `a keyboard shortcut (${command})`;
    void stateRestored
      .then(async () => {
        if (command === 'toggle-pause') {
          if (isPaused) {
            await unpauseAutoGrouping();
          } else {
            await pauseAutoGrouping();
          }
          return;
        }
        if (command === 'group-tabs-now') {
          await groupTabsNow();
        }
      })
      .catch((error) =>
        reportError(`Keyboard shortcut ${command} failed`, error)
      );
  });
}

chrome.runtime.onStartup?.addListener(() => {
  sawBrowserStart = true;
});

chrome.runtime.onInstalled.addListener((details) => {
  wokenBy = `Taber or the browser being installed or updated (${details?.reason})`;
  console.log('Extension installed/updated');
});
