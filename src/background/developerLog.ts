// Keeps the developer log. Nothing is logged unless Developer mode is on, and
// this is the only place where a tab's title or address can enter the log.
import {
  DEVELOPER_LOG_KEY,
  DEVELOPER_MODE_KEY,
  type LogArea,
  type LogEntry,
  type LoggedTab,
  type LogLevel,
  type LogLine,
} from '../lib/developer-log';

export const MAX_ENTRIES = 1000;
export const MAX_CHARACTERS = 500_000;
const MAX_TABS_PER_ENTRY = 300;
const MAX_TEXT = 200;
const SAVE_DELAY_MS = 200;

let isOn = false;
let entries: LogEntry[] = [];
/** Length of each entry as JSON, in the same order as `entries`. */
let sizes: number[] = [];
let totalSize = 0;
let nextId = 1;

let saveTimer: ReturnType<typeof setTimeout> | undefined;
// Writes run in order, so a late save cannot bring back a deleted log.
let writes: Promise<unknown> = Promise.resolve();
function write(work: () => Promise<unknown>): Promise<unknown> {
  const result = writes.then(work);
  writes = result.catch(() => {});
  return result;
}

export const isDeveloperModeOn = () => isOn;

function add(entry: LogEntry): void {
  const size = JSON.stringify(entry).length;
  entries.push(entry);
  sizes.push(size);
  totalSize += size;
  while (entries.length > MAX_ENTRIES || totalSize > MAX_CHARACTERS) {
    entries.shift();
    totalSize -= sizes.shift()!;
  }
}

function empty(): void {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  entries = [];
  sizes = [];
  totalSize = 0;
}

function scheduleSave(): void {
  saveTimer ??= setTimeout(() => {
    saveTimer = undefined;
    write(async () => {
      if (isOn) {
        await chrome.storage.session.set({ [DEVELOPER_LOG_KEY]: entries });
      }
    }).catch((error) =>
      console.error('Failed to save the developer log:', error)
    );
  }, SAVE_DELAY_MS);
}

/**
 * Adds an entry. The callback runs only while Developer mode is on, so a caller
 * can do slow work in it. A failure in it never reaches the caller.
 */
export function log(
  area: LogArea,
  describe: () => LogLine | string,
  level: LogLevel = 'info'
): void {
  if (!isOn) return;
  try {
    const described = describe();
    const line =
      typeof described === 'string' ? { message: described } : described;
    const hidden = (line.tabs?.length ?? 0) - MAX_TABS_PER_ENTRY;
    add({
      id: nextId++,
      at: Date.now(),
      level,
      area,
      ...line,
      ...(hidden > 0 && {
        tabs: line.tabs!.slice(0, MAX_TABS_PER_ENTRY),
        moreTabs: hidden,
      }),
    });
    scheduleSave();
  } catch (error) {
    console.error('Failed to add to the developer log:', error);
  }
}

/** Error text without web or file addresses, which may be a private tab's. */
export function errorText(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text
    .replace(/\b(?:https?|file|ftp|data|blob):\S+/gi, '(address left out)')
    .slice(0, MAX_TEXT);
}

/** Prints an error, and logs it. `what` must not hold a title or address. */
export function reportError(what: string, error: unknown): void {
  console.error(`${what}:`, error);
  log('browser', () => `${what}: ${errorText(error)}`, 'error');
}

/** The address without its query, fragment or sign-in details. */
function logAddress(url: string): string {
  if (/^data:/i.test(url)) return 'data:';
  return url
    .split(/[?#]/, 1)[0]
    .replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/]*@/i, '$1')
    .slice(0, MAX_TEXT);
}

/** Tabs without a title show their address instead, usually without scheme. */
export function titleIsAddress(title: string, url: string): boolean {
  const bare = (text: string) =>
    text
      .toLowerCase()
      .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
      .replace(/^www\./, '');
  const host = bare(url).split(/[/?#]/, 1)[0];
  return (
    host !== '' &&
    bare(title).startsWith(host) &&
    /^(:\d+)?([/?#]|$)/.test(bare(title).slice(host.length))
  );
}

/** A title can be an address or contain one, so the same parts are left out. */
function logTitle(title: string, url: string): string {
  if (/^data:/i.test(title)) return 'data:';
  // Cut first, because the patterns below take very long on a long title.
  const text = title.slice(0, MAX_TEXT);
  return titleIsAddress(text, url)
    ? text.split(/[?#]/, 1)[0]
    : text
        .replace(/([a-z][a-z0-9+.-]*:\/\/[^\s?#]*)[?#]\S*/gi, '$1')
        .replace(/^([^\s?#]*[./][^\s?#]*)[?#]\S*$/, '$1');
}

type BrowserTab = Pick<chrome.tabs.Tab, 'id' | 'windowId'> &
  Partial<Pick<chrome.tabs.Tab, 'title' | 'url' | 'incognito'>>;

/** Anything not known to be a normal tab counts as private. */
export const isPrivate = (tab: { incognito?: boolean }) =>
  tab.incognito !== false;

export function logTab(tab: BrowserTab, note?: string): LoggedTab {
  const place = { id: tab.id ?? -1, windowId: tab.windowId };
  const url = tab.url ?? '';
  return {
    ...place,
    ...(isPrivate(tab)
      ? { private: true as const }
      : {
          title: logTitle(tab.title ?? '', url),
          address: logAddress(url),
        }),
    ...(note && { note }),
  };
}

/**
 * The name of a group with these tabs, or nothing if any may be private.
 *
 * Taber builds names from title words, so a title with an address in it can put
 * part of that address in the name. A name is only logged if the titles and
 * addresses in the log have all its words, or if the user typed it.
 */
export function logGroupName(
  name: string | undefined,
  members: BrowserTab[],
  isTyped = false
): { groupName?: string } {
  if (!name || members.length === 0 || members.some(isPrivate)) return {};
  const logged = members
    .map((tab) => logTab(tab))
    .map(({ title, address }) => `${title} ${address}`)
    .join(' ')
    .toLowerCase();
  const words = name.toLowerCase().split(/\s+/);
  return isTyped || words.every((word) => logged.includes(word))
    ? { groupName: logTitle(name, '') }
    : {};
}

export const windowName = (windowId: number, tabs: BrowserTab[]) =>
  `${tabs.some((tab) => tab.windowId === windowId && isPrivate(tab)) ? 'private ' : ''}window ${windowId}`;

export const plural = (count: number, noun: string) =>
  `${count} ${noun}${count === 1 ? '' : 's'}`;

/** What is unusual about a tab, such as being suspended. */
export function tabStates(tab: chrome.tabs.Tab): string[] {
  const url = tab.url ?? '';
  const states: string[] = [];
  if (tab.discarded) states.push('suspended by the browser');
  else if (tab.status === 'unloaded') states.push('not loaded');
  else if (tab.status === 'loading') states.push('loading');
  if ((tab as { frozen?: boolean }).frozen) states.push('frozen');
  if (/^(chrome|moz|safari-web)-extension:/.test(url)) {
    states.push(
      /suspend|discard/i.test(url)
        ? 'suspended by another extension'
        : 'extension page'
    );
  } else if (/^(chrome|about|edge|brave|resource|view-source):/.test(url)) {
    states.push('browser page');
  }
  if (tab.title && titleIsAddress(tab.title, url)) {
    states.push('showing only an address');
  }
  return states;
}

/** Logs that the browser gave a tab a new id, as Chrome does to suspend it. */
export async function logNewTabId(oldId: number, newId: number): Promise<void> {
  if (!isOn) return;
  const tab = await chrome.tabs.get(newId).catch(() => undefined);
  log('tabs', () => ({
    message: `The browser gave tab ${oldId} a new id: it is now tab ${newId}`,
    ...(tab && { tabs: [logTab(tab, tabStates(tab).join(', '))] }),
  }));
}

const onTabAttached = (
  tabId: number,
  { newWindowId }: chrome.tabs.TabAttachInfo
) =>
  log(
    'tabs',
    () =>
      isTaberMoving()
        ? `Tab ${tabId} moved to window ${newWindowId} while Taber was changing groups`
        : `Tab ${tabId} moved to window ${newWindowId}. Taber was not changing groups`,
    isTaberMoving() ? 'warning' : 'info'
  );
const onGroupCreated = (group: chrome.tabGroups.TabGroup) => {
  if (isTaberMoving()) return;
  log(
    'groups',
    () =>
      `Group ${group.id} appeared in window ${group.windowId}. Taber did not make it`
  );
};
const onGroupRemoved = (group: chrome.tabGroups.TabGroup) => {
  if (isTaberMoving()) return;
  log(
    'groups',
    () =>
      `Group ${group.id} was closed or ungrouped in window ${group.windowId}. Taber did not do it`
  );
};

let isTaberMoving = () => false;

/** `check` tells changes that Taber makes from those of the user or browser. */
export function setTaberMovingCheck(check: () => boolean): void {
  isTaberMoving = check;
}

// Added only while Developer mode is on, so that these events do not wake the
// worker for everyone else.
function watchBrowser(): void {
  chrome.tabs.onAttached?.addListener(onTabAttached);
  chrome.tabGroups.onCreated?.addListener(onGroupCreated);
  chrome.tabGroups.onRemoved?.addListener(onGroupRemoved);
}

function stopWatchingBrowser(): void {
  chrome.tabs.onAttached?.removeListener(onTabAttached);
  chrome.tabGroups.onCreated?.removeListener(onGroupCreated);
  chrome.tabGroups.onRemoved?.removeListener(onGroupRemoved);
}

/** Restores the log. Returns whether it has entries from this session. */
export async function loadDeveloperLog(): Promise<boolean> {
  try {
    const local = await chrome.storage.local.get([DEVELOPER_MODE_KEY]);
    if (local[DEVELOPER_MODE_KEY] !== true) return false;
    const session = await chrome.storage.session.get([DEVELOPER_LOG_KEY]);
    const saved: LogEntry[] = session[DEVELOPER_LOG_KEY] ?? [];
    empty();
    saved.forEach(add);
    nextId = (entries.at(-1)?.id ?? 0) + 1;
    isOn = true;
    watchBrowser();
    return entries.length > 0;
  } catch (error) {
    console.error('Failed to load the developer log:', error);
    return false;
  }
}

/** Turning Developer mode off deletes the log. */
export async function setDeveloperMode(on: boolean): Promise<void> {
  if (on) {
    await write(() => chrome.storage.local.set({ [DEVELOPER_MODE_KEY]: true }));
    if (isOn) return;
    isOn = true;
    watchBrowser();
    log('start', () => 'Developer mode was turned on');
    return;
  }
  isOn = false;
  stopWatchingBrowser();
  empty();
  await write(() =>
    Promise.all([
      chrome.storage.local.remove(DEVELOPER_MODE_KEY),
      chrome.storage.session.remove(DEVELOPER_LOG_KEY),
    ])
  );
}

export async function clearDeveloperLog(): Promise<void> {
  empty();
  await write(() => chrome.storage.session.remove(DEVELOPER_LOG_KEY));
}
