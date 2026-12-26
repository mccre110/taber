/** Worker-level tests for cycle fingerprinting, pause, and startup buffering. */

/** Vectors that put tabs 1 and 2 in one group and leave tab 3 out of it. */
const mockSameTopic = () =>
  new Map([
    [1, new Float32Array([1, 0])],
    [2, new Float32Array([1, 0])],
    [3, new Float32Array([0, 1])],
  ]);

jest.mock('../embeddings', () => ({
  ...jest.requireActual('../embeddings'),
  embedTabs: jest.fn(async () => mockSameTopic()),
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
    if (tab.groupId === groupId) continue;
    tab.groupId = groupId;
    emit('tabs.onUpdated', tab.id, { groupId }, tab);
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
      emit('tabGroups.onUpdated', { ...group });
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

async function embedTabsMock() {
  const { embedTabs } = await import('../embeddings');
  return embedTabs as jest.Mock;
}

const sessionState = () =>
  session.taberSessionState as
    | {
        lastCycleFingerprint?: string;
        tabCreationTimes?: Record<string, number>;
        manualGroupAdditions?: Record<string, number>;
        manualGroupRemovals?: number[];
      }
    | undefined;

const alarm = async () => {
  emit('alarms.onAlarm', { name: 'taber-clustering' });
  await wait(6000);
};

const originalChrome = global.chrome;

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  tabs = [
    {
      id: 1,
      title: 'Docs',
      url: 'https://docs.example/a',
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito: false,
    },
    {
      id: 2,
      title: 'Issues',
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

describe('cycle fingerprinting', () => {
  let embedTabs: jest.Mock;

  beforeEach(async () => {
    embedTabs = await embedTabsMock();
    await wait(4000);
    expect(groups).toHaveLength(1);
    expect(sessionState()?.lastCycleFingerprint).toEqual(expect.any(String));
    embedTabs.mockClear();
  });

  it('skips the cycle right after it created groups', async () => {
    await alarm();
    expect(embedTabs).not.toHaveBeenCalled();
  });

  it('runs when a tab changed since the last cycle', async () => {
    tabs[0].title = 'New title';
    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(1);
  });

  it('runs again after a tab changes during a cycle', async () => {
    embedTabs.mockImplementationOnce(async () => {
      tabs[0].title = 'Changed during embed';
      return mockSameTopic();
    });
    await send({ action: 'runClustering' });
    expect(embedTabs).toHaveBeenCalledTimes(1);

    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(2);
    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(2);
  });

  it('runs when tabs return to a state from before an unfinished cycle', async () => {
    const original = tabs[0].title;
    tabs[0].title = 'Temporary';
    embedTabs.mockRejectedValueOnce(new Error('embed fail'));
    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(1);
    expect(sessionState()?.lastCycleFingerprint).toBeUndefined();

    tabs[0].title = original;
    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(2);
  });

  it('retries embedding on the next cycle after a fallback', async () => {
    embedTabs.mockRejectedValueOnce(new Error('embed fail'));
    await send({ action: 'runClustering' });
    await alarm();
    expect(embedTabs).toHaveBeenCalledTimes(2);
  });

  it('always runs when asked to with a message', async () => {
    await send({ action: 'runClustering' });
    expect(embedTabs).toHaveBeenCalledTimes(1);
  });

  it('groups again on the next cycle after Ungroup all', async () => {
    await send({ action: 'ungroupAll' });
    expect(groups).toHaveLength(0);
    await alarm();
    expect(groups).toHaveLength(1);
  });

  it("does not record Taber's own grouping as the user's", () => {
    expect(sessionState()?.manualGroupAdditions).toEqual({});
    expect(sessionState()?.manualGroupRemovals).toEqual([]);
  });
});

describe('pause and startup', () => {
  it('does not score or store a fingerprint while paused', async () => {
    const embedTabs = await embedTabsMock();
    await wait(4000);
    await send({ action: 'pause' });
    embedTabs.mockClear();
    tabs[0].title = 'Changed while paused';
    const before = sessionState()?.lastCycleFingerprint;
    await alarm();
    expect(embedTabs).not.toHaveBeenCalled();
    expect(sessionState()?.lastCycleFingerprint).toBe(before);

    await send({ action: 'runClustering' });
    expect(embedTabs).not.toHaveBeenCalled();
  });

  it('keeps both stored state and events that arrive before it is restored', async () => {
    session = {
      taberSessionState: {
        ...(session.taberSessionState as object),
        tabCreationTimes: { '1': 111 },
      },
    };
    listeners = {};
    jest.resetModules();
    const arrivedAt = Date.now();
    await import('../index');
    emit('tabs.onCreated', { ...tabs[1] });
    await wait(5000);
    const times = sessionState()?.tabCreationTimes;
    expect(times?.['1']).toBe(111);
    expect(times?.['2']).toBeGreaterThanOrEqual(arrivedAt);
  });

  it('runs one cycle when an alarm wakes the worker', async () => {
    await wait(4000);
    tabs[0].title = 'Changed while asleep';
    listeners = {};
    jest.resetModules();
    const embedTabs = await embedTabsMock();
    await import('../index');
    emit('alarms.onAlarm', { name: 'taber-clustering' });
    await wait(20_000);
    expect(embedTabs).toHaveBeenCalledTimes(1);
  });
});

describe.each([
  ['normal', false],
  ['private', true],
])('tabs the user drags in a %s window', (_name, incognito) => {
  let groupId: number;

  const placement = () => tabs.map((tab) => tab.groupId);
  const drag = (tabId: number, to: number) => moveTabs(tabId, to);

  /** Restarts the worker with an event that happened while it was asleep. */
  async function wakeWith(happen: () => void, report: () => void) {
    listeners = {};
    jest.resetModules();
    happen();
    await import('../index');
    report();
  }
  const dragWhileAsleep = (tabId: number, to: number) =>
    wakeWith(
      () => drag(tabId, to),
      () => emit('tabs.onUpdated', tabId, { groupId: to }, tabs[tabId - 1])
    );
  const dragJustAfterWaking = (tabId: number, to: number) =>
    wakeWith(
      () => {},
      () => drag(tabId, to)
    );

  /** Lets Taber group again after something else changed. */
  async function regroupAfterChange() {
    await wait(5000);
    tabs[1].title = 'Issues (1)';
    await alarm();
  }

  beforeEach(async () => {
    tabs = [1, 2, 3].map((id) => ({
      id,
      title: ['Docs', 'Issues', 'Recipes'][id - 1],
      url: `https://site${id}.example/`,
      windowId: 1,
      groupId: NONE,
      pinned: false,
      incognito,
    }));
    groups = [];
    session = {};
    await startWorker();
    await wait(4000);
    groupId = tabs[0].groupId;
    expect(groupId).not.toBe(NONE);
    expect(placement()).toEqual([groupId, groupId, NONE]);
    expect(sessionState()?.manualGroupAdditions).toEqual({});
    expect(sessionState()?.manualGroupRemovals).toEqual([]);
  });

  describe.each([
    [
      'while the worker is awake',
      async (id: number, to: number) => drag(id, to),
    ],
    ['while the worker is asleep', dragWhileAsleep],
    ['just after the worker wakes', dragJustAfterWaking],
  ])('%s', (_when, move) => {
    it('stay out of a group', async () => {
      await move(1, NONE);
      await regroupAfterChange();
      expect(tabs[0].groupId).toBe(NONE);
      expect(sessionState()?.manualGroupRemovals).toEqual([1]);
    });

    it('stay in a group', async () => {
      await move(3, groupId);
      await regroupAfterChange();
      expect(placement()).toEqual([groupId, groupId, groupId]);
      expect(sessionState()?.manualGroupAdditions).toEqual({ '3': groupId });
    });

    it('stay in a group they were dragged out of and back into', async () => {
      await move(1, NONE);
      drag(1, groupId);
      await regroupAfterChange();
      expect(placement()).toEqual([groupId, groupId, NONE]);
      expect(sessionState()?.manualGroupRemovals).toEqual([]);
    });
  });

  it('are forgotten when they closed while the worker was asleep', async () => {
    const [closed] = tabs;
    await wakeWith(
      () => {
        tabs = tabs.slice(1);
      },
      () => {
        emit('tabs.onUpdated', 1, { groupId: NONE }, closed);
        emit('tabs.onRemoved', 1, { windowId: 1, isWindowClosing: false });
      }
    );
    await wait(5000);
    expect(sessionState()?.manualGroupRemovals).toEqual([]);
  });

  describe('and new related tabs', () => {
    /** Tabs 1, 2 and 4 and up belong together. Tab 4 is most like tab 1. */
    const vectors = () =>
      new Map(
        tabs.map(({ id }) => [
          id,
          new Float32Array({ 2: [0.8, 0.6, 0], 3: [0, 0, 1] }[id] ?? [1, 0, 0]),
        ])
      );
    async function open(id: number) {
      const tab = {
        ...tabs[0],
        id,
        title: `Docs ${id}`,
        url: `https://site${id}.example/`,
        groupId: NONE,
      };
      tabs.push(tab);
      emit('tabs.onCreated', { ...tab });
      await wait(6000);
    }
    const groupOf = (id: number) => tabs.find((tab) => tab.id === id)!.groupId;
    const change = async () => {
      tabs[2].title += '!';
      await alarm();
    };

    beforeEach(async () => {
      (await embedTabsMock()).mockImplementation(async () => vectors());
      await open(4);
      expect(groupOf(4)).toBe(groupId);
    });

    it.each([0, 1, 2, 3, 4])(
      'join the group %i runs after one was dragged out',
      async (runs) => {
        drag(1, NONE);
        for (let run = 0; run < runs; run++) await change();
        await open(5);
        for (let run = 0; run < 4; run++) {
          expect([1, 2, 3, 4, 5].map(groupOf)).toEqual([
            NONE,
            groupId,
            NONE,
            groupId,
            groupId,
          ]);
          await change();
        }
      }
    );

    it('make a new group with the only tab that was left', async () => {
      drag(1, NONE);
      drag(4, NONE);
      await change();
      expect(groupOf(2)).toBe(NONE);
      await open(5);
      expect(groupOf(5)).not.toBe(NONE);
      expect([1, 2, 4].map(groupOf)).toEqual([NONE, groupOf(5), NONE]);
    });

    it('join the dragged-out tab after "Group tabs now"', async () => {
      drag(1, NONE);
      await open(5);
      await send({ action: 'regroup' });
      await wait(6000);
      expect([1, 2, 4, 5].map(groupOf)).toEqual(Array(4).fill(groupId));

      await open(6);
      await change();
      expect([1, 2, 4, 5, 6].map(groupOf)).toEqual(Array(5).fill(groupId));
      expect(sessionState()?.manualGroupRemovals).toEqual([]);
    });

    it.each([1, 2])(
      'leave a tab out that was dragged in and out again %i runs later',
      async (runs) => {
        drag(1, NONE);
        for (let run = 0; run < runs; run++) await change();
        drag(1, groupId);
        drag(1, NONE);
        await open(5);
        await change();
        expect([1, 5].map(groupOf)).toEqual([NONE, groupId]);
      }
    );

    it('leave tabs in a group that only they are still in', async () => {
      drag(3, groupId);
      await open(7);
      tabs.find(({ id }) => id === 7)!.title = 'Something else';
      drag(7, groupId);
      for (const id of [1, 2, 4]) drag(id, NONE);
      await change();
      await change();
      expect([1, 2, 4].map(groupOf)).toEqual([NONE, NONE, NONE]);
      expect([3, 7].map(groupOf)).toEqual([groupId, groupId]);
    });
  });
});
