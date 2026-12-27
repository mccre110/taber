// Tests recommended by the algorithm audit

import {
  calculateDomainScore,
  calculateTemporalScore,
  calculateSimilarity,
} from '../similarity';
import { extractKeywords, calculateKeywordSimilarity } from '../utils/keywords';
import { clusterTabs, updateClusters } from '../clustering';
import {
  applyGroups,
  ungroupAll,
  getGroupMapping,
  clearGroupMapping,
  loadGroupMapping,
  planGroupOperations,
} from '../groupManager';
import { TabMetadata, TabActivationHistory, Cluster } from '../types';
import { saveSessionState, loadSessionState } from '../storage';

function createTab(
  id: number,
  url: string,
  title: string,
  createdAt: number,
  keywords: string[],
  windowId = 1
): TabMetadata {
  return { id, url, title, windowId, createdAt, keywords };
}

function emptyHistory(): TabActivationHistory {
  return { activations: new Map(), switchCounts: new Map() };
}

const mockTabs: Map<number, chrome.tabs.Tab> = new Map();
const mockGroups: Map<number, chrome.tabGroups.TabGroup> = new Map();
let nextGroupId = 1;

function createMockTab(
  id: number,
  extras: Partial<chrome.tabs.Tab> = {}
): chrome.tabs.Tab {
  const tab: chrome.tabs.Tab = {
    id,
    url: extras.url ?? 'https://example.com',
    title: extras.title ?? `Tab ${id}`,
    index: id - 1,
    pinned: extras.pinned ?? false,
    highlighted: false,
    windowId: extras.windowId ?? 1,
    active: false,
    incognito: false,
    selected: false,
    discarded: false,
    autoDiscardable: true,
    groupId: extras.groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE,
  };
  mockTabs.set(id, tab);
  return tab;
}

beforeEach(() => {
  jest.clearAllMocks();
  mockTabs.clear();
  mockGroups.clear();
  nextGroupId = 1;
  clearGroupMapping();

  (chrome.tabs.query as jest.Mock).mockImplementation(
    async (queryInfo?: chrome.tabs.QueryInfo) => {
      const tabs = Array.from(mockTabs.values());
      if (!queryInfo) return tabs;
      return tabs.filter((tab) => {
        if (queryInfo.groupId !== undefined) {
          return tab.groupId === queryInfo.groupId;
        }
        if (queryInfo.windowId !== undefined) {
          return tab.windowId === queryInfo.windowId;
        }
        return true;
      });
    }
  );

  (chrome.tabs.group as jest.Mock).mockImplementation(
    async (options: chrome.tabs.GroupOptions) => {
      const tabIds = Array.isArray(options.tabIds)
        ? options.tabIds
        : options.tabIds !== undefined
          ? [options.tabIds]
          : [];
      const windows = new Set(
        tabIds.map((id) => mockTabs.get(id)?.windowId).filter(Boolean)
      );
      if (windows.size > 1) {
        throw new Error('Cannot group tabs from different windows');
      }
      const groupId = options.groupId ?? nextGroupId++;
      for (const tabId of tabIds) {
        const tab = mockTabs.get(tabId);
        if (tab) {
          tab.groupId = groupId;
          tab.pinned = false;
        }
      }
      if (!mockGroups.has(groupId)) {
        mockGroups.set(groupId, {
          id: groupId,
          collapsed: false,
          color: 'grey',
          title: '',
          windowId: mockTabs.get(tabIds[0]!)?.windowId ?? 1,
        });
      }
      return groupId;
    }
  );

  (chrome.tabs.ungroup as jest.Mock).mockImplementation(
    async (tabIds: number | number[]) => {
      const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
      for (const tabId of ids) {
        const tab = mockTabs.get(tabId);
        if (tab) tab.groupId = chrome.tabGroups.TAB_GROUP_ID_NONE;
      }
    }
  );

  (chrome.tabGroups.update as jest.Mock).mockImplementation(
    async (
      groupId: number,
      updateProperties: chrome.tabGroups.UpdateProperties
    ) => {
      const group = mockGroups.get(groupId);
      if (!group) throw new Error(`Group ${groupId} not found`);
      if (updateProperties.title !== undefined) {
        group.title = updateProperties.title;
      }
      if (updateProperties.color !== undefined) {
        group.color = updateProperties.color;
      }
      return group;
    }
  );

  (chrome.tabGroups.get as jest.Mock).mockImplementation(
    async (groupId: number) => {
      const group = mockGroups.get(groupId);
      if (!group) throw new Error(`Group ${groupId} not found`);
      return group;
    }
  );

  (chrome.tabGroups.query as jest.Mock).mockImplementation(async () =>
    Array.from(mockGroups.values())
  );
});

describe('audit scoring fixes', () => {
  it('never raises the temporal score as the gap grows', () => {
    const tab1 = createTab(1, 'https://example.com', 'A', 0, ['a']);
    let previous = 1;
    for (const gap of [0, 30_000, 90_000, 179_000, 180_000, 181_000, 400_000]) {
      const tab2 = createTab(2, 'https://example.com', 'B', gap, ['b']);
      const score = calculateTemporalScore(tab1, tab2, 180_000)!;
      expect(score).toBeLessThanOrEqual(previous);
      previous = score;
    }
  });

  it('scores empty keyword sets as 0', () => {
    expect(calculateKeywordSimilarity([], [])).toBe(0);
    expect(extractKeywords('東京の天気予報').length).toBeGreaterThan(0);
  });

  it('does not treat co.uk sites or github.io users as the same site', () => {
    const bbc = createTab(1, 'https://bbc.co.uk/news', 'BBC', 0, ['bbc']);
    const amazon = createTab(2, 'https://amazon.co.uk', 'Amazon', 0, [
      'amazon',
    ]);
    expect(calculateDomainScore(bbc, amazon)).toBe(0);

    const alice = createTab(3, 'https://alice.github.io', 'Alice', 0, [
      'alice',
    ]);
    const bob = createTab(4, 'https://bob.github.io', 'Bob', 0, ['bob']);
    expect(calculateDomainScore(alice, bob)).toBe(0);
  });

  it('treats www and bare hosts as the same site, and IPs/ports as distinct', () => {
    const www = createTab(1, 'https://www.github.com', 'GitHub', 0, ['github']);
    const bare = createTab(2, 'https://github.com', 'GitHub', 0, ['github']);
    expect(calculateDomainScore(www, bare)).toBeGreaterThanOrEqual(0.7);

    const ip1 = createTab(3, 'http://192.168.1.1', 'A', 0, ['a']);
    const ip2 = createTab(4, 'http://10.0.1.1', 'B', 0, ['b']);
    expect(calculateDomainScore(ip1, ip2)).toBe(0);

    const localA = createTab(5, 'http://localhost:3000', 'A', 0, ['a']);
    const localB = createTab(6, 'http://localhost:8080', 'B', 0, ['b']);
    expect(calculateDomainScore(localA, localB)).toBe(0);
  });

  it('does not give two YouTube videos a perfect domain score', () => {
    const a = createTab(
      1,
      'https://www.youtube.com/watch?v=aaa',
      'Video A',
      0,
      ['video']
    );
    const b = createTab(
      2,
      'https://www.youtube.com/watch?v=bbb',
      'Video B',
      0,
      ['video']
    );
    expect(calculateDomainScore(a, b)).toBeLessThan(1);
  });
});

describe('audit clustering fixes', () => {
  it('does not put tabs from different windows in one cluster', () => {
    const now = Date.now();
    const tabs = [
      createTab(1, 'https://github.com/a', 'GitHub A', now, ['github'], 1),
      createTab(2, 'https://github.com/b', 'GitHub B', now, ['github'], 2),
    ];
    const clusters = clusterTabs(tabs, emptyHistory(), { threshold: 0.3 });
    const mixed = clusters.find(
      (cluster) => cluster.tabIds.includes(1) && cluster.tabIds.includes(2)
    );
    expect(mixed).toBeUndefined();
  });

  it('keeps the larger cluster identity when clusters merge', () => {
    const now = Date.now();
    const tabs = [1, 2, 3, 4, 5, 6].map((id) =>
      createTab(id, `https://github.com/repo/${id}`, 'GitHub Repo', now, [
        'github',
        'repo',
      ])
    );
    const existing: Cluster[] = [
      {
        id: 'small',
        tabIds: [1],
        name: 'Small',
        color: 'red',
        createdAt: now,
        updatedAt: now,
      },
      {
        id: 'large',
        tabIds: [2, 3, 4, 5, 6],
        name: 'Large',
        color: 'blue',
        createdAt: now,
        updatedAt: now,
      },
    ];
    const updated = updateClusters(existing, tabs, emptyHistory(), {
      threshold: 0.3,
      groupedClusterIds: new Set(['large']),
    });
    const merged = updated.find((cluster) => cluster.tabIds.length >= 5);
    expect(merged?.id).toBe('large');
  });
});

describe('audit group manager fixes', () => {
  it('never moves tabs across windows', async () => {
    createMockTab(1, { windowId: 1, url: 'https://github.com/1' });
    createMockTab(2, { windowId: 2, url: 'https://github.com/2' });
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    expect(mockTabs.get(1)!.windowId).toBe(1);
    expect(mockTabs.get(2)!.windowId).toBe(2);
    expect(chrome.tabs.group).not.toHaveBeenCalled();
  });

  it('does not group pinned tabs', async () => {
    createMockTab(1, { pinned: true });
    createMockTab(2, { pinned: false });
    createMockTab(3, { pinned: false });
    await applyGroups([
      {
        id: 'cluster1',
        tabIds: [1, 2, 3],
        name: 'Pinned',
        color: 'blue',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    ]);
    expect(mockTabs.get(1)!.pinned).toBe(true);
    expect(mockTabs.get(1)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
  });

  it('makes no Chrome calls when a second run has no changes', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    jest.clearAllMocks();
    (chrome.tabs.query as jest.Mock).mockImplementation(async () =>
      Array.from(mockTabs.values())
    );
    (chrome.tabGroups.query as jest.Mock).mockImplementation(async () =>
      Array.from(mockGroups.values())
    );
    (chrome.tabGroups.get as jest.Mock).mockImplementation(
      async (groupId: number) => mockGroups.get(groupId)
    );

    await applyGroups([cluster]);

    expect(chrome.tabs.group).not.toHaveBeenCalled();
    expect(chrome.tabs.ungroup).not.toHaveBeenCalled();
    expect(chrome.tabGroups.update).not.toHaveBeenCalled();
  });

  it('leaves a user rename and recolour in place', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    const groupId = getGroupMapping()[0].groupId;
    mockGroups.get(groupId)!.title = 'My rename';
    mockGroups.get(groupId)!.color = 'red';

    await applyGroups([cluster]);

    expect(mockGroups.get(groupId)!.title).toBe('My rename');
    expect(mockGroups.get(groupId)!.color).toBe('red');
  });

  it('does not overwrite a color marked as user-colored', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    const groupId = getGroupMapping()[0].groupId;
    mockGroups.get(groupId)!.color = 'red';

    await applyGroups([{ ...cluster, color: 'red', userColored: true }]);

    expect(mockGroups.get(groupId)!.color).toBe('red');
  });

  it('does not overwrite a name marked as user-named', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    const groupId = getGroupMapping()[0].groupId;
    mockGroups.get(groupId)!.title = 'Portugal trip';

    await applyGroups([{ ...cluster, name: 'Portugal trip', userNamed: true }]);

    expect(mockGroups.get(groupId)!.title).toBe('Portugal trip');
  });

  it('keeps group IDs after restoring a persisted mapping', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    const mapping = getGroupMapping();
    const groupId = mapping[0].groupId;

    clearGroupMapping();
    loadGroupMapping(mapping);

    await applyGroups([cluster]);
    expect(getGroupMapping()[0].groupId).toBe(groupId);
    expect(mockTabs.get(1)!.groupId).toBe(groupId);
  });

  it('lets Ungroup All then a later apply recreate groups', async () => {
    createMockTab(1);
    createMockTab(2);
    const cluster: Cluster = {
      id: 'cluster1',
      tabIds: [1, 2],
      name: 'GitHub',
      color: 'blue',
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };
    await applyGroups([cluster]);
    await ungroupAll();
    expect(mockTabs.get(1)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);

    await applyGroups([cluster]);
    expect(mockTabs.get(1)!.groupId).not.toBe(
      chrome.tabGroups.TAB_GROUP_ID_NONE
    );
    expect(mockTabs.get(2)!.groupId).toBe(mockTabs.get(1)!.groupId);
  });
});

describe('planGroupOperations', () => {
  it('does not ungroup tabs that belong to unmanaged groups', () => {
    const operations = planGroupOperations({
      clusters: [],
      tabs: [
        { id: 1, windowId: 1, groupId: 9, pinned: false },
        { id: 2, windowId: 1, groupId: 9, pinned: false },
      ],
      groups: [{ id: 9, title: 'Mine', color: 'red', windowId: 1 }],
      mappings: [],
      lastApplied: {},
      manualAdditions: new Map(),
      manualRemovals: new Set(),
    });
    expect(operations).toEqual([]);
  });
});

describe('session persistence', () => {
  it('round-trips session state', async () => {
    await saveSessionState({
      tabCreationTimes: { '1': 123 },
      groupMappings: [{ clusterId: 'c1', groupId: 4 }],
      lastAppliedStyles: { '4': { title: 'GitHub', color: 'blue' } },
      manualGroupAdditions: {},
      manualGroupRemovals: [],
      observer: { switchCounts: {}, lastActivatedByWindow: {} },
    });
    const loaded = await loadSessionState();
    expect(loaded.tabCreationTimes['1']).toBe(123);
    expect(loaded.groupMappings[0].groupId).toBe(4);
  });
});

describe('unknown creation times', () => {
  it('does not award a free temporal score after restart', () => {
    const tab1 = {
      ...createTab(1, 'https://mail.google.com', 'Gmail', 0, ['gmail']),
      createdAtKnown: false,
    };
    const tab2 = {
      ...createTab(2, 'https://docs.google.com/document/d/abc', 'Doc', 0, [
        'doc',
      ]),
      createdAtKnown: false,
    };
    const result = calculateSimilarity(tab1, tab2, emptyHistory());
    expect(result.breakdown.temporal).toBe(0);
    expect(result.score).toBeLessThan(0.4);
  });
});
