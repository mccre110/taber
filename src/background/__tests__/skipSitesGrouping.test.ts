/** Worker-level test that skip sites stay out of auto-grouping. */

jest.mock('../embeddings', () => ({
  ...jest.requireActual('../embeddings'),
  embedTabs: jest.fn(async (tabs: { id: number }[]) => {
    return new Map(tabs.map((tab) => [tab.id, new Float32Array([1, 0])]));
  }),
}));

const NONE = -1;
type Listener = (...args: unknown[]) => void;

interface FakeTab {
  id: number;
  title: string;
  url: string;
  windowId: number;
  groupId: number;
  pinned: boolean;
  incognito: boolean;
}

let tabs: FakeTab[];
let groups: { id: number; title: string; color: string; windowId: number }[];
let listeners: Record<string, Listener[]>;
let local: Record<string, unknown>;
let session: Record<string, unknown>;
let nextId: number;

const emit = (event: string, ...args: unknown[]) =>
  (listeners[event] ?? []).forEach((listener) => listener(...args));
const event = (name: string) => ({
  addListener: (listener: Listener) => {
    listeners[name] = [...(listeners[name] ?? []), listener];
  },
  removeListener: () => {},
});

function moveTabs(tabIds: number | number[], groupId: number) {
  for (const tab of tabs.filter(({ id }) => [tabIds].flat().includes(id))) {
    tab.groupId = groupId;
  }
  groups = groups.filter(({ id }) => tabs.some((tab) => tab.groupId === id));
}

const area = (store: () => Record<string, unknown>) => ({
  get: async (keys: string | string[]) =>
    JSON.parse(
      JSON.stringify(
        Object.fromEntries(
          [keys]
            .flat()
            .filter((key) => key in store())
            .map((key) => [key, store()[key]])
        )
      )
    ),
  set: async (items: object) => {
    Object.assign(store(), JSON.parse(JSON.stringify(items)));
  },
  remove: async (keys: string | string[]) => {
    [keys].flat().forEach((key) => delete store()[key]);
  },
});

const fakeChrome = () => ({
  tabs: {
    query: async () => tabs.map((tab) => ({ ...tab })),
    get: async (id: number) => ({ ...tabs.find((tab) => tab.id === id) }),
    group: async (options: { tabIds: number | number[]; groupId?: number }) => {
      const groupId = options.groupId ?? nextId++;
      if (options.groupId === undefined) {
        groups.push({ id: groupId, title: '', color: 'grey', windowId: 1 });
      }
      moveTabs(options.tabIds, groupId);
      return groupId;
    },
    ungroup: async (tabIds: number | number[]) => moveTabs(tabIds, NONE),
    onCreated: event('tabs.onCreated'),
    onActivated: event('tabs.onActivated'),
    onRemoved: event('tabs.onRemoved'),
    onUpdated: event('tabs.onUpdated'),
    onMoved: event('tabs.onMoved'),
    onAttached: event('tabs.onAttached'),
    onDetached: event('tabs.onDetached'),
  },
  tabGroups: {
    TAB_GROUP_ID_NONE: NONE,
    get: async (id: number) => ({ ...groups.find((group) => group.id === id) }),
    query: async () => groups.map((group) => ({ ...group })),
    update: async (id: number, change: object) => {
      const group = groups.find((candidate) => candidate.id === id)!;
      Object.assign(group, change);
      return { ...group };
    },
    onCreated: event('tabGroups.onCreated'),
    onUpdated: event('tabGroups.onUpdated'),
    onRemoved: event('tabGroups.onRemoved'),
  },
  storage: {
    local: area(() => local),
    session: area(() => session),
    onChanged: event('storage.onChanged'),
  },
  alarms: {
    create: async () => {},
    clear: async () => true,
    get: async () => undefined,
    onAlarm: event('alarms.onAlarm'),
  },
  runtime: {
    getURL: (path: string) => `chrome-extension://taber/${path}`,
    getManifest: () => ({ version: '1.0.0' }),
    onMessage: event('runtime.onMessage'),
    onInstalled: event('runtime.onInstalled'),
  },
  windows: { getCurrent: async () => ({ id: 1 }) },
  offscreen: undefined,
});

const wait = (ms = 2000) => jest.advanceTimersByTimeAsync(ms);
const originalChrome = global.chrome;

async function startWorker() {
  listeners = {};
  jest.resetModules();
  await import('../index');
  await wait(100);
}

async function send(message: object) {
  const sendResponse = jest.fn();
  emit('runtime.onMessage', message, {}, sendResponse);
  await wait(200);
  return sendResponse.mock.calls.at(-1)?.[0];
}

const groupOf = (id: number) => tabs.find((tab) => tab.id === id)!.groupId;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  tabs = [
    {
      id: 1,
      title: 'Inbox thread',
      url: 'https://mail.google.com/mail/u/0/#inbox',
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
    },
    {
      id: 2,
      title: 'Inbox thread',
      url: 'https://mail.google.com/mail/u/0/#inbox/2',
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
    },
    {
      id: 3,
      title: 'Project notes',
      url: 'https://docs.example/a',
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
    },
    {
      id: 4,
      title: 'Project notes',
      url: 'https://docs.example/b',
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
    },
  ];
  groups = [];
  local = {
    clusteringSettings: {
      enabled: true,
      threshold: 0.325,
      intervalSeconds: 60,
      autogroupingPaused: false,
      skipSites: [],
    },
  };
  session = {};
  nextId = 10;
  global.chrome = fakeChrome() as unknown as typeof chrome;
  await startWorker();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  global.chrome = originalChrome;
});

describe('skip sites in grouping', () => {
  it('groups matching tabs when the skip list is empty', async () => {
    await send({ action: 'regroup' });
    await wait(6000);
    expect(groupOf(1)).not.toBe(NONE);
    expect(groupOf(1)).toBe(groupOf(2));
    expect(groupOf(3)).not.toBe(NONE);
    expect(groupOf(3)).toBe(groupOf(4));
  });

  it('leaves listed hosts ungrouped and still groups the rest', async () => {
    local.clusteringSettings = {
      ...(local.clusteringSettings as object),
      skipSites: ['mail.google.com'],
    };
    await send({ action: 'reloadSettings' });
    await send({ action: 'regroup' });
    await wait(6000);
    expect(groupOf(1)).toBe(NONE);
    expect(groupOf(2)).toBe(NONE);
    expect(groupOf(3)).not.toBe(NONE);
    expect(groupOf(3)).toBe(groupOf(4));
  });
});
