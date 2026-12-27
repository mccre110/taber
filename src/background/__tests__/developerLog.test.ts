// Runs the real worker against a fake browser, and checks what it logs, why,
// and what must never reach the log.
import {
  formatLog,
  type LogEntry,
  type LogLine,
  type TabComparison,
} from '../../lib/developer-log';

const NONE = -1;
type Tab = Partial<chrome.tabs.Tab> & { id: number; windowId: number };
type Group = { id: number; title: string; color: string; windowId: number };

const originalChrome = globalThis.chrome;
let tabs: Tab[];
let groups: Map<number, Group>;
let local: Record<string, any>;
let session: Record<string, any>;
let written: string[];
let changes: number;
let send: (message: object) => Promise<any>;
let fire: Record<string, (...args: any[]) => void>;
let embed: (texts: string[]) => Promise<Float32Array[]>;

const copy = (value: object) => JSON.parse(JSON.stringify(value));
const event = (name?: string) => ({
  addListener: jest.fn((listener) => {
    if (name) fire[name] = listener;
  }),
  removeListener: jest.fn(() => {
    if (name) delete fire[name];
  }),
});
const area = (name: string, store: () => Record<string, any>) => ({
  get: async (keys: string[]) =>
    copy(Object.fromEntries(keys.map((key) => [key, store()[key]]))),
  set: async (items: object) => {
    written.push(`${name}:${Object.keys(items).join()}`);
    Object.assign(store(), copy(items));
  },
  remove: async (keys: string | string[]) => {
    for (const key of [keys].flat()) delete store()[key];
  },
});

const makeTab = (id: number, title: string, more: Partial<Tab> = {}): Tab => ({
  id,
  title,
  url: `https://example.com/${id}`,
  windowId: 1,
  groupId: NONE,
  pinned: false,
  incognito: false,
  status: 'complete',
  ...more,
});

const FALCON = 'Falcon Harbor Lantern Migration';
const falcons = (more?: Partial<Tab>) => [
  makeTab(1, FALCON, more),
  makeTab(2, FALCON, more),
];

// A worker that stops loses its timers, so none may run on in a later test.
let timers: Array<ReturnType<typeof setTimeout>> = [];
function stopTimers(): void {
  timers.forEach(clearTimeout);
  timers = [];
}

async function startWorker(): Promise<void> {
  stopTimers();
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../embeddings').setEmbedderForTests((texts: string[]) =>
      embed(texts)
    );
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require('../index');
  });
  const listener = fire.message;
  send = (message) => new Promise((resolve) => listener(message, {}, resolve));
  await send({ action: 'getClusters' });
}

const saved = () => new Promise((resolve) => setTimeout(resolve, 260));
async function readLog(): Promise<LogEntry[]> {
  await saved();
  return session.developerLog ?? [];
}
const asText = (entries: LogEntry[], withNames = true) =>
  formatLog(entries, { withNames, version: '1.0.0', now: 0 });
const turn = (enabled: boolean) =>
  send({ action: 'setDeveloperMode', enabled });

/** Starts with Developer mode on, groups the tabs, and returns the log. */
async function logOfRun(): Promise<string> {
  local.developerMode = true;
  await startWorker();
  await send({ action: 'regroup' });
  return asText(await readLog());
}

beforeEach(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  const { setTimeout: start } = globalThis;
  jest.spyOn(globalThis, 'setTimeout').mockImplementation(((
    ...args: Parameters<typeof setTimeout>
  ) => {
    const timer = start(...args);
    timers.push(timer);
    return timer;
  }) as typeof setTimeout);
  tabs = [];
  groups = new Map();
  local = {};
  session = {};
  written = [];
  changes = 0;
  fire = {};
  embed = async (texts) =>
    texts.map((text) =>
      Float32Array.from(/falcon|quokka/i.test(text) ? [1, 0] : [0, 1])
    );
  let nextGroup = 10;
  globalThis.chrome = {
    ...originalChrome,
    storage: {
      local: area('local', () => local),
      session: area('session', () => session),
    },
    alarms: {
      get: async () => undefined,
      create: async () => {},
      clear: async () => true,
      onAlarm: event('alarm'),
    },
    tabs: {
      ...originalChrome.tabs,
      onCreated: event(),
      onUpdated: event(),
      onActivated: event(),
      onRemoved: event(),
      onAttached: event('attached'),
      query: async ({ windowId }: chrome.tabs.QueryInfo) =>
        tabs
          .filter((tab) => windowId === undefined || tab.windowId === windowId)
          .map((tab) => ({ ...tab })),
      group: async ({ tabIds, groupId }: chrome.tabs.GroupOptions) => {
        changes += 1;
        const members = tabs.filter(({ id }) => [tabIds].flat().includes(id));
        const id = groupId ?? nextGroup++;
        const { windowId } = members[0];
        if (!groups.has(id)) {
          groups.set(id, { id, title: '', color: 'grey', windowId });
        }
        for (const tab of members) tab.groupId = id;
        return id;
      },
      ungroup: async (ids: number[]) => {
        changes += 1;
        for (const tab of tabs) if (ids.includes(tab.id)) tab.groupId = NONE;
      },
    },
    tabGroups: {
      TAB_GROUP_ID_NONE: NONE,
      onCreated: event(),
      onUpdated: event(),
      onRemoved: event(),
      query: async () =>
        [...groups.values()].filter(({ id }) =>
          tabs.some((tab) => tab.groupId === id)
        ),
      get: async (id: number) => groups.get(id),
      update: async (id: number, change: object) => {
        changes += 1;
        return Object.assign(groups.get(id)!, change);
      },
    },
    windows: { getLastFocused: async () => ({ id: 1 }) },
    runtime: {
      ...originalChrome.runtime,
      onMessage: event('message'),
      onInstalled: event(),
      getManifest: () => ({ version: '1.0.0' }),
    },
  } as unknown as typeof chrome;
});

afterEach(() => {
  stopTimers();
  jest.restoreAllMocks();
  globalThis.chrome = originalChrome;
});

describe('while Developer mode is off', () => {
  it('logs nothing and adds no listeners', async () => {
    tabs = falcons();
    await startWorker();
    await send({ action: 'regroup' });
    expect(await readLog()).toEqual([]);
    expect(written).not.toContain('session:developerLog');
    expect(fire.attached).toBeUndefined();
  });

  it('deletes the log and the setting when it is turned off', async () => {
    tabs = falcons();
    await logOfRun();
    expect(session.developerLog.length).toBeGreaterThan(0);
    expect(fire.attached).toBeDefined();

    // A save is still waiting when the log is deleted.
    await send({ action: 'pause' });
    await turn(false);
    await send({ action: 'regroup' });
    await saved();
    expect(session).not.toHaveProperty('developerLog');
    expect(local).not.toHaveProperty('developerMode');
    expect(fire.attached).toBeUndefined();
  });
});

describe('keeping the log', () => {
  it('keeps it when the worker restarts, only in session storage', async () => {
    tabs = falcons();
    await logOfRun();
    const before = await readLog();
    await startWorker();
    const after = await readLog();
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after[before.length].message).toMatch(/^Taber woke up\. Cause: /);
    expect(new Set(after.map(({ id }) => id)).size).toBe(after.length);
    expect(local).not.toHaveProperty('developerLog');
    expect(written).not.toContain('local:developerLog');
  });

  it('stays on but starts empty after the browser closes', async () => {
    tabs = falcons();
    await logOfRun();
    session = {};
    tabs = falcons();
    await startWorker();
    const [first] = await readLog();
    expect(first.message).toMatch(/^Taber started for the first time/);
  });

  it('deletes every entry on Clear and keeps logging', async () => {
    tabs = falcons();
    await logOfRun();
    await send({ action: 'clearDeveloperLog' });
    expect(session).not.toHaveProperty('developerLog');
    await saved();
    expect(session).not.toHaveProperty('developerLog');
    await send({ action: 'pause' });
    expect((await readLog()).map(({ message }) => message)).toEqual([
      'Auto-grouping was paused',
    ]);
  });
});

describe('limits', () => {
  const loadLog = async () => {
    let module!: typeof import('../developerLog');
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      module = require('../developerLog');
    });
    await module.setDeveloperMode(true);
    return module;
  };

  it('keeps the newest 1,000 entries', async () => {
    const { log } = await loadLog();
    for (let i = 1; i <= 1500; i++) log('run', () => `Entry ${i}`);
    const entries = await readLog();
    expect(entries).toHaveLength(1000);
    expect(entries[0].message).toBe('Entry 501');
    expect(entries.at(-1)!.message).toBe('Entry 1500');
  });

  it('keeps the limit on entries that were saved before', async () => {
    session.developerLog = Array.from({ length: 1000 }, (_, id) => ({
      id,
      at: 0,
      level: 'info',
      area: 'run',
      message: `Old ${id}`,
    }));
    local.developerMode = true;
    const { loadDeveloperLog, log } = await loadLog();
    await loadDeveloperLog();
    log('run', () => 'New');
    const entries = await readLog();
    expect(entries).toHaveLength(1000);
    expect(entries.at(-1)!.message).toBe('New');
  });

  it('keeps at most 500,000 characters', async () => {
    const { log, logTab } = await loadLog();
    const many = Array.from({ length: 400 }, (_, id) =>
      makeTab(id, 'x'.repeat(5000))
    ) as chrome.tabs.Tab[];
    for (let i = 0; i < 20; i++) {
      log('tabs', () => ({
        message: `Entry ${i}`,
        tabs: many.map((tab) => logTab(tab)),
      }));
    }
    const entries = await readLog();
    expect(entries.length).toBeGreaterThan(1);
    expect(entries.at(-1)).toMatchObject({
      message: 'Entry 19',
      moreTabs: 100,
    });
    expect(JSON.stringify(entries).length).toBeLessThan(510_000);
  });

  it('never lets a failure reach grouping', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const { log } = await loadLog();
    expect(() =>
      log('run', () => {
        throw new Error('broken');
      })
    ).not.toThrow();
  });
});

describe('addresses', () => {
  it.each([
    ['https://a.example/reset?token=SECRET#SECRET', 'Reset'],
    ['https://a.example/x#SECRET', 'Page'],
    ['https://me:SECRET@a.example/x', 'Page'],
    ['data:text/html,SECRET', 'Page'],
    // A tab that is still loading shows its address as its title.
    ['https://a.example/x?token=SECRET', 'a.example/x?token=SECRET'],
    ['https://www.a.example/x y?t=SECRET', 'a.example/x y?t=SECRET'],
    ['https://a.example/x?t=SECRET', 'https://a.example/x?t=SECRET'],
    ['https://a.example/', 'Go to https://b.example/x?token=SECRET now'],
    ['https://a.example/', 'b.example/x#SECRET'],
  ])('leaves out what follows ? or # in %s titled "%s"', async (url, title) => {
    tabs = [makeTab(1, title, { url }), makeTab(2, title, { url })];
    const text = await logOfRun();
    expect(text).toContain('Tab 1 in window 1');
    expect(text).not.toMatch(/secret/i);
  });

  it('keeps ? and # in ordinary titles', async () => {
    tabs = [makeTab(1, 'Is C# fast? Yes'), makeTab(2, 'C#')];
    const text = await logOfRun();
    expect(text).toContain('“Is C# fast? Yes”');
    expect(text).toContain('“C#”');
  });
});

describe('group names', () => {
  it('drops a name made from an address, also after the title loads', async () => {
    const url = 'https://a.example/x?token=SECRET';
    tabs = [
      makeTab(1, 'a.example/x?token=SECRET', { url }),
      makeTab(2, 'a.example/x?token=SECRET', { url }),
    ];
    await logOfRun();
    const [{ title }] = groups.values();
    expect(title).toMatch(/secret/i);

    for (const tab of tabs) tab.title = 'Falcon Harbor';
    await startWorker();
    await send({ action: 'regroup' });
    const text = asText(await readLog());
    expect(text).toContain('Name group 10 in window 1 “Falcon Harbor”');
    expect(text).not.toMatch(/secret/i);
  });

  it('logs a name that the user typed, but not in a private window', async () => {
    tabs = [
      ...falcons(),
      makeTab(3, 'Quokka', { windowId: 2, incognito: true }),
      makeTab(4, 'Quokka', { windowId: 2, incognito: true }),
    ];
    await logOfRun();
    for (const group of groups.values()) {
      group.title = group.windowId === 1 ? 'Work stuff' : 'Zanzibar';
    }
    await send({ action: 'regroup' });
    const text = asText(await readLog());
    expect(text).toContain('Reuse group 10 “Work stuff” in window 1');
    expect(text).toContain('Reuse group 11 in private window 2');
    expect(text).not.toMatch(/zanzibar/i);
  });
});

describe('private windows', () => {
  it('logs only ids, counts and states, also when things fail', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    tabs = [
      ...falcons(),
      makeTab(3, 'Quokka Clinic', { windowId: 2, incognito: true }),
      makeTab(4, 'Quokka Clinic', { windowId: 2, incognito: true }),
      makeTab(5, 'Quokka Zanzibar', {
        windowId: 2,
        incognito: true,
        discarded: true,
        pinned: true,
        url: 'https://quokka.example/?q=quokka',
      }),
    ];
    let text = await logOfRun();
    expect(tabs[2].groupId).not.toBe(NONE);

    // Rename, reuse, move, remove and fail, all with private tabs.
    tabs.push(makeTab(6, 'Quokka Prices', { windowId: 2, incognito: true }));
    await send({ action: 'regroup' });
    tabs[3].title = 'Something else';
    await send({ action: 'regroup' });
    tabs = tabs.filter(({ id }) => id !== 6);
    await send({ action: 'regroup' });
    chrome.tabs.group = (async () => {
      throw new Error('Cannot group https://quokka.example/x');
    }) as typeof chrome.tabs.group;
    tabs[3].title = 'Quokka Clinic';
    await send({ action: 'regroup' });
    embed = async () => {
      throw new Error('Model failed on file:///quokka');
    };
    tabs[3].title = 'Quokka Tours';
    await send({ action: 'regroup' });
    expect(error).toHaveBeenCalled();

    text = asText(await readLog());
    expect(text).toContain('Private window 2 has 3 tabs (1 suspended');
    expect(text).toContain('Tab 5 in private window 2 (suspended');
    expect(text).toMatch(/Failed: Create a group in private window 2/);
    expect(text).toContain('Falcon');
    expect(text).not.toMatch(/quokka|zanzibar|clinic/i);
    expect(JSON.stringify(session.developerLog)).not.toMatch(/quokka/i);

    embed = async (texts) => texts.map(() => Float32Array.from([1, 0]));
    const preview = await send({ action: 'previewGrouping' });
    expect(preview.result.length).toBeGreaterThan(0);
    expect(JSON.stringify(preview)).not.toMatch(/quokka/i);
    const { result } = await send({ action: 'getDiagnostics' });
    expect(result).toContain('Private window 2');
    expect(result).not.toMatch(/quokka|falcon|example\.com/i);
  });
});

describe('what the log explains', () => {
  it('shows a run from trigger to timing, with ids and titles', async () => {
    tabs = [
      ...falcons(),
      makeTab(3, 'Bread'),
      makeTab(4, 'P', { pinned: true }),
    ];
    const text = await logOfRun();
    for (const part of [
      'Trigger: Taber starting',
      'Trigger: Group tabs now',
      'Window 1 has 4 tabs. Considered 3, skipped 1',
      'Tab 4 in window 1: “P” https://example.com/4 (skipped: pinned)',
      'Title model: 2 new titles in',
      'Window 1 gets 1 group with 2 tabs. Tabs left ungrouped: 1',
      /Tab 3 in window 1: “Bread” \S+ \(closest is tab 1 at 0\.\d+, needs 0\.325\)/,
      /Create a group “Falcon[^”]*” in window 1 with 2 tabs\. It is group 10/,
      /Reuse group 10 “Falcon[^”]*” in window 1, which has 2 tabs/,
      /Finished the run in \d+ ms/,
      /Timing: titles \d+ ms/,
    ]) {
      expect(text).toMatch(typeof part === 'string' ? escape(part) : part);
    }
  });

  it('makes a window of suspended tabs obvious', async () => {
    tabs = falcons({ windowId: 7, discarded: true, title: '' });
    await logOfRun();
    const entry = (await readLog()).find(({ area }) => area === 'tabs')!;
    expect(entry).toMatchObject({
      level: 'warning',
      message:
        'Window 7 has 2 tabs (2 suspended by the browser). Considered 0, skipped 2',
    });
    expect(entry.tabs![0].note).toBe(
      'suspended by the browser, skipped: no title yet'
    );
  });

  it('warns when tabs end up in another window', async () => {
    tabs = falcons();
    const group = chrome.tabs.group;
    chrome.tabs.group = (async (options: chrome.tabs.GroupOptions) => {
      const id = await group(options);
      for (const tab of tabs) tab.windowId = 9;
      fire.attached(1, { newWindowId: 9, newPosition: 0 });
      return id;
    }) as typeof chrome.tabs.group;
    const text = await logOfRun();
    expect(text).toContain(
      'WARNING [Tabs and windows] 2 tabs changed window while Taber was changing groups'
    );
    expect(text).toMatch(/Tab 1 in window 9: .* \(was in window 1\)/);
    expect(text).toContain('Tab 1 moved to window 9 while Taber was changing');
  });

  it('says why a run was skipped', async () => {
    tabs = falcons();
    await logOfRun();
    fire.alarm({ name: 'taber-clustering' });
    await saved();
    await send({ action: 'pause' });
    fire.alarm({ name: 'taber-clustering' });
    const text = asText(await readLog());
    expect(text).toContain(
      'Skipped a run: nothing changed since the last one. Trigger: the timer'
    );
    expect(text).toContain('The timer fired, but auto-grouping is paused');
  });

  it('logs model and browser failures as errors', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    tabs = falcons();
    embed = async () => {
      throw new Error('out of memory');
    };
    chrome.tabGroups.update = (async () => {
      throw new Error('Tabs cannot be edited right now');
    }) as typeof chrome.tabGroups.update;
    await logOfRun();
    const errors = (await readLog()).filter(({ level }) => level === 'error');
    expect(asText(errors)).toContain('title model failed');
    expect(asText(errors)).toContain('out of memory');
    expect(asText(errors)).toContain('Tabs cannot be edited right now');
  });
});

describe('developer tools', () => {
  it('previews a run without changing anything, then runs it', async () => {
    local.clusteringSettings = { autogroupingPaused: true };
    tabs = falcons();
    await startWorker();
    const before = copy({ tabs, local });
    const { result } = await send({ action: 'previewGrouping' });
    expect((result as LogLine[]).map(({ message }) => message)).toEqual([
      'Create a group {name} in window 1 with 2 tabs',
    ]);
    expect(copy({ tabs, local })).toEqual(before);
    expect(changes).toBe(0);
    expect((await send({ action: 'getClusters' })).clusters).toEqual([]);

    await send({ action: 'runGroupingNow' });
    expect(tabs[0].groupId).toBe(10);
    expect((await send({ action: 'previewGrouping' })).result).toEqual([]);
  });

  it('explains why two tabs do or do not match', async () => {
    tabs = [
      ...falcons(),
      makeTab(3, 'Bread', { url: 'https://bread.example/' }),
      makeTab(4, FALCON, { windowId: 2 }),
      makeTab(5, FALCON, { pinned: true }),
    ];
    await startWorker();
    const compare = async (a: number, b: number): Promise<TabComparison> =>
      (await send({ action: 'compareTabs', tabIds: [a, b] })).result;

    const match = await compare(1, 2);
    expect(match.verdict).toContain('same group');
    expect(match.score).toBeGreaterThan(match.threshold);
    const total = match.signals.reduce((s, x) => s + x.value * x.weight, 0);
    expect(total).toBeCloseTo(match.score!);

    expect((await compare(1, 3)).verdict).toContain('do not match');
    expect((await compare(1, 4)).verdict).toContain('same window');
    expect((await compare(1, 5)).verdict).toContain('pinned');
    expect((await compare(1, 99)).verdict).toContain('closed');
    expect((await compare(1, 1)).verdict).toContain('two different tabs');
  });

  it('summarizes each window without titles or addresses', async () => {
    tabs = [
      ...falcons(),
      makeTab(3, 'Bread', { windowId: 2, discarded: true }),
    ];
    await startWorker();
    await send({ action: 'regroup' });
    const { result } = await send({ action: 'getDiagnostics' });
    expect(result).toContain('Taber 1.0.0 diagnostics');
    expect(result).toContain('Window 1 (last used): 2 tabs, 1 Taber group');
    expect(result).toContain('States: 1 suspended by the browser');
    expect(result).not.toMatch(/falcon|bread|example\.com/i);
  });

  it('resets the session but keeps settings, usage totals and the log', async () => {
    tabs = falcons();
    await logOfRun();
    local.usageData = { kept: true };
    const settings = copy(local.clusteringSettings ?? {});
    await send({ action: 'resetSession' });
    expect((await send({ action: 'getGroupMapping' })).mapping).toEqual([]);
    expect(local.clusterState).toEqual([]);
    expect(local.usageData).toEqual({ kept: true });
    expect(local.clusteringSettings ?? {}).toEqual(settings);
    expect(tabs[0].groupId).toBe(NONE);
    expect(tabs[1].groupId).toBe(NONE);
    expect(asText(await readLog())).toContain('Session data was reset');
  });

  it('lets the next grouping run regroup tabs after Reset session', async () => {
    tabs = falcons();
    await logOfRun();
    expect(tabs[0].groupId).toBe(10);
    await send({ action: 'resetSession' });
    expect(tabs[0].groupId).toBe(NONE);
    expect(tabs[1].groupId).toBe(NONE);

    await send({ action: 'regroup' });
    expect(tabs[0].groupId).not.toBe(NONE);
    expect(tabs[0].groupId).toBe(tabs[1].groupId);
    expect((await send({ action: 'getGroupMapping' })).mapping).toHaveLength(1);
  });

  it('leaves a group the user made when resetting the session', async () => {
    tabs = [
      ...falcons(),
      makeTab(3, 'Violin lesson', { groupId: 7 }),
      makeTab(4, 'Violin bow', { groupId: 7 }),
    ];
    groups.set(7, { id: 7, title: 'MY GROUP', color: 'red', windowId: 1 });
    await logOfRun();
    expect(tabs[0].groupId).not.toBe(7);

    await send({ action: 'resetSession' });
    expect(tabs[0].groupId).toBe(NONE);
    expect(tabs[1].groupId).toBe(NONE);
    expect(tabs[2].groupId).toBe(7);
    expect(tabs[3].groupId).toBe(7);
    expect(groups.get(7)?.title).toBe('MY GROUP');

    await send({ action: 'regroup' });
    expect(tabs[2].groupId).toBe(7);
    expect(tabs[3].groupId).toBe(7);
    expect(tabs[0].groupId).not.toBe(NONE);
    expect(tabs[0].groupId).toBe(tabs[1].groupId);
  });
});

describe('worker debug hooks', () => {
  const hookNames = [
    'observer',
    'similarityScores',
    'clusters',
    'runClustering',
    'calculateSimilarities',
    'isPaused',
  ] as const;

  afterEach(() => {
    for (const name of hookNames) {
      delete (globalThis as Record<string, unknown>)[name];
    }
  });

  it('keeps grouping internals off globalThis unless Developer mode is on', async () => {
    tabs = falcons();
    await startWorker();
    for (const name of hookNames) {
      expect(globalThis).not.toHaveProperty(name);
    }
  });

  it('publishes the hooks with Developer mode and removes them when it turns off', async () => {
    tabs = falcons();
    await startWorker();
    await turn(true);

    const worker = globalThis as typeof globalThis & {
      observer: unknown;
      similarityScores: unknown[];
      clusters: unknown[];
      runClustering: unknown;
      calculateSimilarities: unknown;
      isPaused: () => boolean;
    };
    expect(worker.observer).toBeDefined();
    expect(Array.isArray(worker.similarityScores)).toBe(true);
    expect(Array.isArray(worker.clusters)).toBe(true);
    expect(typeof worker.runClustering).toBe('function');
    expect(typeof worker.calculateSimilarities).toBe('function');
    expect(worker.isPaused()).toBe(false);

    await send({ action: 'regroup' });
    expect(worker.clusters.length).toBeGreaterThan(0);

    await turn(false);
    for (const name of hookNames) {
      expect(globalThis).not.toHaveProperty(name);
    }
  });

  it('restores the hooks when Developer mode was already on', async () => {
    tabs = falcons();
    local.developerMode = true;
    await startWorker();
    expect(globalThis).toHaveProperty('clusters');
    expect(
      typeof (globalThis as { runClustering?: unknown }).runClustering
    ).toBe('function');
  });
});

function escape(text: string): RegExp {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
}
