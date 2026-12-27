// Unit tests for storage module
import {
  loadSettings,
  saveSettings,
  updateSetting,
  loadClusterState,
  saveClusterState,
  clearStorage,
  DEFAULT_SETTINGS,
  ClusteringSettings,
} from '../storage';
import { Cluster } from '../types';

// Mock chrome.storage.local
const mockStorage: { [key: string]: any } = {};

global.chrome = {
  storage: {
    local: {
      get: jest.fn((keys: string[] | string) => {
        const result: { [key: string]: any } = {};
        const keyArray = Array.isArray(keys) ? keys : [keys];
        keyArray.forEach((key) => {
          if (mockStorage[key] !== undefined) {
            result[key] = mockStorage[key];
          }
        });
        return Promise.resolve(result);
      }),
      set: jest.fn((items: { [key: string]: any }) => {
        Object.assign(mockStorage, items);
        return Promise.resolve();
      }),
      remove: jest.fn((keys: string | string[]) => {
        const keyArray = Array.isArray(keys) ? keys : [keys];
        keyArray.forEach((key) => {
          delete mockStorage[key];
        });
        return Promise.resolve();
      }),
    },
    session: {
      get: jest.fn().mockResolvedValue({}),
      set: jest.fn().mockResolvedValue(undefined),
      remove: jest.fn().mockResolvedValue(undefined),
    },
  },
} as any;

describe('storage module', () => {
  beforeEach(() => {
    // Clear mock storage before each test
    Object.keys(mockStorage).forEach((key) => delete mockStorage[key]);
    jest.clearAllMocks();
  });

  describe('loadSettings', () => {
    it('should return default settings when none exist', async () => {
      const settings = await loadSettings();
      expect(settings).toEqual(DEFAULT_SETTINGS);
    });

    it('should load saved settings', async () => {
      const savedSettings: ClusteringSettings = {
        enabled: false,
        threshold: 0.5,
        intervalSeconds: 90,
        autogroupingPaused: true,
        skipSites: [],
      };
      mockStorage['clusteringSettings'] = savedSettings;

      const settings = await loadSettings();
      expect(settings).toEqual(savedSettings);
    });

    it('should merge with defaults for missing properties', async () => {
      mockStorage['clusteringSettings'] = {
        threshold: 0.5,
      };

      const settings = await loadSettings();
      expect(settings.threshold).toBe(0.5);
      expect(settings.enabled).toBe(DEFAULT_SETTINGS.enabled);
      expect(settings.intervalSeconds).toBe(DEFAULT_SETTINGS.intervalSeconds);
      expect(settings.skipSites).toEqual([]);
    });

    it('should keep a saved skip-sites list', async () => {
      mockStorage['clusteringSettings'] = {
        ...DEFAULT_SETTINGS,
        skipSites: ['mail.google.com', 'calendar.google.com'],
      };

      const settings = await loadSettings();
      expect(settings.skipSites).toEqual([
        'mail.google.com',
        'calendar.google.com',
      ]);
    });

    it('should handle storage errors gracefully', async () => {
      (chrome.storage.local.get as jest.Mock).mockRejectedValueOnce(
        new Error('Storage error')
      );

      const settings = await loadSettings();
      expect(settings).toEqual(DEFAULT_SETTINGS);
    });
  });

  describe('saveSettings', () => {
    it('should save settings to storage', async () => {
      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.45,
        intervalSeconds: 75,
        autogroupingPaused: false,
        skipSites: [],
      };

      await saveSettings(settings);

      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        clusteringSettings: settings,
      });
      expect(mockStorage['clusteringSettings']).toEqual(settings);
    });

    it('should validate threshold (clamp to 0.3-0.6)', async () => {
      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.8, // Too high
        intervalSeconds: 60,
        autogroupingPaused: false,
        skipSites: [],
      };

      await saveSettings(settings);

      expect(mockStorage['clusteringSettings'].threshold).toBe(0.6);
    });

    it('should validate threshold (clamp to 0.3-0.6) - lower bound', async () => {
      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.1, // Too low
        intervalSeconds: 60,
        autogroupingPaused: false,
        skipSites: [],
      };

      await saveSettings(settings);

      expect(mockStorage['clusteringSettings'].threshold).toBe(0.3);
    });

    it('should validate intervalSeconds (clamp to 30-300)', async () => {
      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.4,
        intervalSeconds: 500, // Too high
        autogroupingPaused: false,
        skipSites: [],
      };

      await saveSettings(settings);

      expect(mockStorage['clusteringSettings'].intervalSeconds).toBe(300);
    });

    it('should validate intervalSeconds (clamp to 30-300) - lower bound', async () => {
      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.4,
        intervalSeconds: 10, // Too low
        autogroupingPaused: false,
        skipSites: [],
      };

      await saveSettings(settings);

      expect(mockStorage['clusteringSettings'].intervalSeconds).toBe(30);
    });

    it('should throw error on storage failure', async () => {
      (chrome.storage.local.set as jest.Mock).mockRejectedValueOnce(
        new Error('Storage error')
      );

      const settings: ClusteringSettings = {
        enabled: true,
        threshold: 0.4,
        intervalSeconds: 60,
        autogroupingPaused: false,
        skipSites: [],
      };

      await expect(saveSettings(settings)).rejects.toThrow('Storage error');
    });
  });

  describe('updateSetting', () => {
    it('should update a specific setting', async () => {
      mockStorage['clusteringSettings'] = { ...DEFAULT_SETTINGS };

      await updateSetting('threshold', 0.5);

      expect(mockStorage['clusteringSettings'].threshold).toBe(0.5);
      expect(mockStorage['clusteringSettings'].enabled).toBe(
        DEFAULT_SETTINGS.enabled
      );
    });

    it('should validate when updating threshold', async () => {
      mockStorage['clusteringSettings'] = { ...DEFAULT_SETTINGS };

      await updateSetting('threshold', 0.9);

      expect(mockStorage['clusteringSettings'].threshold).toBe(0.6);
    });
  });

  describe('loadClusterState', () => {
    it('should return empty array when no clusters exist', async () => {
      const clusters = await loadClusterState();
      expect(clusters).toEqual([]);
    });

    it('should load saved cluster state', async () => {
      const savedClusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2, 3],
          name: 'GitHub Tasks',
          color: 'blue',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          incognito: false,
        },
        {
          id: 'cluster-2',
          tabIds: [4, 5],
          name: 'AWS Console',
          color: 'red',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          incognito: false,
        },
      ];
      mockStorage['clusterState'] = savedClusters;

      const clusters = await loadClusterState();
      expect(clusters).toEqual(savedClusters);
    });

    it('should handle storage errors gracefully', async () => {
      (chrome.storage.local.get as jest.Mock).mockRejectedValueOnce(
        new Error('Storage error')
      );

      const clusters = await loadClusterState();
      expect(clusters).toEqual([]);
    });
  });

  describe('clusters from private windows', () => {
    const cluster = (id: string, incognito?: boolean): Cluster => ({
      id,
      tabIds: [1, 2],
      name: id,
      color: 'blue',
      createdAt: 1,
      updatedAt: 1,
      incognito,
    });

    it('should never be saved', async () => {
      await saveClusterState([
        cluster('normal', false),
        cluster('private', true),
        cluster('unknown'),
      ]);
      expect(mockStorage['clusterState']).toEqual([cluster('normal', false)]);
    });

    it('should be deleted when an earlier version saved them', async () => {
      const { incognito: _unmarked, ...old } = cluster('old');
      mockStorage['clusterState'] = [old, cluster('normal', false)];

      expect(await loadClusterState()).toEqual([cluster('normal', false)]);
      expect(mockStorage['clusterState']).toEqual([cluster('normal', false)]);
    });

    it('should not rewrite storage when there are none', async () => {
      mockStorage['clusterState'] = [cluster('normal', false)];
      await loadClusterState();
      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });
  });

  describe('saveClusterState', () => {
    it('should save cluster state to storage', async () => {
      const clusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2, 3],
          name: 'GitHub Tasks',
          color: 'blue',
          createdAt: Date.now(),
          updatedAt: Date.now(),
          incognito: false,
        },
      ];

      await saveClusterState(clusters);

      expect(chrome.storage.local.set).toHaveBeenCalledWith({
        clusterState: clusters,
      });
      expect(mockStorage['clusterState']).toEqual(clusters);
    });

    it('should save empty array when clearing prior clusters', async () => {
      mockStorage['clusterState'] = [
        {
          id: 'cluster-1',
          tabIds: [1],
          name: 'Old',
          color: 'grey',
          createdAt: 1,
          updatedAt: 1,
        },
      ];

      await saveClusterState([]);

      expect(mockStorage['clusterState']).toEqual([]);
    });

    it('saves when windowId, userNamed, or userColored changes', async () => {
      const base: Cluster = {
        id: 'cluster-1',
        tabIds: [1, 2],
        name: 'Work',
        color: 'blue',
        createdAt: 1000,
        updatedAt: 1000,
        windowId: 1,
        userNamed: false,
        incognito: false,
      };
      mockStorage['clusterState'] = [base];

      await saveClusterState([{ ...base, windowId: 2 }]);
      expect(mockStorage['clusterState']).toEqual([{ ...base, windowId: 2 }]);

      await saveClusterState([{ ...base, windowId: 2, userNamed: true }]);
      expect(mockStorage['clusterState']).toEqual([
        { ...base, windowId: 2, userNamed: true },
      ]);

      await saveClusterState([
        { ...base, windowId: 2, userNamed: true, userColored: true },
      ]);
      expect(mockStorage['clusterState']).toEqual([
        {
          ...base,
          windowId: 2,
          userNamed: true,
          userColored: true,
        },
      ]);
    });

    it('skips writing when only updatedAt changed', async () => {
      const clusters: Cluster[] = [
        {
          id: 'cluster-1',
          tabIds: [1, 2, 3],
          name: 'GitHub Tasks',
          color: 'blue',
          createdAt: 1000,
          updatedAt: 1000,
          incognito: false,
        },
      ];
      mockStorage['clusterState'] = clusters;
      (chrome.storage.local.set as jest.Mock).mockClear();

      await saveClusterState([
        {
          ...clusters[0],
          updatedAt: 9000,
        },
      ]);

      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

    it('skips writing when only a private cluster changed', async () => {
      const normal: Cluster = {
        id: 'normal',
        tabIds: [1, 2],
        name: 'Work',
        color: 'blue',
        createdAt: 1,
        updatedAt: 1,
        incognito: false,
      };
      mockStorage['clusterState'] = [normal];

      await saveClusterState([
        normal,
        { ...normal, id: 'private', tabIds: [3, 4], incognito: true },
      ]);

      expect(chrome.storage.local.set).not.toHaveBeenCalled();
    });

    it('should throw error on storage failure', async () => {
      mockStorage['clusterState'] = [];
      (chrome.storage.local.set as jest.Mock).mockRejectedValueOnce(
        new Error('Storage error')
      );

      await expect(
        saveClusterState([
          {
            id: 'cluster-1',
            tabIds: [1],
            name: 'New',
            color: 'blue',
            createdAt: 1,
            updatedAt: 1,
            incognito: false,
          },
        ])
      ).rejects.toThrow('Storage error');
    });
  });

  describe('clearStorage', () => {
    it('should clear all stored data', async () => {
      mockStorage['clusteringSettings'] = { ...DEFAULT_SETTINGS };
      mockStorage['clusterState'] = [];

      await clearStorage();

      expect(chrome.storage.local.remove).toHaveBeenCalledWith([
        'clusteringSettings',
        'clusterState',
        'userGrouping',
      ]);
      expect(mockStorage['clusteringSettings']).toBeUndefined();
      expect(mockStorage['clusterState']).toBeUndefined();
    });

    it('should throw error on storage failure', async () => {
      (chrome.storage.local.remove as jest.Mock).mockRejectedValueOnce(
        new Error('Storage error')
      );

      await expect(clearStorage()).rejects.toThrow('Storage error');
    });
  });
});
