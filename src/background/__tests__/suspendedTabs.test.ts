// Runs the real worker against a fake browser that, like Chrome, gives a tab a
// new id when it suspends it and refuses calls that use the old one.
import type { SessionState } from '../storage';
import type { Cluster } from '../types';

const NONE = -1;
const BREAD = ['Bread recipe', 'Bread baking', 'Bread scoring'];
const TITLES = [...BREAD, 'Quarterly taxes'];

interface FakeTab {
  id: number;
  title: string;
  url: string;
  windowId: number;
  groupId: number;
  pinned: boolean;
  incognito: boolean;
  discarded: boolean;
}
type Listener = (...args: unknown[]) => void;

let tabs: FakeTab[];
let groups: chrome.tabGroups.TabGroup[];
let listeners: Record<string, Listener[]>;
let local: Record<string, any>;
let session: Record<string, any>;
let nextId: number;
let goneIds: number[];
let embed: jest.Mock;
/** Runs before and after each call to the browser. */
let onCall: (() => void) | undefined;

const emit = (name: string, ...args: unknown[]) =>
  (listeners[name] ?? []).forEach((listener) => listener(...args));
const event = (name: string) => ({
  addListener: (listener: Listener) =>
    (listeners[name] = [...(listeners[name] ?? []), listener]),
  removeListener: () => {},
});
const copy = (value: unknown) => JSON.parse(JSON.stringify(value));

const call =
  <A extends unknown[], R>(work: (...args: A) => R) =>
  async (...args: A): Promise<R> => {
    onCall?.();
    const result = work(...args);
    onCall?.();
    return result;
  };

const area = (store: () => Record<string, unknown>) => ({
  get: async (keys: string | string[]) =>
    copy(
      Object.fromEntries(
        [keys]
          .flat()
          .filter((key) => key in store())
          .map((key) => [key, store()[key]])
      )
    ),
  set: async (items: object) => {
    Object.assign(store(), copy(items));
  },
  remove: async (keys: string | string[]) => {
    [keys].flat().forEach((key) => delete store()[key]);
  },
});

function getTab(id: number): FakeTab {
  const tab = tabs.find((candidate) => candidate.id === id);
  if (!tab) throw new Error(`No tab with id: ${id}.`);
  return tab;
}

function dropEmptyGroups() {
  const empty = groups.filter(({ id }) => !tabs.some((t) => t.groupId === id));
  groups = groups.filter((group) => !empty.includes(group));
  empty.forEach((group) => emit('tabGroups.onRemoved', group));
}

function moveTabs(tabIds: number | number[], groupId: number) {
  for (const tab of [tabIds].flat().map(getTab)) {
    if (tab.groupId === groupId) continue;
    tab.groupId = groupId;
    emit('tabs.onUpdated', tab.id, { groupId }, tab);
  }
  dropEmptyGroups();
}

function closeTabs(tabIds: number | number[]) {
  for (const tab of [tabIds].flat().map(getTab)) {
    tabs = tabs.filter((other) => other !== tab);
    emit('tabs.onRemoved', tab.id, { windowId: tab.windowId });
  }
  dropEmptyGroups();
}

function suspend(...suspended: FakeTab[]) {
  for (const tab of suspended) {
    const oldId = tab.id;
    goneIds.push(oldId);
    tab.id = nextId++;
    tab.discarded = true;
    emit('tabs.onReplaced', tab.id, oldId);
    emit('tabs.onUpdated', tab.id, { discarded: true }, tab);
  }
}

const activate = (tab: FakeTab) =>
  emit('tabs.onActivated', { tabId: tab.id, windowId: tab.windowId });

const fakeChrome = () => ({
  tabs: {
    query: call((query: { groupId?: number; windowId?: number } = {}) =>
      tabs
        .filter(
          (tab) =>
            (query.groupId === undefined || tab.groupId === query.groupId) &&
            (query.windowId === undefined || tab.windowId === query.windowId)
        )
        .map((tab) => ({ ...tab }))
    ),
    get: call((id: number) => ({ ...getTab(id) })),
    group: call((options: { tabIds: number[]; groupId?: number }) => {
      const members = options.tabIds.map(getTab);
      const groupId = options.groupId ?? nextId++;
      if (options.groupId === undefined) {
        groups.push({
          id: groupId,
          title: '',
          color: 'grey',
          collapsed: false,
          windowId: members[0].windowId,
        } as chrome.tabGroups.TabGroup);
      }
      moveTabs(options.tabIds, groupId);
      return groupId;
    }),
    ungroup: call((tabIds: number | number[]) => moveTabs(tabIds, NONE)),
    remove: call(closeTabs),
    // Suspended tabs must stay suspended.
    update: jest.fn(),
    reload: jest.fn(),
    ...Object.fromEntries(
      ['onCreated', 'onActivated', 'onRemoved', 'onUpdated', 'onReplaced'].map(
        (name) => [name, event(`tabs.${name}`)]
      )
    ),
  },
  tabGroups: {
    TAB_GROUP_ID_NONE: NONE,
    query: call(() => groups.map((group) => ({ ...group }))),
    get: call((id: number) => {
      const group = groups.find((candidate) => candidate.id === id);
      if (!group) throw new Error(`No group with id: ${id}.`);
      return { ...group };
    }),
    update: call((id: number, change: object) => {
      const group = groups.find((candidate) => candidate.id === id)!;
      Object.assign(group, change);
      emit('tabGroups.onUpdated', { ...group });
      return { ...group };
    }),
    onCreated: event('tabGroups.onCreated'),
    onUpdated: event('tabGroups.onUpdated'),
    onRemoved: event('tabGroups.onRemoved'),
  },
  storage: { local: area(() => local), session: area(() => session) },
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
});

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

/** Starts a new worker. Events emitted before it has loaded still reach it. */
async function importWorker() {
  listeners = {};
  jest.resetModules();
  const { setEmbedderForTests } = await import('../embeddings');
  setEmbedderForTests(embed);
  await import('../index');
}

async function send(message: object) {
  const respond = jest.fn();
  emit('runtime.onMessage', message, {}, respond);
  await wait(200);
  return respond.mock.calls.at(-1)?.[0];
}

/** The next timed check, with something changed so that it is not skipped. */
async function nextRun() {
  await wait(5000);
  tabs.at(-1)!.title += '!';
  emit('alarms.onAlarm', { name: 'taber-clustering' });
  await wait(5000);
}

const state = () => session.taberSessionState as SessionState;
const placement = () => tabs.map((tab) => tab.groupId);

/** Everything saved, apart from the hash and the log. */
function savedText(): string {
  const { developerLog: _log, taberSessionState, ...rest } = session;
  const { lastCycleFingerprint: _hash, ...saved } = taberSessionState;
  return JSON.stringify([local, rest, saved]);
}

function expectNoOldIds() {
  expect(goneIds.length).toBeGreaterThan(0);
  for (const id of goneIds) {
    expect(savedText()).not.toMatch(new RegExp(`\\b${id}\\b`));
  }
}

const originalChrome = global.chrome;

function openTabs(incognito: boolean) {
  tabs = TITLES.map((title, index) => ({
    id: 7001 + index,
    title,
    url: `https://site${index}.example/`,
    windowId: 1,
    groupId: NONE,
    pinned: false,
    incognito,
    discarded: false,
  }));
}

beforeEach(() => {
  jest.useFakeTimers();
  for (const method of ['log', 'warn', 'error'] as const) {
    jest.spyOn(console, method).mockImplementation(() => {});
  }
  openTabs(false);
  groups = [];
  local = {};
  session = {};
  nextId = 8001;
  goneIds = [];
  onCall = undefined;
  embed = jest.fn(async (texts: string[]) => {
    onCall?.();
    return texts.map((text) =>
      Float32Array.from(
        text.startsWith('Bread')
          ? [1, 0]
          : text.startsWith('Quarterly')
            ? [0, 1]
            : [-1, 0]
      )
    );
  });
  global.chrome = fakeChrome() as unknown as typeof chrome;
});

afterEach(() => {
  expect(chrome.tabs.update).not.toHaveBeenCalled();
  expect(chrome.tabs.reload).not.toHaveBeenCalled();
  jest.useRealTimers();
  jest.restoreAllMocks();
  global.chrome = originalChrome;
});

describe.each([
  ['normal', false],
  ['private', true],
])('suspended tabs in a %s window', (_name, incognito) => {
  let groupId: number;

  beforeEach(async () => {
    openTabs(incognito);
    await importWorker();
    await wait(5000);
    [{ id: groupId }] = groups;
    expect(placement()).toEqual([groupId, groupId, groupId, NONE]);
    Object.assign(groups[0], { title: 'My trip', collapsed: true });
  });

  const expectSameGroup = () => {
    expect(placement()).toEqual([groupId, groupId, groupId, NONE]);
    expect(groups).toEqual([
      expect.objectContaining({
        id: groupId,
        title: 'My trip',
        collapsed: true,
      }),
    ]);
    expect(state().manualGroupAdditions).toEqual({});
    expect(state().manualGroupRemovals).toEqual([]);
    expectNoOldIds();
  };

  it('keep their group, its name and its collapsed state', async () => {
    embed.mockClear();
    suspend(...tabs);
    await wait(1000);
    expectNoOldIds();
    emit('alarms.onAlarm', { name: 'taber-clustering' });
    await wait(5000);
    expectSameGroup();
    // Title vectors are kept by title, so no title is computed again.
    expect(embed).not.toHaveBeenCalled();
  });

  it('keep their group when suspended again after waking', async () => {
    suspend(...tabs);
    await nextRun();
    tabs.forEach((tab) => {
      tab.discarded = false;
      emit('tabs.onUpdated', tab.id, { discarded: false }, tab);
    });
    await nextRun();
    expectSameGroup();
    suspend(...tabs);
    suspend(...tabs);
    await nextRun();
    expectSameGroup();
  });

  it('keep their group when their suspension wakes the worker', async () => {
    await importWorker();
    suspend(...tabs);
    await nextRun();
    expectSameGroup();
  });

  it('are saved with their new ids while paused', async () => {
    await send({ action: 'pause' });
    await importWorker();
    suspend(...tabs);
    await wait(1000);
    expectNoOldIds();
  });

  it.each([
    ['awake', async () => {}],
    ['starting', importWorker],
  ])(
    'stay where the user put them, with the worker %s',
    async (_when, prepare) => {
      await prepare();
      moveTabs(tabs[0].id, NONE);
      moveTabs(tabs[3].id, groupId);
      suspend(...tabs);
      await nextRun();
      const expected = [NONE, groupId, groupId, groupId];
      expect(placement()).toEqual(expected);
      expect(state().manualGroupRemovals).toEqual([tabs[0].id]);
      expect(state().manualGroupAdditions).toEqual({ [tabs[3].id]: groupId });
      expectNoOldIds();

      suspend(...tabs);
      await nextRun();
      expect(placement()).toEqual(expected);
    }
  );
});

describe('tabs suspended during a run', () => {
  /** Repeats a test with the bread tabs suspended at each call in turn. */
  async function atEveryCall(
    prepare: () => Promise<void>,
    run: () => Promise<void>,
    check: () => void
  ) {
    for (let position = 0; ; position++) {
      openTabs(false);
      groups = [];
      local = {};
      session = {};
      await prepare();

      let calls = 0;
      onCall = () => {
        if (calls++ === position) suspend(...tabs.slice(0, 3));
      };
      await run();
      onCall = undefined;
      if (calls <= position) {
        expect(position).toBeGreaterThan(10);
        return;
      }

      await nextRun();
      try {
        check();
        expect(state().manualGroupAdditions).toEqual({});
        expect(state().manualGroupRemovals).toEqual([]);
        expectNoOldIds();
      } catch (error) {
        throw new Error(`Suspended at call ${position}: ${error}`);
      }
    }
  }

  const start = async () => {
    await importWorker();
    await wait(5000);
  };
  const regroup = async () => {
    await send({ action: 'regroup' });
    await wait(5000);
  };

  it('are grouped by the first run', async () => {
    await atEveryCall(
      async () => {},
      start,
      () => {
        expect(groups).toHaveLength(1);
        const [{ id }] = groups;
        expect(placement()).toEqual([id, id, id, NONE]);
      }
    );
  });

  it('keep the group they had', async () => {
    let groupId: number;
    await atEveryCall(
      async () => {
        await start();
        [{ id: groupId }] = groups;
        Object.assign(groups[0], { title: 'My trip', collapsed: true });
      },
      regroup,
      () => {
        expect(placement()).toEqual([groupId, groupId, groupId, NONE]);
        expect(groups).toEqual([
          expect.objectContaining({ title: 'My trip', collapsed: true }),
        ]);
      }
    );
  });

  it('join the group that the run adds them to', async () => {
    let groupId: number;
    await atEveryCall(
      async () => {
        tabs[2].title = 'Something else';
        await start();
        [{ id: groupId }] = groups;
        expect(tabs[2].groupId).toBe(NONE);
        tabs[2].title = BREAD[2];
      },
      regroup,
      () => expect(placement()).toEqual([groupId, groupId, groupId, NONE])
    );
  });

  it('leave the group that the run takes them out of', async () => {
    let groupId: number;
    await atEveryCall(
      async () => {
        await start();
        [{ id: groupId }] = groups;
        tabs[2].title = 'Something else';
      },
      regroup,
      () => expect(placement()).toEqual([groupId, groupId, NONE, NONE])
    );
  });
});

describe('what else follows a new tab id', () => {
  beforeEach(async () => {
    await importWorker();
    await wait(5000);
  });

  it('keeps the switch history', async () => {
    const [first, second] = tabs;
    activate(first);
    await wait(2000);
    activate(second);
    // Suspended before the switch counts, and Chrome reports the active tab as
    // activated again under its new id.
    suspend(first, second);
    activate(second);
    await wait(2000);

    const pair = `${first.id}-${second.id}`;
    const { history } = await send({ action: 'getActivationHistory' });
    expect(Object.keys(history.switchCounts)).toEqual([pair]);
    expect(Object.keys(history.activations).map(Number)).toEqual([
      first.id,
      second.id,
    ]);
    const { events } = await send({ action: 'getEventLog' });
    for (const { tabId } of events) expect(goneIds).not.toContain(tabId);
    suspend(second);
    await wait(1000);
    expect(Object.keys(state().observer.switchCounts)).toEqual([
      `${first.id}-${second.id}`,
    ]);
    expectNoOldIds();
  });

  describe('usage totals', () => {
    beforeEach(() => send({ action: 'setUsageData', enabled: true }));

    const NO_CHANGES = {
      tabsMovedOut: 0,
      tabsMovedIn: 0,
      groupsUngrouped: 0,
      groupsRenamed: 0,
      tabsGrouped: 3,
    };

    it('do not count a suspension', async () => {
      suspend(...tabs);
      await nextRun();
      await importWorker();
      suspend(...tabs);
      await nextRun();
      expect(local.usageData).toMatchObject(NO_CHANGES);
      expectNoOldIds();
    });

    it('still count what the user does to suspended tabs', async () => {
      suspend(...tabs);
      await wait(100);
      moveTabs(tabs[0].id, NONE);
      suspend(...tabs);
      await wait(2000);
      expect(local.usageData).toMatchObject({ ...NO_CHANGES, tabsMovedOut: 1 });

      suspend(...tabs);
      moveTabs([tabs[1].id, tabs[2].id], NONE);
      await wait(2000);
      expect(local.usageData).toMatchObject({
        ...NO_CHANGES,
        tabsMovedOut: 1,
        groupsUngrouped: 1,
      });
    });
  });

  it.each([
    ['straight away', 0],
    ['later', 5000],
  ])(
    'tells a suspended group ungrouped %s from a closed one',
    async (_when, delay) => {
      const bread = tabs.slice(0, 3);
      suspend(...bread);
      await wait(delay);
      moveTabs(
        bread.map(({ id }) => id),
        NONE
      );
      await wait(2000);
      expect(local.savedGroups ?? []).toEqual([]);

      await send({ action: 'regroup' });
      await wait(2000);
      suspend(...bread);
      await wait(delay);
      closeTabs(bread.map(({ id }) => id));
      await wait(2000);
      expect(local.savedGroups).toEqual([
        expect.objectContaining({
          tabs: BREAD.map((title) => expect.objectContaining({ title })),
        }),
      ]);
    }
  );

  it('saves no clusters when Taber has none', async () => {
    await send({ action: 'clear' });
    delete local.clusterState;
    suspend(...tabs);
    await wait(100);
    expect(local.clusterState as Cluster[]).toBeUndefined();
  });
});

describe('the developer log', () => {
  const messages = () =>
    (session.developerLog as { message: string; tabs?: object[] }[]).filter(
      ({ message }) => message.includes('new id')
    );

  it.each([
    ['awake', async () => {}],
    ['starting', importWorker],
  ])('has the new id with the worker %s', async (_when, prepare) => {
    local.developerMode = true;
    tabs[1].incognito = true;
    await importWorker();
    await wait(5000);
    await prepare();
    const [first, second] = tabs;
    const [oldFirst, oldSecond] = [first.id, second.id];
    suspend(first, second);
    await wait(1000);

    expect(messages()).toEqual([
      expect.objectContaining({
        message: `The browser gave tab ${oldFirst} a new id: it is now tab ${first.id}`,
        tabs: [
          expect.objectContaining({
            title: BREAD[0],
            note: 'suspended by the browser',
          }),
        ],
      }),
      expect.objectContaining({
        message: `The browser gave tab ${oldSecond} a new id: it is now tab ${second.id}`,
        tabs: [
          {
            id: second.id,
            windowId: 1,
            private: true,
            note: 'suspended by the browser',
          },
        ],
      }),
    ]);
  });

  it('stays empty while Developer mode is off', async () => {
    await importWorker();
    await wait(5000);
    suspend(...tabs);
    await wait(1000);
    expect(session.developerLog).toBeUndefined();
  });
});
