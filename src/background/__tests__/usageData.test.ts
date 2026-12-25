// Runs the real worker against a small fake browser, so these tests cover what
// is stored and reported when tabs have private titles, addresses and vectors.

const mockVector = Float32Array.from([0.8731, 0.4876]);
const mockOtherVector = Float32Array.from([-0.4876, 0.8731]);

jest.mock('../embeddings', () => ({
  ...jest.requireActual('../embeddings'),
  embedTabs: jest.fn(
    async (tabs: { id: number; title: string }[]) =>
      new Map(
        tabs.map((tab) => [
          tab.id,
          tab.title.includes('Clinic') ? mockVector : mockOtherVector,
        ])
      )
  ),
}));

const NONE = -1;
const PRIVATE = /canary|clinic|payroll|0\.873|0\.487|https?:/i;

interface FakeTab {
  id: number;
  title: string;
  url: string;
  windowId: number;
  groupId: number;
  incognito: boolean;
}
type Listener = (...args: any[]) => void;

let tabs: FakeTab[];
let groups: { id: number; title: string; color: string; windowId: number }[];
let listeners: Record<string, Listener[]>;
let local: Record<string, any>;
let session: Record<string, any>;
let nextId: number;
let version: string;

const emit = (event: string, ...args: any[]) =>
  (listeners[event] ?? []).forEach((listener) => listener(...args));
const event = (name: string) => ({
  addListener: (listener: Listener) =>
    (listeners[name] = [...(listeners[name] ?? []), listener]),
  removeListener: () => {},
});
const area = (store: () => Record<string, any>) => ({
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

function moveTabs(tabIds: number | number[], groupId: number) {
  for (const tab of tabs.filter(({ id }) => [tabIds].flat().includes(id))) {
    if (tab.groupId === groupId) continue;
    tab.groupId = groupId;
    emit('tabs.onUpdated', tab.id, { groupId }, tab);
  }
  groups = groups.filter(({ id }) => tabs.some((tab) => tab.groupId === id));
}

const fakeChrome = () => ({
  tabs: {
    query: async (query: { groupId?: number; windowId?: number } = {}) =>
      tabs
        .filter(
          (tab) =>
            (query.groupId === undefined || tab.groupId === query.groupId) &&
            (query.windowId === undefined || tab.windowId === query.windowId)
        )
        .map((tab) => ({ ...tab })),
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
  },
  tabGroups: {
    TAB_GROUP_ID_NONE: NONE,
    query: async () => groups.map((group) => ({ ...group })),
    get: async (id: number) => {
      const group = groups.find((candidate) => candidate.id === id);
      if (!group) throw new Error(`No group ${id}`);
      return { ...group };
    },
    update: async (id: number, change: object) => {
      const group = groups.find((candidate) => candidate.id === id)!;
      Object.assign(group, change);
      emit('tabGroups.onUpdated', { ...group });
      return { ...group };
    },
    onCreated: event('tabGroups.onCreated'),
    onRemoved: event('tabGroups.onRemoved'),
    onUpdated: event('tabGroups.onUpdated'),
  },
  storage: {
    local: area(() => local),
    session: area(() => session),
    onChanged: event('storage.onChanged'),
  },
  alarms: {
    create: async () => {},
    clear: async () => true,
    onAlarm: event('alarms.onAlarm'),
  },
  runtime: {
    getURL: (path: string) => `chrome-extension://taber/${path}`,
    getManifest: () => ({ version }),
    onMessage: event('runtime.onMessage'),
    onInstalled: event('runtime.onInstalled'),
  },
  windows: { getCurrent: async () => ({ id: 1 }) },
});

const wait = (ms = 1500) => jest.advanceTimersByTimeAsync(ms);

async function startWorker() {
  listeners = {};
  jest.resetModules();
  await import('../index');
  await wait(50);
}

async function send(message: object): Promise<any> {
  const sendResponse = jest.fn();
  emit('runtime.onMessage', message, {}, sendResponse);
  await wait(100);
  return sendResponse.mock.calls[0]?.[0];
}

const turnOn = () => send({ action: 'setUsageData', enabled: true });
const turnOff = () => send({ action: 'setUsageData', enabled: false });
const regroup = () => send({ action: 'regroup' });

function openTab(title: string, extra: Partial<FakeTab> = {}): FakeTab {
  const tab: FakeTab = {
    id: nextId++,
    title,
    url: `https://canary-${title.split(' ')[0].toLowerCase()}.example/private`,
    windowId: 1,
    groupId: NONE,
    incognito: false,
    ...extra,
  };
  tabs.push(tab);
  emit('tabs.onCreated', { ...tab });
  return tab;
}

const counters = () => {
  const { tabsMovedOut, tabsMovedIn, groupsRenamed, groupsUngrouped } =
    local.usageData;
  return { tabsMovedOut, tabsMovedIn, groupsRenamed, groupsUngrouped };
};
const none = {
  tabsMovedOut: 0,
  tabsMovedIn: 0,
  groupsRenamed: 0,
  groupsUngrouped: 0,
};

const originalChrome = global.chrome;
const originalFetch = global.fetch;
let clinic: FakeTab[];
let payroll: FakeTab[];

beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  tabs = [];
  groups = [];
  local = {};
  session = {};
  listeners = {};
  nextId = 1;
  version = '1.0.0';
  global.chrome = fakeChrome() as any;
  global.fetch = jest.fn();
  await startWorker();
  clinic = [1, 2, 3].map((n) => openTab(`Clinic canary results ${n}`));
  payroll = [1, 2, 3].map((n) => openTab(`Payroll canary report ${n}`));
  await wait(5000);
});

afterEach(() => {
  expect(global.fetch).not.toHaveBeenCalled();
  jest.clearAllTimers();
  jest.useRealTimers();
  jest.restoreAllMocks();
  global.chrome = originalChrome;
  global.fetch = originalFetch;
});

describe('while off', () => {
  it('should be off by default and store nothing', async () => {
    await regroup();
    moveTabs(clinic[0].id, NONE);
    await chrome.tabGroups.update(payroll[0].groupId, { title: 'Canary' });
    await wait();
    await send({ action: 'ungroupAll' });

    expect(await send({ action: 'getUsageData' })).toEqual({
      success: true,
      usageData: { enabled: false, report: null },
    });
    expect(local).not.toHaveProperty('usageData');
    expect(session).not.toHaveProperty('usageDataSession');
  });

  it('should only turn on for a real true', async () => {
    await send({ action: 'setUsageData', enabled: 'false' });
    expect(local).not.toHaveProperty('usageData');
  });

  it('should group the same tabs whether it is on or off', async () => {
    await regroup();
    const shape = () =>
      tabs.map((tab) =>
        tabs.findIndex(({ groupId }) => groupId === tab.groupId)
      );
    const whileOff = shape();
    await send({ action: 'ungroupAll' });
    await turnOn();
    await regroup();

    expect(whileOff).toEqual([0, 0, 0, 3, 3, 3]);
    expect(shape()).toEqual(whileOff);
  });
});

it('should count tabs already grouped when it is turned on', async () => {
  await regroup();
  moveTabs(clinic[0].id, NONE);
  await wait();
  await turnOn();
  expect(local.usageData.tabsGrouped).toBe(5);

  moveTabs(clinic[1].id, NONE);
  await wait();
  expect(local.usageData).toMatchObject({ tabsGrouped: 5, tabsMovedOut: 1 });
});

describe('while on', () => {
  beforeEach(async () => {
    await send({ action: 'ungroupAll' });
    await turnOn();
    await regroup();
    await wait();
    expect(groups).toHaveLength(2);
  });

  it("should not count Taber's own grouping as corrections", () => {
    expect(counters()).toEqual(none);
    expect(local.usageData).toMatchObject({ tabsGrouped: 6, regroups: 1 });
  });

  it('should count a tab moved out, and one moved to another group', async () => {
    moveTabs(clinic[0].id, NONE);
    await wait();
    expect(counters()).toEqual({ ...none, tabsMovedOut: 1 });

    moveTabs(clinic[0].id, payroll[0].groupId);
    await wait();
    expect(counters()).toEqual({ ...none, tabsMovedOut: 1, tabsMovedIn: 1 });
  });

  it('should count ungrouping a whole group once', async () => {
    moveTabs(
      clinic.map(({ id }) => id),
      NONE
    );
    await wait();
    expect(counters()).toEqual({ ...none, groupsUngrouped: 1 });
  });

  it('should count a rename once, and ignore collapsing', async () => {
    const [{ id }] = groups;
    await chrome.tabGroups.update(id, { collapsed: true });
    await wait();
    expect(counters()).toEqual(none);

    for (const title of ['C', 'Ca', 'Canary']) {
      await chrome.tabGroups.update(id, { title });
    }
    await wait();
    await chrome.tabGroups.update(id, { title: 'Canary again' });
    await wait();
    expect(counters()).toEqual({ ...none, groupsRenamed: 1 });
  });

  it('should not count a new tab that joins a group by itself', async () => {
    const tab = openTab('Clinic canary results 4');
    moveTabs(tab.id, clinic[0].groupId);
    await wait();
    expect(counters()).toEqual(none);
  });

  it('should not count closed tabs', async () => {
    const [closed] = tabs.splice(0, 1);
    emit('tabs.onRemoved', closed.id, { windowId: 1, isWindowClosing: false });
    await wait();
    expect(counters()).toEqual(none);
  });

  it('should count ungroup all once, not one move per tab', async () => {
    await send({ action: 'ungroupAll' });
    await wait();
    expect(counters()).toEqual(none);
    expect(local.usageData.ungroupAll).toBe(1);
  });

  it('should never count private windows', async () => {
    const before = local.usageData.tabsGrouped;
    const tab = openTab('Clinic canary results 5', { incognito: true });
    await wait(3000);
    await regroup();
    moveTabs(tab.id, payroll[0].groupId);
    await wait();
    moveTabs(tab.id, NONE);
    await wait();

    expect(counters()).toEqual(none);
    expect(local.usageData.tabsGrouped).toBe(before);
    expect(session.usageDataSession.members).not.toHaveProperty(String(tab.id));
  });

  it('should not count buttons or stages that include private tabs', async () => {
    const { embedTabs } = await import('../embeddings');
    (embedTabs as jest.Mock).mockRejectedValue(new Error('No model'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const counted = () => {
      const { regroups, ungroupAll, usedFallback } = local.usageData;
      return { regroups, ungroupAll, usedFallback };
    };

    const tab = openTab('Clinic canary results 5', { incognito: true });
    await regroup();
    await send({ action: 'ungroupAll' });
    expect(counted()).toEqual({
      regroups: 1,
      ungroupAll: 0,
      usedFallback: false,
    });

    tabs = tabs.filter(({ id }) => id !== tab.id);
    await regroup();
    expect(counted()).toEqual({
      regroups: 2,
      ungroupAll: 0,
      usedFallback: true,
    });
  });

  it('should keep titles, addresses, names and vectors out of everything', async () => {
    moveTabs(clinic[0].id, NONE);
    await chrome.tabGroups.update(payroll[0].groupId, { title: 'Canary pay' });
    await wait();
    await regroup();
    const response = await send({ action: 'getUsageData' });

    expect(response.usageData.report).toMatchObject({
      tabsMovedOut: '1-2',
      groupsRenamed: '1-2',
      titles: 'model',
      tabs: '0-9',
    });
    const kept = JSON.stringify([
      local.usageData,
      session.usageDataSession,
      response,
    ]);
    expect(kept).not.toMatch(PRIVATE);
    // The pattern does match what Taber keeps for grouping itself.
    expect(JSON.stringify([local, session])).toMatch(PRIVATE);
  });

  it('should keep totals and count a move that wakes the worker', async () => {
    listeners = {};
    jest.resetModules();
    await import('../index');
    moveTabs(clinic[0].id, NONE);
    await wait();

    expect(local.usageData.tabsGrouped).toBeGreaterThanOrEqual(6);
    expect(counters()).toEqual({ ...none, tabsMovedOut: 1 });
  });

  it('should clear totals and stay on', async () => {
    moveTabs(clinic[0].id, NONE);
    await wait();

    expect(await send({ action: 'clearUsageData' })).toEqual({
      success: true,
      usageData: { enabled: true, report: null },
    });
    expect(counters()).toEqual(none);
    expect(local.usageData.tabsGrouped).toBe(5);
  });

  it('should delete everything when turned off, even mid-count', async () => {
    moveTabs(clinic[0].id, NONE);
    await turnOff();
    await wait();
    await regroup();

    expect(local).not.toHaveProperty('usageData');
    expect(session).not.toHaveProperty('usageDataSession');
  });

  it('should start over after 7 days', async () => {
    jest.setSystemTime(Date.now() + 7 * 24 * 60 * 60 * 1000);
    expect((await send({ action: 'getUsageData' })).usageData).toEqual({
      enabled: true,
      report: null,
    });
  });

  it('should count tabs still grouped when it starts over after 7 days', async () => {
    jest.setSystemTime(Date.now() + 7 * 24 * 60 * 60 * 1000);
    moveTabs(clinic[0].id, NONE);
    await wait();
    expect(local.usageData).toMatchObject({
      tabsGrouped: 6,
      tabsMovedOut: 1,
      regroups: 0,
    });
  });

  it('should start over when Taber updates', async () => {
    version = '1.1.0';
    await startWorker();
    expect(local.usageData).toMatchObject({
      extension: '1.1.0',
      regroups: 0,
      tabsGrouped: 6,
    });
  });

  it('should start over when the threshold setting changes side', async () => {
    expect(local.usageData.threshold).toBe('default');
    local.clusteringSettings = { threshold: 0.5, autogroupingPaused: false };
    await send({ action: 'reloadSettings' });
    await wait();
    expect(local.usageData).toMatchObject({
      tabsGrouped: 6,
      threshold: 'higher',
      regroups: 0,
    });
  });
});
