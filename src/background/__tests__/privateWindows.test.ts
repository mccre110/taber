// Runs the real worker against a fake browser with a private window open.
import { float32ArrayToBase64 } from '../../shared/vectorBase64';
import type { Cluster } from '../types';

const NONE = -1;
type Tab = Partial<chrome.tabs.Tab> & { id: number; groupId: number };

const originalChrome = globalThis.chrome;
let tabs: Tab[];
let groups: Map<number, { id: number; title: string; color: string }>;
let local: Record<string, any>;
let session: Record<string, any>;
let send: (message: object) => Promise<any>;
let regrouped: number;

const copy = (value: object) => JSON.parse(JSON.stringify(value));
const event = () => ({ addListener: jest.fn(), removeListener: jest.fn() });
const area = (store: () => Record<string, any>) => ({
  get: async (keys: string[]) =>
    copy(Object.fromEntries(keys.map((key) => [key, store()[key]]))),
  set: async (items: object) => {
    Object.assign(store(), copy(items));
  },
  remove: async (keys: string | string[]) => {
    for (const key of [keys].flat()) delete store()[key];
  },
});

const makeTab = (id: number, title: string, incognito = false): Tab => ({
  id,
  title,
  url: `https://example.com/${id}`,
  windowId: incognito ? 2 : 1,
  groupId: NONE,
  pinned: false,
  incognito,
});

/** Starts the worker as the browser does, keeping both storage areas. */
async function startWorker({ offscreen = false } = {}): Promise<void> {
  jest.isolateModules(() => {
    if (!offscreen) {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { setEmbedderForTests } = require('../embeddings');
      setEmbedderForTests(async (texts: string[]) =>
        texts.map(() => Float32Array.from([1, 0]))
      );
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../index');
  });
  const listener = (chrome.runtime.onMessage.addListener as jest.Mock).mock
    .lastCall![0];
  send = (message) => new Promise((resolve) => listener(message, {}, resolve));
  await send({ action: 'getClusters' });
}

const saved = () => local.clusterState as Cluster[];
/** What is saved for normal windows, without generated ids and times. */
const savedSummary = () =>
  saved().map(({ tabIds, name, color, windowId }) => ({
    tabIds,
    name,
    color,
    windowId,
  }));

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  tabs = [];
  groups = new Map();
  local = {};
  session = {};
  regrouped = 0;
  let nextGroup = 10;
  globalThis.chrome = {
    ...originalChrome,
    storage: { local: area(() => local), session: area(() => session) },
    tabs: {
      ...originalChrome.tabs,
      onCreated: event(),
      onUpdated: event(),
      onActivated: event(),
      onRemoved: event(),
      query: async () => tabs.map((tab) => ({ ...tab })),
      group: async ({ tabIds, groupId }: chrome.tabs.GroupOptions) => {
        regrouped += 1;
        const id = groupId ?? nextGroup++;
        if (!groups.has(id)) groups.set(id, { id, title: '', color: 'grey' });
        for (const tab of tabs) {
          if ([tabIds].flat().includes(tab.id)) tab.groupId = id;
        }
        return id;
      },
      ungroup: async (ids: number[]) => {
        regrouped += 1;
        for (const tab of tabs) if (ids.includes(tab.id)) tab.groupId = NONE;
      },
    },
    tabGroups: {
      TAB_GROUP_ID_NONE: NONE,
      onCreated: event(),
      onUpdated: event(),
      onRemoved: event(),
      query: async () =>
        [...groups.values()].map((group) => ({
          ...group,
          windowId: tabs.find((tab) => tab.groupId === group.id)?.windowId,
        })),
      get: async (id: number) => {
        if (!tabs.some((tab) => tab.groupId === id)) throw new Error('gone');
        return groups.get(id);
      },
      update: async (id: number, change: object) =>
        Object.assign(groups.get(id)!, change),
    },
    runtime: {
      ...originalChrome.runtime,
      onMessage: event(),
      onInstalled: event(),
      getManifest: () => ({ version: '1.0.0' }),
    },
  } as unknown as typeof chrome;
});

afterEach(() => {
  jest.restoreAllMocks();
  globalThis.chrome = originalChrome;
});

const normalTabs = () => [
  makeTab(1, 'Falcon Harbor Lantern Migration'),
  makeTab(2, 'Falcon Harbor Lantern Migration'),
];
// These share words with the normal tabs, so a shared pass would rename them.
const privateTabs = () => [
  makeTab(3, 'Falcon Harbor Quokka', true),
  makeTab(4, 'Falcon Harbor Quokka', true),
];

it('groups private tabs but saves only normal ones', async () => {
  tabs = [...privateTabs(), ...normalTabs()];
  await startWorker();
  await send({ action: 'regroup' });

  const [first, second] = tabs;
  expect(first.groupId).not.toBe(NONE);
  expect(second.groupId).toBe(first.groupId);
  expect(groups.get(first.groupId)!.title).toContain('Quokka');

  expect(saved().map(({ tabIds }) => tabIds)).toEqual([[1, 2]]);
  expect(JSON.stringify(local)).not.toMatch(/quokka/i);
});

it('saves the same normal groups whether or not private tabs are open', async () => {
  tabs = normalTabs();
  await startWorker();
  await send({ action: 'regroup' });
  const alone = savedSummary();

  tabs = [...privateTabs(), ...normalTabs()];
  groups.clear();
  local = {};
  session = {};
  await startWorker();
  await send({ action: 'regroup' });
  expect(savedSummary()).toEqual(alone);
});

it('keeps private groups in place when the worker restarts', async () => {
  tabs = [...normalTabs(), ...privateTabs()];
  await startWorker();
  await send({ action: 'regroup' });
  const before = tabs.map((tab) => tab.groupId);

  regrouped = 0;
  await startWorker();
  await send({ action: 'regroup' });
  expect(regrouped).toBe(0);
  expect(tabs.map((tab) => tab.groupId)).toEqual(before);
});

it('deletes groups an earlier version saved, even while paused', async () => {
  tabs = normalTabs();
  local = {
    clusteringSettings: { autogroupingPaused: true },
    clusterState: [
      { id: 'old', tabIds: [1, 9], name: 'Quokka Clinic', color: 'blue' },
    ],
  };
  await startWorker();
  expect(saved()).toEqual([]);
});

it('keeps a private rename out of local storage', async () => {
  tabs = [...privateTabs(), ...normalTabs()];
  await startWorker();
  await send({ action: 'regroup' });
  const privateGroup = tabs[0].groupId;
  const normalGroup = tabs[2].groupId;

  await send({
    action: 'renameGroup',
    groupId: privateGroup,
    title: 'Secret quokka plans',
  });
  await send({
    action: 'renameGroup',
    groupId: normalGroup,
    title: 'Falcon work',
  });

  expect(groups.get(privateGroup)!.title).toBe('Secret quokka plans');
  expect(groups.get(normalGroup)!.title).toBe('Falcon work');
  expect(saved().map(({ name, userNamed }) => ({ name, userNamed }))).toEqual([
    { name: 'Falcon work', userNamed: true },
  ]);
  expect(JSON.stringify(local)).not.toMatch(/quokka|Secret/i);

  await send({ action: 'regroup' });
  expect(groups.get(privateGroup)!.title).toBe('Secret quokka plans');
  expect(groups.get(normalGroup)!.title).toBe('Falcon work');
});

it('keeps a private recolor out of local storage', async () => {
  tabs = [...privateTabs(), ...normalTabs()];
  await startWorker();
  await send({ action: 'regroup' });
  const privateGroup = tabs[0].groupId;
  const normalGroup = tabs[2].groupId;

  await send({
    action: 'recolorGroup',
    groupId: privateGroup,
    color: 'pink',
  });
  await send({
    action: 'recolorGroup',
    groupId: normalGroup,
    color: 'green',
  });

  expect(groups.get(privateGroup)!.color).toBe('pink');
  expect(groups.get(normalGroup)!.color).toBe('green');
  expect(
    saved().map(({ color, userColored }) => ({ color, userColored }))
  ).toEqual([{ color: 'green', userColored: true }]);

  await send({ action: 'regroup' });
  expect(groups.get(privateGroup)!.color).toBe('pink');
  expect(groups.get(normalGroup)!.color).toBe('green');
});

it('never sends private and normal titles to the title model page together', async () => {
  const batches: string[][] = [];
  chrome.offscreen = {
    Reason: { WORKERS: 'WORKERS' },
    hasDocument: async () => true,
    createDocument: async () => {},
  } as unknown as typeof chrome.offscreen;
  chrome.runtime.sendMessage = jest.fn(
    (
      message: { type: string; texts: string[] },
      respond: (r: object) => void
    ) => {
      batches.push(message.texts);
      const vector = float32ArrayToBase64(Float32Array.from([1, 0]));
      respond({ vectors: message.texts.map(() => vector) });
    }
  ) as unknown as typeof chrome.runtime.sendMessage;
  const manyTabs = (word: string, firstId: number, incognito: boolean) =>
    Array.from({ length: 20 }, (_, index) =>
      makeTab(firstId + index, `${word} ${'x'.repeat(index)}`, incognito)
    );

  tabs = manyTabs('Falcon', 100, false);
  await startWorker({ offscreen: true });
  await send({ action: 'regroup' });
  const alone = batches.splice(0);
  expect(alone.map((batch) => batch.length)).toEqual([16, 4]);

  tabs = [...manyTabs('Quokka', 200, true), ...manyTabs('Falcon', 100, false)];
  groups.clear();
  local = {};
  session = {};
  await startWorker({ offscreen: true });
  await send({ action: 'regroup' });
  const isPrivate = (batch: string[]) => batch.join().includes('Quokka');
  expect(batches.filter((batch) => !isPrivate(batch))).toEqual(alone);
  expect(batches.filter(isPrivate).map((batch) => batch.length)).toEqual([
    16, 4,
  ]);
  expect(batches.filter(isPrivate).flat().join()).not.toContain('Falcon');
});
