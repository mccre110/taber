// Runs the real worker after its session data was cleared, as an update, a
// reload, turning Taber off and on, and a browser restart do.
import { formatLog, type LogEntry } from '../../lib/developer-log';
import type { Cluster } from '../types';

const NONE = -1;
type Tab = chrome.tabs.Tab & { id: number; groupId: number };
type Group = { id: number; title: string; color: string; windowId: number };
type Listener = (...args: any[]) => void;

const originalChrome = globalThis.chrome;
let tabs: Tab[];
let groups: Group[];
let local: Record<string, any>;
let session: Record<string, any>;
let listeners: Record<string, Listener[]>;
let nextId: number;
let onTitles: (() => void) | undefined;

const emit = (name: string, ...args: unknown[]) =>
  (listeners[name] ?? []).forEach((listener) => listener(...args));
const event = (name: string) => ({
  addListener: (listener: Listener) =>
    (listeners[name] = [...(listeners[name] ?? []), listener]),
  removeListener: () => {},
});
const area = (store: () => Record<string, any>) => ({
  get: async (keys: string | string[]) =>
    JSON.parse(
      JSON.stringify(
        Object.fromEntries([keys].flat().map((key) => [key, store()[key]]))
      )
    ),
  set: async (items: object) => {
    Object.assign(store(), JSON.parse(JSON.stringify(items)));
  },
  remove: async (keys: string | string[]) => {
    for (const key of [keys].flat()) delete store()[key];
  },
});

function move(tabIds: number | number[], groupId: number): void {
  for (const tab of tabs.filter(({ id }) => [tabIds].flat().includes(id))) {
    if (tab.groupId === groupId) continue;
    tab.groupId = groupId;
    emit('tabs.onUpdated', tab.id, { groupId }, tab);
  }
  groups = groups.filter(({ id }) => tabs.some((tab) => tab.groupId === id));
}

const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);

async function startWorker(browserStarted = false): Promise<void> {
  jest.clearAllTimers();
  listeners = {};
  jest.resetModules();
  const { setEmbedderForTests } = await import('../embeddings');
  setEmbedderForTests(async (texts: string[]) => {
    onTitles?.();
    return texts.map((text) =>
      Float32Array.from(
        /falcon/i.test(text)
          ? [1, 0, 0]
          : /quokka/i.test(text)
            ? [0, 1, 0]
            : [0, 0, 1]
      )
    );
  });
  await import('../index');
  if (browserStarted) emit('runtime.onStartup');
  await wait(5000);
}

async function send(action: string): Promise<any> {
  const respond = jest.fn();
  emit('runtime.onMessage', { action }, {}, respond);
  await wait(500);
  return respond.mock.calls.at(-1)?.[0];
}

const open = (title: string, more: Partial<Tab> = {}): Tab => {
  const id = nextId++;
  const tab = {
    id,
    title,
    url: `https://site${id}.example/`,
    windowId: more.incognito ? 2 : (tabs[0]?.windowId ?? 1),
    groupId: NONE,
    pinned: false,
    incognito: false,
    ...more,
  } as Tab;
  tabs.push(tab);
  return tab;
};

const group = (members: Tab[], title: string, color: string): Group => {
  const made = { id: nextId++, title, color, windowId: members[0].windowId };
  groups.push(made);
  for (const tab of members) tab.groupId = made.id;
  return made;
};

const saved = () => local.clusterState as Cluster[];
const inGroup = (groupId: number) =>
  tabs.filter((tab) => tab.groupId === groupId);
const readLog = (): LogEntry[] => session.developerLog ?? [];
const logText = () =>
  formatLog(readLog(), { withNames: true, version: '1.0.1', now: 0 });

/** The browser restarts: ids change, and Firefox can reuse an old one. */
function changeIds(newId: (id: number) => number = (id) => id + 5000): void {
  for (const tab of tabs) {
    tab.id = newId(tab.id);
    if (tab.groupId !== NONE) tab.groupId += 5000;
  }
  for (const entry of groups) entry.id += 5000;
}

/** Chrome gives a tab a new id when it suspends it. */
function suspend(...suspended: Tab[]): void {
  for (const tab of suspended) {
    const oldId = tab.id;
    tab.id = nextId++;
    emit('tabs.onReplaced', tab.id, oldId);
  }
}

function suspendAtNextQuery(...suspended: Tab[]): void {
  const { query } = chrome.tabs;
  chrome.tabs.query = (async (info: chrome.tabs.QueryInfo) => {
    chrome.tabs.query = query;
    suspend(...suspended);
    return query(info);
  }) as typeof query;
}

const EVENTS: Array<[string, () => Promise<void>]> = [
  [
    'an update, a reload, or turning Taber off and on',
    async () => {
      session = {};
      await startWorker();
    },
  ],
  [
    'a browser restart',
    async () => {
      session = {};
      changeIds();
      await startWorker(true);
    },
  ],
  [
    'an update that Chrome installs while it starts',
    async () => {
      session = {};
      changeIds();
      for (const entry of [...tabs, ...groups]) entry.windowId += 5000;
      await startWorker();
    },
  ],
];

let falcon: Group;
let guide: Tab;
let map: Tab;

/** Taber groups two tabs. */
beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  tabs = [];
  groups = [];
  local = { developerMode: true };
  session = {};
  nextId = 1;
  onTitles = undefined;
  globalThis.chrome = {
    storage: {
      local: area(() => local),
      session: area(() => session),
      onChanged: event('storage.onChanged'),
    },
    alarms: {
      get: async () => undefined,
      create: async () => {},
      clear: async () => true,
      onAlarm: event('alarms.onAlarm'),
    },
    tabs: {
      onCreated: event('tabs.onCreated'),
      onUpdated: event('tabs.onUpdated'),
      onActivated: event('tabs.onActivated'),
      onRemoved: event('tabs.onRemoved'),
      onReplaced: event('tabs.onReplaced'),
      query: async ({ windowId }: chrome.tabs.QueryInfo) =>
        tabs
          .filter((tab) => windowId === undefined || tab.windowId === windowId)
          .map((tab) => ({ ...tab })),
      get: async (id: number) => tabs.find((tab) => tab.id === id),
      group: async ({ tabIds, groupId }: chrome.tabs.GroupOptions) => {
        const members = tabs.filter(({ id }) => [tabIds].flat().includes(id));
        const id = groupId ?? nextId++;
        if (groupId === undefined) {
          const { windowId } = members[0];
          groups.push({ id, title: '', color: 'grey', windowId });
        }
        move([tabIds].flat() as number[], id);
        return id;
      },
      ungroup: async (tabIds: number[]) => move(tabIds, NONE),
    },
    tabGroups: {
      TAB_GROUP_ID_NONE: NONE,
      query: async () => groups.map((entry) => ({ ...entry })),
      get: async (id: number) => groups.find((entry) => entry.id === id),
      update: async (id: number, change: object) =>
        Object.assign(groups.find((entry) => entry.id === id)!, change),
    },
    runtime: {
      onMessage: event('runtime.onMessage'),
      onInstalled: event('runtime.onInstalled'),
      onStartup: event('runtime.onStartup'),
      getManifest: () => ({ version: '1.0.1' }),
    },
  } as unknown as typeof chrome;

  guide = open('Falcon Migration Guide');
  map = open('Falcon Migration Map');
  await startWorker();
  [falcon] = groups;
  expect(inGroup(falcon.id)).toEqual([guide, map]);
  expect(saved()).toHaveLength(1);
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
  globalThis.chrome = originalChrome;
});

describe.each(EVENTS)('after %s', (_name, happen) => {
  it('adds a related tab to the earlier group', async () => {
    await happen();
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(groups).toEqual([falcon]);
    expect(notes.groupId).toBe(falcon.id);
    expect(logText()).toMatch(
      /Recognized group \d+ “Falcon Migration” in window \d+, which Taber made earlier: it has the same name and/
    );
  });

  it('recognizes groups that 1.0.0-beta.1 saved without a private mark', async () => {
    for (const cluster of saved()) delete cluster.incognito;
    await happen();
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(notes.groupId).toBe(falcon.id);
    expect(saved().every(({ incognito }) => incognito === false)).toBe(true);
  });

  it("leaves the user's own group alone, whatever its name", async () => {
    const recipes = [open('Sourdough Bread'), open('Rye Bread')];
    const other = group(recipes, 'Breads', 'red');
    const sameName = group([open('Falcon Birds')], 'Falcon Migration', 'red');
    await happen();
    open('Falcon Migration Notes');
    open('Bread Knife');
    await send('regroup');
    expect(inGroup(other.id)).toEqual(recipes);
    expect(other).toMatchObject({ title: 'Breads', color: 'red' });
    expect(inGroup(sameName.id)).toHaveLength(1);
    expect(inGroup(falcon.id)).toHaveLength(3);
  });

  it('leaves tabs where the user dragged them until Group tabs now', async () => {
    const recipe = open('Sourdough Bread');
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    move(recipe.id, falcon.id);
    move(notes.id, NONE);
    await send('runClustering');
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe]);

    await happen();
    const plan = open('Falcon Migration Plan');
    for (let run = 0; run < 3; run++) await send('runClustering');
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe, plan]);
    expect(notes.groupId).toBe(NONE);

    await send('regroup');
    expect(notes.groupId).toBe(falcon.id);
  });

  it('treats tabs the user put together as a rule for later similar tabs', async () => {
    const recipe = open('Sourdough Bread');
    await send('runClustering');
    move(recipe.id, falcon.id);
    await send('runClustering');
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe]);
    expect(local.userGrouping.mustLink).toEqual(
      expect.arrayContaining([
        [guide.url, recipe.url].sort(),
        [map.url, recipe.url].sort(),
      ])
    );

    await happen();
    const starter = open('Sourdough Starter');
    await send('runClustering');
    expect(starter.groupId).toBe(falcon.id);
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe, starter]);
  });

  it('keeps drag decisions after a restart even when earlier groups cannot be recognized', async () => {
    const recipe = open('Sourdough Bread');
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    move(recipe.id, falcon.id);
    move(notes.id, NONE);
    await send('runClustering');
    expect(local.userGrouping.draggedIn).toEqual([
      { url: recipe.url, clusterId: saved()[0].id },
    ]);
    expect(local.userGrouping.draggedOut).toEqual([notes.url]);

    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    group(birds, falcon.title, falcon.color);
    await happen();
    for (let run = 0; run < 3; run++) await send('runClustering');
    expect(notes.groupId).toBe(NONE);
    expect(recipe.groupId).not.toBe(NONE);
  });

  it('does not save grouping choices from private windows', async () => {
    const quokkas = [1, 2].map(() =>
      open('Quokka Clinic Zanzibar', { incognito: true })
    );
    await send('runClustering');
    const clinic = groups.find((entry) =>
      quokkas.every((tab) => tab.groupId === entry.id)
    );
    expect(clinic).toBeDefined();
    const extra = open('Quokka Clinic Notes', { incognito: true });
    move(extra.id, clinic!.id);
    await send('runClustering');
    expect(JSON.stringify(local.userGrouping ?? {})).not.toMatch(/quokka/i);
    expect(JSON.stringify(local)).not.toMatch(/quokka/i);
  });

  it('remembers what it recognized when the worker sleeps while paused', async () => {
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    move(notes.id, NONE);
    open('Quokka Clinic', { incognito: true });
    await send('pause');

    await happen();
    expect(session.taberSessionState.recognized).toEqual({
      clusterIds: saved().map(({ id }) => id),
      looseTabIds: [notes.id],
    });
    await startWorker();
    await startWorker();
    const plan = open('Falcon Migration Plan');
    // The preview must not use up what the first run needs.
    const { result } = await send('previewGrouping');
    expect(result.map(({ message }: LogEntry) => message)).toEqual([
      `Add tab ${plan.id} to group ${falcon.id} {name} in window ${guide.windowId}`,
    ]);
    await send('unpause');
    await send('runClustering');
    expect(groups).toEqual([falcon]);
    expect(inGroup(falcon.id)).toEqual([guide, map, plan]);
    expect(notes.groupId).toBe(NONE);
    expect(session.taberSessionState).not.toHaveProperty('recognized');
  });

  it('recognizes a group whose tabs were suspended before', async () => {
    suspend(guide, map);
    await wait(500);
    await happen();
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(groups).toEqual([falcon]);
    expect(inGroup(falcon.id)).toEqual([guide, map, notes]);
  });

  it('follows tabs that are suspended before the first run', async () => {
    const recipe = open('Sourdough Bread');
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    move(recipe.id, falcon.id);
    move(notes.id, NONE);
    await send('pause');

    await happen();
    suspend(guide, map, recipe, notes);
    await wait(500);
    await startWorker();
    await send('unpause');
    await send('runClustering');
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe]);
    expect(notes.groupId).toBe(NONE);
  });

  it.each([
    ['while it matches titles', suspend],
    ['after it read the tabs', suspendAtNextQuery],
  ])('follows tabs suspended in the first run, %s', async (_when, act) => {
    const recipe = open('Sourdough Bread');
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    move(recipe.id, falcon.id);
    move(notes.id, NONE);
    await send('pause');

    await happen();
    const oldIds = tabs.map(({ id }) => id);
    onTitles = () => {
      onTitles = undefined;
      act(guide, map, recipe, notes);
    };
    await send('unpause');
    await send('runClustering');
    expect(tabs.some(({ id }) => oldIds.includes(id))).toBe(false);
    expect(inGroup(falcon.id)).toEqual([guide, map, recipe]);
    expect(notes.groupId).toBe(NONE);
    expect(session.taberSessionState).toMatchObject({
      manualGroupRemovals: [notes.id],
    });
    expect(session.taberSessionState.manualGroupAdditions).toEqual({
      [recipe.id]: falcon.id,
    });
  });

  it('keeps no trace of a private group that 1.0.0-beta.1 saved', async () => {
    const quokkas = [1, 2].map(() =>
      open('Quokka Clinic Zanzibar', { incognito: true })
    );
    group(quokkas, 'Quokka Clinic', 'blue');
    local.clusterState = [
      {
        id: 'private',
        name: 'Quokka Clinic',
        color: 'blue',
        tabIds: quokkas.map(({ id }) => id),
      },
    ];
    await happen();
    expect(JSON.stringify(local)).not.toMatch(/quokka|private/i);
    expect(JSON.stringify(session.taberSessionState)).not.toMatch(/quokka/i);
    expect(logText()).toContain(
      'Did not recognize a saved group of 2 tabs: no open group outside private windows has its name'
    );
    expect(logText()).not.toMatch(/quokka/i);
  });

  it('does not recognize a group the user renamed', async () => {
    falcon.title = 'My project';
    await happen();
    await send('regroup');
    expect(falcon.title).toBe('My project');
    expect(inGroup(falcon.id)).toEqual([guide, map]);
    expect(logText()).toContain('has its name');
  });

  it('keeps a color chosen in Taber after the restart', async () => {
    const respond = jest.fn();
    emit(
      'runtime.onMessage',
      { action: 'recolorGroup', groupId: falcon.id, color: 'pink' },
      {},
      respond
    );
    await wait(500);
    expect(respond).toHaveBeenCalledWith({ success: true });
    expect(falcon.color).toBe('pink');
    expect(saved()[0]).toMatchObject({ color: 'pink', userColored: true });

    await happen();
    await send('regroup');
    expect(falcon.color).toBe('pink');
    expect(saved()[0]).toMatchObject({ color: 'pink', userColored: true });
  });

  it('keeps a name chosen in Taber after the restart', async () => {
    const respond = jest.fn();
    emit(
      'runtime.onMessage',
      { action: 'renameGroup', groupId: falcon.id, title: 'Field notes' },
      {},
      respond
    );
    await wait(500);
    expect(respond).toHaveBeenCalledWith({ success: true });
    expect(saved()[0]).toMatchObject({ name: 'Field notes', userNamed: true });

    await happen();
    await send('regroup');
    expect(falcon.title).toBe('Field notes');
    expect(saved()[0]).toMatchObject({ name: 'Field notes', userNamed: true });
  });
});

describe('without a browser restart', () => {
  const restartWorker = EVENTS[0][1];

  it('refuses a group that has the name but not the tabs', async () => {
    move([guide.id, map.id], NONE);
    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    const mine = group(birds, 'Falcon Migration', falcon.color);
    await restartWorker();
    await send('regroup');
    expect(inGroup(mine.id)).toEqual(birds);
    expect(logText()).toContain(
      `group ${mine.id} does not have the same name and at least two of the same tabs`
    );
  });

  it("refuses the user's copy of a group whose tabs were closed", async () => {
    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    const mine = group(birds, falcon.title, falcon.color);
    tabs = [...birds];
    groups = [mine];
    await restartWorker();
    const notes = open('Falcon Migration Notes');
    await send('regroup');
    expect(inGroup(mine.id)).toEqual(birds);
    expect(notes.groupId).toBe(NONE);
  });

  it('tells its own group from an exact copy by the tabs in it', async () => {
    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    const mine = group(birds, falcon.title, falcon.color);
    await restartWorker();
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(notes.groupId).toBe(falcon.id);
    expect(inGroup(mine.id)).toEqual(birds);
  });

  it('recognizes a group with a new color and keeps the color', async () => {
    falcon.color = 'pink';
    await restartWorker();
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(notes.groupId).toBe(falcon.id);
    expect(falcon.color).toBe('pink');
  });

  it('still starts when the groups cannot be read', async () => {
    const { query } = chrome.tabGroups;
    chrome.tabGroups.query = async () => {
      throw new Error('no groups');
    };
    await restartWorker();
    chrome.tabGroups.query = query;
    expect(await send('getPauseState')).toEqual({ isPaused: false });
    expect(logText()).toContain('Failed to recognize earlier groups');
  });
});

describe('after a browser restart', () => {
  const restartBrowser = EVENTS[1][1];

  it('leaves both groups alone when it cannot tell them apart', async () => {
    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    const mine = group(birds, falcon.title, falcon.color);
    await restartBrowser();
    open('Falcon Migration Notes');
    await send('regroup');
    expect(inGroup(mine.id)).toEqual(birds);
    expect(inGroup(falcon.id)).toEqual([guide, map]);
    expect(logText()).toContain(
      `groups ${falcon.id} and ${mine.id} all have the same name and color`
    );
  });

  it('refuses a group that two saved groups fit', async () => {
    local.clusterState = [saved()[0], { ...saved()[0], id: 'another' }];
    await restartBrowser();
    open('Falcon Migration Notes');
    await send('regroup');
    expect(inGroup(falcon.id)).toEqual([guide, map]);
    expect(logText()).toContain(
      `group ${falcon.id} fits another saved group too`
    );
  });

  it('is not misled by old tab ids that other tabs have now', async () => {
    const birds = [open('Falcon Birds'), open('Falcon Nests')];
    const mine = group(birds, falcon.title, 'red');
    session = {};
    const swapped = new Map([
      [guide.id, birds[0].id],
      [map.id, birds[1].id],
      [birds[0].id, guide.id],
      [birds[1].id, map.id],
    ]);
    changeIds((id) => swapped.get(id)!);
    await startWorker(true);
    const notes = open('Falcon Migration Notes');
    await send('runClustering');
    expect(notes.groupId).toBe(falcon.id);
    expect(inGroup(mine.id)).toEqual(birds);
  });
});
