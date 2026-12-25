import {
  AUTO_LIMIT,
  addSavedGroup,
  forgetSavedGroup,
  minimizeGroup,
  restoreGroup,
  watchOpenGroups,
} from '../savedGroups';
import type { SavedGroup } from '../../lib/saved-groups';

type Listener = (...args: unknown[]) => void;

const originalChrome = globalThis.chrome;
let tabs: Partial<chrome.tabs.Tab>[];
let groups: Partial<chrome.tabGroups.TabGroup>[];
let local: { savedGroups?: SavedGroup[] };
let session: Record<string, unknown>;
let listeners: Record<string, Listener>;
let calls: string[];
let focusedWindow: number;
let afterCreate: () => void;

const event = (name: string) => ({
  addListener: (listener: Listener) => (listeners[name] = listener),
});
const area = (store: () => Record<string, unknown>) => ({
  get: async () => ({ ...store() }),
  set: async (items: Record<string, unknown>) => {
    if ('savedGroups' in items) calls.push('save');
    Object.assign(store(), items);
  },
});
const saved = () => local.savedGroups ?? [];
const urls = (group: SavedGroup) => group.tabs.map((tab) => tab.url);

beforeEach(() => {
  jest.useFakeTimers();
  tabs = ['a', 'b', 'c'].map((name, index) => ({
    id: index + 1,
    windowId: 1,
    groupId: 10,
    url: `https://${name}.com/`,
    title: name,
  }));
  groups = [{ id: 10, title: 'Trip', color: 'red', windowId: 1 }];
  local = {};
  session = {};
  listeners = {};
  calls = [];
  focusedWindow = 1;
  afterCreate = () => {};
  let nextId = 100;
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: { randomUUID: () => `id-${nextId++}` },
  });
  globalThis.chrome = {
    storage: { local: area(() => local), session: area(() => session) },
    tabs: {
      onUpdated: event('tabUpdated'),
      onRemoved: event('tabRemoved'),
      query: async ({ groupId, windowId }: chrome.tabs.QueryInfo) =>
        tabs.filter(
          (tab) =>
            (groupId === undefined || tab.groupId === groupId) &&
            (windowId === undefined || tab.windowId === windowId)
        ),
      ungroup: async (ids: number[]) => {
        calls.push('ungroup');
        tabs.forEach((tab) => ids.includes(tab.id!) && (tab.groupId = -1));
      },
      remove: async (ids: number[]) => {
        calls.push('remove');
        tabs = tabs.filter((tab) => !ids.includes(tab.id!));
      },
      create: async ({ url, windowId }: chrome.tabs.CreateProperties) => {
        if (url?.includes('blocked')) throw new Error('blocked');
        const tab = {
          id: nextId++,
          url,
          title: url,
          windowId: windowId ?? focusedWindow,
          groupId: -1,
        };
        tabs.push(tab);
        afterCreate();
        return tab;
      },
      group: async ({ tabIds }: { tabIds: number[] }) => {
        const id = nextId++;
        tabs.forEach((tab) => tabIds.includes(tab.id!) && (tab.groupId = id));
        groups.push({ id });
        return id;
      },
    },
    tabGroups: {
      onCreated: event('groupCreated'),
      onUpdated: event('groupUpdated'),
      onRemoved: event('groupRemoved'),
      get: async (id: number) => groups.find((group) => group.id === id),
      query: async () => groups,
      update: async (id: number, change: object) =>
        Object.assign(groups.find((group) => group.id === id)!, change),
    },
  } as unknown as typeof chrome;
});

afterEach(() => {
  jest.useRealTimers();
  globalThis.chrome = originalChrome;
});

describe('minimizing and reopening', () => {
  it('saves the group before it closes any tab', async () => {
    await minimizeGroup(10);
    expect(calls).toEqual(['save', 'ungroup', 'remove']);
    expect(tabs).toEqual([]);
    expect(saved()).toMatchObject([{ title: 'Trip', color: 'red' }]);
    expect(urls(saved()[0])).toEqual([
      'https://a.com/',
      'https://b.com/',
      'https://c.com/',
    ]);
  });

  it('closes nothing when saving fails', async () => {
    chrome.storage.local.set = async () => {
      throw new Error('full');
    };
    await expect(minimizeGroup(10)).rejects.toThrow('full');
    expect(tabs).toHaveLength(3);
  });

  it('refuses a group in a private window and leaves it open', async () => {
    tabs.forEach((tab) => (tab.incognito = true));
    await expect(minimizeGroup(10)).rejects.toThrow('private');
    expect(calls).toEqual([]);
    expect(tabs).toHaveLength(3);
  });

  it('reopens the group with its name, color and tabs', async () => {
    await minimizeGroup(10);
    groups = [];
    await restoreGroup(saved()[0].id, 7);
    expect(groups).toMatchObject([{ title: 'Trip', color: 'red' }]);
    expect(tabs.map(({ url, windowId }) => [url, windowId])).toEqual([
      ['https://a.com/', 7],
      ['https://b.com/', 7],
      ['https://c.com/', 7],
    ]);
    expect(saved()).toEqual([]);
  });

  it('reopens every tab in one window when the focus changes', async () => {
    await minimizeGroup(10);
    afterCreate = () => (focusedWindow += 1);
    await restoreGroup(saved()[0].id);
    expect(tabs.map(({ windowId }) => windowId)).toEqual([1, 1, 1]);
  });

  it('keeps the group saved when a reopened tab changes windows', async () => {
    await minimizeGroup(10);
    groups = [];
    afterCreate = () => (tabs[0].windowId = 8);
    await expect(restoreGroup(saved()[0].id, 7)).rejects.toThrow('window 7');
    expect(groups).toEqual([]);
    expect(saved()).toHaveLength(1);
  });

  it('keeps tabs saved that could not be reopened', async () => {
    tabs[1].url = 'https://blocked.com/';
    await minimizeGroup(10);
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    await restoreGroup(saved()[0].id);
    log.mockRestore();
    expect(saved().map(urls)).toEqual([['https://blocked.com/']]);
  });

  it('deletes a saved group', async () => {
    await minimizeGroup(10);
    await forgetSavedGroup(saved()[0].id);
    expect(saved()).toEqual([]);
  });
});

describe('watchOpenGroups', () => {
  it('rewrites open group state when a tab title changes', async () => {
    const { watchOpenGroups } = await import('../savedGroups');
    watchOpenGroups();
    await jest.advanceTimersByTimeAsync(600);
    const before = JSON.stringify(session.openGroups);
    tabs[0].title = 'Renamed tab';
    listeners.tabUpdated(1, { title: 'Renamed tab' });
    await jest.advanceTimersByTimeAsync(600);
    expect(JSON.stringify(session.openGroups)).not.toBe(before);
    expect(
      (session.openGroups as Record<string, { tabs: { title?: string }[] }>)[
        '10'
      ].tabs[0].title
    ).toBe('Renamed tab');
  });
});

describe('groups closed in Chrome', () => {
  const closeGroup = async (close: () => void) => {
    watchOpenGroups();
    await jest.advanceTimersByTimeAsync(1000);
    close();
    listeners.tabRemoved();
    groups = [];
    listeners.groupRemoved({ id: 10 });
    await jest.advanceTimersByTimeAsync(2000);
  };

  it('keeps a group that was closed with its tabs', async () => {
    await closeGroup(() => (tabs = []));
    expect(saved()).toMatchObject([{ title: 'Trip', auto: true }]);
    expect(saved()[0].tabs).toHaveLength(3);
  });

  it('ignores a group in a private window', async () => {
    tabs.forEach((tab) => (tab.incognito = true));
    await closeGroup(() => (tabs = []));
    expect(saved()).toEqual([]);
  });

  it('ignores a group whose tabs were only ungrouped', async () => {
    await closeGroup(() => tabs.forEach((tab) => (tab.groupId = -1)));
    expect(saved()).toEqual([]);
  });

  it('drops a saved group once Chrome has it open again', async () => {
    await closeGroup(() => (tabs = []));
    tabs = ['a', 'b', 'c'].map((name, index) => ({
      id: 50 + index,
      groupId: 20,
      url: `https://${name}.com/`,
    }));
    groups = [{ id: 20, title: 'Trip', color: 'red' }];
    listeners.groupCreated();
    await jest.advanceTimersByTimeAsync(1000);
    expect(saved()).toEqual([]);
  });
});

describe('addSavedGroup', () => {
  const make = (id: number, auto?: boolean): SavedGroup => ({
    id: String(id),
    title: `Group ${id}`,
    color: 'blue',
    tabs: [{ url: `https://${id}.com/`, title: '' }],
    savedAt: id,
    auto,
  });

  it('limits automatic copies but never drops minimized groups', () => {
    let list = [make(0)];
    for (let id = 1; id <= AUTO_LIMIT + 5; id++) {
      list = addSavedGroup(list, make(id, true));
    }
    expect(list).toHaveLength(AUTO_LIMIT + 1);
    expect(list[list.length - 1].id).toBe('0');
  });

  it('replaces an older copy with the same tabs', () => {
    expect(addSavedGroup([make(1)], { ...make(1), id: 'new' })).toHaveLength(1);
  });
});
