// Copyright 2024
// Unit tests for Group Manager

import {
  applyGroups,
  groupInWindow,
  ungroupAll,
  releaseManagedGroups,
  getGroupMapping,
  clearGroupMapping,
} from '../groupManager';
import { Cluster } from '../types';

// Mock Chrome APIs
const mockTabs: Map<number, chrome.tabs.Tab> = new Map();
const mockGroups: Map<number, chrome.tabGroups.TabGroup> = new Map();
let nextGroupId = 1;

beforeEach(() => {
  jest.clearAllMocks();
  mockTabs.clear();
  mockGroups.clear();
  nextGroupId = 1;
  clearGroupMapping();

  // Mock chrome.tabs.query
  (chrome.tabs.query as jest.Mock).mockImplementation(
    async (queryInfo?: chrome.tabs.QueryInfo) => {
      const tabs = Array.from(mockTabs.values());
      if (!queryInfo) return tabs;

      return tabs.filter((tab) => {
        if (queryInfo.windowId !== undefined) {
          return tab.windowId === queryInfo.windowId;
        }
        if (queryInfo.groupId !== undefined) {
          return tab.groupId === queryInfo.groupId;
        }
        return true;
      });
    }
  );

  // Mock chrome.tabs.get
  (chrome.tabs.get as jest.Mock).mockImplementation(async (tabId: number) => {
    const tab = mockTabs.get(tabId);
    if (!tab) {
      throw new Error(`Tab ${tabId} not found`);
    }
    return tab;
  });

  // Mock chrome.tabs.group
  (chrome.tabs.group as jest.Mock).mockImplementation(
    async (options: chrome.tabs.GroupOptions) => {
      const groupId = options.groupId ?? nextGroupId++;

      // Update tabs with new group ID
      const tabIds =
        options.tabIds === undefined
          ? []
          : Array.isArray(options.tabIds)
            ? options.tabIds
            : [options.tabIds];
      for (const tabId of tabIds) {
        const tab = mockTabs.get(tabId);
        if (tab) {
          tab.groupId = groupId;
        }
      }

      // Create group if it doesn't exist
      if (!mockGroups.has(groupId)) {
        mockGroups.set(groupId, {
          id: groupId,
          collapsed: false,
          color: 'grey' as chrome.tabGroups.ColorEnum,
          title: '',
          windowId: options.createProperties?.windowId ?? 1,
        });
      }

      return groupId;
    }
  );

  // Mock chrome.tabs.ungroup
  (chrome.tabs.ungroup as jest.Mock).mockImplementation(
    async (tabIds: number | number[]) => {
      const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
      for (const tabId of ids) {
        const tab = mockTabs.get(tabId);
        if (tab) {
          tab.groupId = chrome.tabGroups.TAB_GROUP_ID_NONE;
        }
      }
    }
  );

  // Mock chrome.tabGroups.update
  (chrome.tabGroups.update as jest.Mock).mockImplementation(
    async (
      groupId: number,
      updateProperties: chrome.tabGroups.UpdateProperties
    ) => {
      const group = mockGroups.get(groupId);
      if (!group) {
        throw new Error(`Group ${groupId} not found`);
      }

      if (updateProperties.title !== undefined) {
        group.title = updateProperties.title;
      }
      if (updateProperties.color !== undefined) {
        group.color = updateProperties.color;
      }
      if (updateProperties.collapsed !== undefined) {
        group.collapsed = updateProperties.collapsed;
      }

      return group;
    }
  );

  // Mock chrome.tabGroups.get
  (chrome.tabGroups.get as jest.Mock).mockImplementation(
    async (groupId: number) => {
      const group = mockGroups.get(groupId);
      if (!group) {
        throw new Error(`Group ${groupId} not found`);
      }
      return group;
    }
  );

  (chrome.tabGroups.query as jest.Mock).mockImplementation(async () =>
    Array.from(mockGroups.values())
  );
});

/**
 * Helper to create a mock tab
 */
function createMockTab(
  id: number,
  url: string,
  title: string,
  groupId?: number
): chrome.tabs.Tab {
  const tab: chrome.tabs.Tab = {
    id,
    url,
    title,
    index: id - 1,
    pinned: false,
    highlighted: false,
    windowId: 1,
    active: false,
    incognito: false,
    selected: false,
    discarded: false,
    autoDiscardable: true,
    groupId: groupId ?? chrome.tabGroups.TAB_GROUP_ID_NONE,
  };
  mockTabs.set(id, tab);
  return tab;
}

/**
 * Helper to create a test cluster
 */
function createCluster(
  id: string,
  tabIds: number[],
  name: string,
  color: chrome.tabGroups.ColorEnum
): Cluster {
  return {
    id,
    tabIds,
    name,
    color,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

describe('Group Manager', () => {
  describe('applyGroups', () => {
    it('should create new groups for clusters with 2+ tabs', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://github.com/repo3', 'Repo 3');

      // Create cluster
      const clusters: Cluster[] = [
        createCluster('cluster1', [1, 2, 3], 'GitHub', 'blue'),
      ];

      await applyGroups(clusters);

      // Verify tabs were grouped
      expect(chrome.tabs.group).toHaveBeenCalledWith({
        tabIds: [1, 2, 3],
        createProperties: { windowId: 1 },
      });

      // Verify group properties were set
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(expect.any(Number), {
        title: 'GitHub',
        color: 'blue',
      });
    });

    it('should not create groups for single-tab clusters', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://aws.amazon.com', 'AWS');

      // Create clusters (single tabs)
      const clusters: Cluster[] = [
        createCluster('cluster1', [1], 'GitHub', 'blue'),
        createCluster('cluster2', [2], 'AWS', 'red'),
      ];

      await applyGroups(clusters);

      // Verify no groups were created
      expect(chrome.tabs.group).not.toHaveBeenCalled();
    });

    it('should update existing groups instead of creating new ones', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://github.com/repo3', 'Repo 3');

      // Create initial cluster and apply
      const cluster1 = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster1]);

      // Clear mocks
      jest.clearAllMocks();

      // Update cluster with new tab
      const cluster2 = createCluster(
        'cluster1',
        [1, 2, 3],
        'GitHub Projects',
        'green'
      );
      await applyGroups([cluster2]);

      // Verify existing group was updated (not created)
      expect(chrome.tabs.group).toHaveBeenCalledWith({
        groupId: 1,
        tabIds: [3],
      });

      // Verify group properties were updated
      expect(chrome.tabGroups.update).toHaveBeenCalledWith(1, {
        title: 'GitHub Projects',
        color: 'green',
      });
    });

    it('should ungroup tabs removed from clusters', async () => {
      // Create tabs - initially all ungrouped
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://github.com/repo3', 'Repo 3');

      // First apply cluster with all 3 tabs
      const cluster1 = createCluster('cluster1', [1, 2, 3], 'GitHub', 'blue');
      await applyGroups([cluster1]);

      // Clear mocks
      jest.clearAllMocks();

      // Now update cluster to only have 2 tabs (tab 3 should be ungrouped)
      const cluster2 = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster2]);

      // Verify tab 3 was ungrouped
      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([3]);
    });

    it('should handle tabs that no longer exist', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      // Create cluster with a tab that doesn't exist
      const cluster = createCluster('cluster1', [1, 2, 999], 'GitHub', 'blue');

      // Should not throw error
      await expect(applyGroups([cluster])).resolves.not.toThrow();

      // Verify only existing tabs were grouped
      expect(chrome.tabs.group).toHaveBeenCalledWith({
        tabIds: [1, 2],
        createProperties: { windowId: 1 },
      });
    });

    describe('with several windows', () => {
      /** Changes the browser once the plan is made, before a group is touched. */
      const afterPlanning = (change: () => void) => {
        for (const mock of [
          chrome.tabs.query as jest.Mock,
          chrome.tabGroups.get as jest.Mock,
        ]) {
          const original = mock.getMockImplementation()!;
          mock.mockImplementation(async (query) => {
            if (typeof query === 'number' || query.windowId) change();
            return original(query);
          });
        }
      };

      beforeEach(() => {
        for (const id of [1, 2, 3]) {
          createMockTab(id, 'https://github.com/', 'Repo').windowId = 2;
        }
      });

      it('should create a group in the window its tabs are in', async () => {
        await applyGroups([createCluster('c', [1, 2], 'GitHub', 'blue')]);
        expect(chrome.tabs.group).toHaveBeenCalledWith({
          tabIds: [1, 2],
          createProperties: { windowId: 2 },
        });
      });

      it('should skip a group when a tab has moved to another window', async () => {
        afterPlanning(() => (mockTabs.get(2)!.windowId = 1));
        await applyGroups([createCluster('c', [1, 2, 3], 'GitHub', 'blue')]);
        expect(chrome.tabs.group).not.toHaveBeenCalled();
        expect(getGroupMapping()).toEqual([]);
      });

      it('should skip a group when its window has closed', async () => {
        afterPlanning(() => mockTabs.clear());
        await applyGroups([createCluster('c', [1, 2], 'GitHub', 'blue')]);
        expect(chrome.tabs.group).not.toHaveBeenCalled();
      });

      it('should add the other tabs when one has moved to another window', async () => {
        createMockTab(4, 'https://github.com/', 'Repo').windowId = 2;
        await applyGroups([createCluster('c', [1, 2], 'GitHub', 'blue')]);
        const [{ groupId }] = getGroupMapping();
        (chrome.tabs.group as jest.Mock).mockClear();

        afterPlanning(() => (mockTabs.get(3)!.windowId = 1));
        await applyGroups([createCluster('c', [1, 2, 3, 4], 'GitHub', 'blue')]);
        expect((chrome.tabs.group as jest.Mock).mock.calls).toEqual([
          [{ tabIds: [4], groupId }],
        ]);
        expect(mockTabs.get(3)!.windowId).toBe(1);
      });

      it("should name the group's window when the browser checks the focused one", async () => {
        await applyGroups([createCluster('c', [1, 2], 'GitHub', 'blue')]);
        const [{ groupId }] = getGroupMapping();
        const group = chrome.tabs.group as jest.Mock;
        const original = group.getMockImplementation()!;
        group.mockClear();
        group.mockImplementation(async (options) => {
          if (options.createProperties?.windowId !== 2) {
            throw new Error('Cannot move private tabs to non-private window');
          }
          return original(options);
        });

        await applyGroups([createCluster('c', [1, 2, 3], 'GitHub', 'blue')]);
        expect(mockTabs.get(3)).toMatchObject({ groupId, windowId: 2 });
        expect(group.mock.calls).toEqual([
          [{ tabIds: [3], groupId }],
          [{ tabIds: [3], groupId, createProperties: { windowId: 2 } }],
        ]);
      });

      it('should report the first error when naming the window fails too', async () => {
        const group = chrome.tabs.group as jest.Mock;
        group
          .mockRejectedValueOnce(new Error('Tabs cannot be edited right now'))
          .mockRejectedValueOnce(new Error('Cannot specify both options'));
        await expect(groupInWindow([1], 2, 10)).rejects.toThrow(
          'Tabs cannot be edited right now'
        );
      });

      it('should not pull a tab after a group that changed windows', async () => {
        await applyGroups([createCluster('c', [1, 2], 'GitHub', 'blue')]);
        const [{ groupId }] = getGroupMapping();
        (chrome.tabs.group as jest.Mock).mockClear();

        afterPlanning(() => (mockGroups.get(groupId)!.windowId = 1));
        await applyGroups([createCluster('c', [1, 2, 3], 'GitHub', 'blue')]);
        expect(chrome.tabs.group).not.toHaveBeenCalled();
      });
    });

    it('should skip clusters where tabs were closed', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');

      // Create cluster with tabs that don't exist
      const cluster = createCluster('cluster1', [998, 999], 'GitHub', 'blue');

      await applyGroups([cluster]);

      // Verify no groups were created (not enough valid tabs)
      expect(chrome.tabs.group).not.toHaveBeenCalled();
    });

    it('should create multiple groups for multiple clusters', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://aws.amazon.com/s3', 'S3');
      createMockTab(4, 'https://aws.amazon.com/ec2', 'EC2');

      // Create clusters
      const clusters: Cluster[] = [
        createCluster('cluster1', [1, 2], 'GitHub', 'blue'),
        createCluster('cluster2', [3, 4], 'AWS', 'red'),
      ];

      await applyGroups(clusters);

      // Verify both groups were created
      expect(chrome.tabs.group).toHaveBeenCalledTimes(2);
      expect(chrome.tabGroups.update).toHaveBeenCalledTimes(2);
    });

    it('should ungroup orphaned tabs not in any cluster', async () => {
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://example.com', 'Example');

      const cluster = createCluster('cluster1', [1, 2, 3], 'GitHub', 'blue');
      await applyGroups([cluster]);

      jest.clearAllMocks();
      (chrome.tabGroups.query as jest.Mock).mockImplementation(async () =>
        Array.from(mockGroups.values())
      );
      (chrome.tabs.query as jest.Mock).mockImplementation(
        async (queryInfo?: chrome.tabs.QueryInfo) => {
          const tabs = Array.from(mockTabs.values());
          if (!queryInfo) return tabs;
          return tabs.filter((tab) => {
            if (queryInfo.groupId !== undefined) {
              return tab.groupId === queryInfo.groupId;
            }
            return true;
          });
        }
      );
      (chrome.tabGroups.get as jest.Mock).mockImplementation(
        async (groupId: number) => {
          const group = mockGroups.get(groupId);
          if (!group) {
            throw new Error(`Group ${groupId} not found`);
          }
          return group;
        }
      );

      const shrunk = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([shrunk]);

      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([3]);
    });

    describe('when tabs of a group belong to another cluster', () => {
      const cluster = (id: string, ...tabIds: number[]) =>
        createCluster(id, tabIds, 'Tabs', 'blue');
      const groupIds = (...ids: number[]) =>
        ids.map((id) => mockTabs.get(id)!.groupId);

      beforeEach(async () => {
        for (const id of [1, 2, 3, 4]) {
          createMockTab(id, `https://site${id}.example/`, `Tab ${id}`);
        }
        await applyGroups([cluster('old', 1, 2, 3, 4)]);
        expect(new Set(groupIds(1, 2, 3, 4)).size).toBe(1);
      });

      it.each([
        ['is gone', []],
        ['has one tab left', [cluster('old', 4)]],
        ['keeps other tabs', [cluster('old', 3, 4)]],
      ])('should keep them grouped if the old one %s', async (_name, rest) => {
        await applyGroups([cluster('new', 1, 2), ...rest]);
        const [first, second] = groupIds(1, 2);
        expect(first).not.toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
        expect(second).toBe(first);
        expect(getGroupMapping()).toContainEqual({
          clusterId: 'new',
          groupId: first,
        });
      });
    });

    it('should leave a user-made group untouched', async () => {
      createMockTab(1, 'https://github.com/repo1', 'Repo 1', 7);
      createMockTab(2, 'https://github.com/repo2', 'Repo 2', 7);
      createMockTab(3, 'https://example.com', 'Example');
      mockGroups.set(7, {
        id: 7,
        collapsed: false,
        color: 'red',
        title: 'MY GROUP',
        windowId: 1,
      });

      const cluster = createCluster('cluster1', [3], 'Example', 'blue');
      await applyGroups([cluster]);

      expect(mockTabs.get(1)!.groupId).toBe(7);
      expect(mockTabs.get(2)!.groupId).toBe(7);
      expect(mockGroups.get(7)!.title).toBe('MY GROUP');
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled();
    });
  });

  describe('ungroupAll', () => {
    it('should ungroup tabs in groups Taber made', async () => {
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://aws.amazon.com', 'AWS');
      createMockTab(4, 'https://docs.aws.amazon.com', 'AWS Docs');
      createMockTab(5, 'https://example.com', 'Example');

      await applyGroups([
        createCluster('github', [1, 2], 'GitHub', 'blue'),
        createCluster('aws', [3, 4], 'AWS', 'orange'),
      ]);

      await ungroupAll();

      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([1, 2, 3, 4]);
      expect(mockTabs.get(1)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(2)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(3)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(4)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(5)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
    });

    it('should leave a group the user made', async () => {
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://violin.example/lesson', 'Violin lesson', 7);
      createMockTab(4, 'https://violin.example/bow', 'Violin bow', 7);
      mockGroups.set(7, {
        id: 7,
        collapsed: false,
        color: 'red',
        title: 'MY GROUP',
        windowId: 1,
      });

      await applyGroups([createCluster('github', [1, 2], 'GitHub', 'blue')]);
      const taberGroupId = mockTabs.get(1)!.groupId;
      (chrome.tabs.ungroup as jest.Mock).mockClear();

      await ungroupAll();

      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([1, 2]);
      expect(mockTabs.get(1)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(2)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(3)!.groupId).toBe(7);
      expect(mockTabs.get(4)!.groupId).toBe(7);
      expect(mockGroups.get(7)!.title).toBe('MY GROUP');
      expect(taberGroupId).not.toBe(7);
    });

    it('should release Taber groups and leave a group the user made', async () => {
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');
      createMockTab(3, 'https://violin.example/lesson', 'Violin lesson', 7);
      createMockTab(4, 'https://violin.example/bow', 'Violin bow', 7);
      mockGroups.set(7, {
        id: 7,
        collapsed: false,
        color: 'red',
        title: 'MY GROUP',
        windowId: 1,
      });

      await applyGroups([createCluster('github', [1, 2], 'GitHub', 'blue')]);
      (chrome.tabs.ungroup as jest.Mock).mockClear();

      await releaseManagedGroups();

      expect(chrome.tabs.ungroup).toHaveBeenCalledWith([1, 2]);
      expect(mockTabs.get(1)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(2)!.groupId).toBe(chrome.tabGroups.TAB_GROUP_ID_NONE);
      expect(mockTabs.get(3)!.groupId).toBe(7);
      expect(mockTabs.get(4)!.groupId).toBe(7);
      expect(getGroupMapping()).toEqual([]);
    });

    it('should not ungroup when only user-made groups exist', async () => {
      createMockTab(1, 'https://violin.example/lesson', 'Violin lesson', 7);
      createMockTab(2, 'https://violin.example/bow', 'Violin bow', 7);
      mockGroups.set(7, {
        id: 7,
        collapsed: false,
        color: 'red',
        title: 'MY GROUP',
        windowId: 1,
      });

      await ungroupAll();

      expect(chrome.tabs.ungroup).not.toHaveBeenCalled();
      expect(mockTabs.get(1)!.groupId).toBe(7);
      expect(mockTabs.get(2)!.groupId).toBe(7);
    });

    it('should clear group mapping', async () => {
      // Create tabs and apply groups
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      const cluster = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster]);

      // Verify mapping exists
      expect(getGroupMapping().length).toBeGreaterThan(0);

      // Ungroup all
      await ungroupAll();

      // Verify mapping is cleared
      expect(getGroupMapping().length).toBe(0);
    });

    it('should handle case with no grouped tabs', async () => {
      // Create ungrouped tabs
      createMockTab(1, 'https://example.com', 'Example');
      createMockTab(2, 'https://test.com', 'Test');

      await expect(ungroupAll()).resolves.not.toThrow();

      // Verify ungroup was not called
      expect(chrome.tabs.ungroup).not.toHaveBeenCalled();
    });
  });

  describe('getGroupMapping', () => {
    it('should return empty array initially', () => {
      const mapping = getGroupMapping();
      expect(mapping).toEqual([]);
    });

    it('should return mappings after applying groups', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      // Apply groups
      const cluster = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster]);

      // Get mapping
      const mapping = getGroupMapping();
      expect(mapping.length).toBe(1);
      expect(mapping[0].clusterId).toBe('cluster1');
      expect(mapping[0].groupId).toBe(1);
    });
  });

  describe('clearGroupMapping', () => {
    it('should clear all mappings', async () => {
      // Create tabs and apply groups
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      const cluster = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster]);

      // Verify mapping exists
      expect(getGroupMapping().length).toBeGreaterThan(0);

      // Clear mapping
      clearGroupMapping();

      // Verify mapping is cleared
      expect(getGroupMapping().length).toBe(0);
    });
  });

  describe('Error Handling', () => {
    it('should handle errors when creating groups', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      // Mock chrome.tabs.group to throw error
      (chrome.tabs.group as jest.Mock).mockRejectedValueOnce(
        new Error('Group creation failed')
      );

      const cluster = createCluster('cluster1', [1, 2], 'GitHub', 'blue');

      // Should not throw
      await expect(applyGroups([cluster])).resolves.not.toThrow();
    });

    it('should handle errors when updating groups', async () => {
      // Create tabs
      createMockTab(1, 'https://github.com/repo1', 'Repo 1');
      createMockTab(2, 'https://github.com/repo2', 'Repo 2');

      const cluster = createCluster('cluster1', [1, 2], 'GitHub', 'blue');
      await applyGroups([cluster]);

      // Mock chrome.tabGroups.update to throw error
      (chrome.tabGroups.update as jest.Mock).mockRejectedValueOnce(
        new Error('Update failed')
      );

      // Should not throw
      await expect(applyGroups([cluster])).resolves.not.toThrow();
    });
  });
});
