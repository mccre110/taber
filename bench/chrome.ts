import type { FixtureTab } from './fixtures';

type Listener = (...args: unknown[]) => unknown;

export interface Listeners {
  message: Listener[];
  alarm: Listener[];
}

const NO_GROUP = -1;

/**
 * An in-memory stand-in for the parts of the extension API that the background
 * worker uses. Calls cost almost nothing here, so timings leave out what the
 * browser itself would add. Storage does convert values to JSON and back,
 * because that cost grows with what Taber saves.
 */
export class FakeChrome {
  readonly api: typeof chrome;
  /** Every call that would cross into the browser process. */
  calls = 0;
  /** Calls that change what the user sees in the tab strip. */
  groupCalls = 0;
  storageBytes = 0;

  private tabs = new Map<number, chrome.tabs.Tab>();
  private groups = new Map<number, chrome.tabGroups.TabGroup>();
  private nextGroupId = 1;
  /** Listeners of the title model page, which hears the worker's messages. */
  private pageListeners: Listener[] = [];
  private listeners: Listeners = { message: [], alarm: [] };

  constructor(getURL: (path: string) => string) {
    const event = { addListener() {}, removeListener() {} };
    const eventFor = (name: keyof Listeners) => ({
      addListener: (listener: Listener) => this.listeners[name].push(listener),
    });
    this.api = {
      runtime: {
        getURL,
        onInstalled: event,
        onMessage: eventFor('message'),
        sendMessage: (
          message: unknown,
          respond: (response: unknown) => void
        ) => {
          this.calls += 1;
          // Chrome copies messages too, and vectors are large.
          const copy = (value: unknown) => JSON.parse(JSON.stringify(value));
          for (const listener of this.pageListeners) {
            listener(copy(message), {}, (reply: unknown) =>
              respond(copy(reply))
            );
          }
        },
      },
      alarms: {
        create: async () => {},
        clear: async () => true,
        onAlarm: eventFor('alarm'),
      },
      storage: { local: this.storageArea(), session: this.storageArea() },
      tabs: {
        onCreated: event,
        onActivated: event,
        onRemoved: event,
        onUpdated: event,
        query: async () => {
          this.calls += 1;
          return this.listTabs().map((tab) => ({ ...tab }));
        },
        group: async (options: chrome.tabs.GroupOptions) => this.group(options),
        ungroup: async (ids: number | number[]) => {
          this.countChange();
          this.move([ids].flat(), NO_GROUP);
        },
      },
      tabGroups: {
        TAB_GROUP_ID_NONE: NO_GROUP,
        onCreated: event,
        onUpdated: event,
        onRemoved: event,
        query: async () => {
          this.calls += 1;
          return this.listGroups().map((group) => ({ ...group }));
        },
        get: async (id: number) => {
          this.calls += 1;
          return { ...this.requireGroup(id) };
        },
        update: async (
          id: number,
          update: chrome.tabGroups.UpdateProperties
        ) => {
          this.countChange();
          return { ...Object.assign(this.requireGroup(id), update) };
        },
      },
    } as unknown as typeof chrome;
  }

  sendMessage(message: Record<string, unknown>): Promise<unknown> {
    return new Promise((resolve) => {
      for (const listener of this.listeners.message) {
        listener(message, {}, resolve);
      }
    });
  }

  fireAlarm(name: string): void {
    for (const listener of this.listeners.alarm) listener({ name });
  }

  /** Swaps the running worker's listeners, as when Chrome restarts it. */
  replaceListeners(next: Listeners = { message: [], alarm: [] }): Listeners {
    const previous = this.listeners;
    this.listeners = next;
    return previous;
  }

  async openModelPage(load: () => Promise<unknown>): Promise<void> {
    const worker = this.replaceListeners();
    await load();
    this.pageListeners = this.replaceListeners(worker).message;
  }

  closeAll(): void {
    this.tabs.clear();
    this.groups.clear();
  }

  open(id: number, tab: FixtureTab): void {
    this.tabs.set(id, {
      id,
      ...tab,
      groupId: NO_GROUP,
      pinned: false,
    } as chrome.tabs.Tab);
  }

  close(id: number): void {
    this.tabs.delete(id);
    this.dropEmptyGroups();
  }

  groupOf(id: number): chrome.tabGroups.TabGroup | undefined {
    return this.groups.get(this.tabs.get(id)?.groupId ?? NO_GROUP);
  }

  listTabs(): chrome.tabs.Tab[] {
    return [...this.tabs.values()];
  }

  listGroups(): chrome.tabGroups.TabGroup[] {
    return [...this.groups.values()];
  }

  private group({ groupId, tabIds }: chrome.tabs.GroupOptions): number {
    this.countChange();
    const ids = [tabIds ?? []].flat();
    const id = groupId ?? this.nextGroupId++;
    if (groupId === undefined) {
      const windowId = this.tabs.get(ids[0])!.windowId;
      this.groups.set(id, {
        id,
        windowId,
        title: '',
        color: 'grey',
        collapsed: false,
      } as chrome.tabGroups.TabGroup);
    }
    this.requireGroup(id);
    this.move(ids, id);
    return id;
  }

  private countChange(): void {
    this.calls += 1;
    this.groupCalls += 1;
  }

  private move(ids: number[], groupId: number): void {
    for (const id of ids) {
      const tab = this.tabs.get(id);
      if (!tab) throw new Error(`No tab with id: ${id}.`);
      tab.groupId = groupId;
    }
    this.dropEmptyGroups();
  }

  private dropEmptyGroups(): void {
    const used = new Set(this.listTabs().map((tab) => tab.groupId));
    for (const id of this.groups.keys()) {
      if (!used.has(id)) this.groups.delete(id);
    }
  }

  private requireGroup(id: number): chrome.tabGroups.TabGroup {
    const group = this.groups.get(id);
    if (!group) throw new Error(`No group with id: ${id}.`);
    return group;
  }

  private storageArea() {
    const values = new Map<string, string>();
    return {
      get: async (keys: string[]) => {
        this.calls += 1;
        return Object.fromEntries(
          keys
            .filter((key) => values.has(key))
            .map((key) => [key, JSON.parse(values.get(key)!)])
        );
      },
      set: async (items: Record<string, unknown>) => {
        this.calls += 1;
        for (const [key, value] of Object.entries(items)) {
          const json = JSON.stringify(value);
          this.storageBytes += json.length;
          values.set(key, json);
        }
      },
      remove: async (keys: string | string[]) => {
        this.calls += 1;
        for (const key of [keys].flat()) values.delete(key);
      },
    };
  }
}
