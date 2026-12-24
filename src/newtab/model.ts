// Pure helpers that turn browser state into what the new tab page shows.

export interface TaskGroup {
  id: number;
  title: string;
  color: chrome.tabGroups.ColorEnum;
  windowId: number;
  tabs: chrome.tabs.Tab[];
}

export interface ClosedItem {
  sessionId: string;
  title: string;
  url?: string;
  tabCount: number;
}

const NEW_TAB_URLS = [
  'chrome://newtab',
  'chrome://new-tab-page',
  'edge://newtab',
  'about:newtab',
  'about:home',
  'about:blank',
];

export function isNewTabUrl(url: string | undefined): boolean {
  if (!url) return true;
  return (
    NEW_TAB_URLS.some((prefix) => url.startsWith(prefix)) ||
    /^(chrome|moz)-extension:\/\/[^/]+\/(chrome_url_overrides\/)?newtab\.html/.test(
      url
    )
  );
}

function lastUsed(tab: chrome.tabs.Tab): number {
  return (tab as { lastAccessed?: number }).lastAccessed ?? 0;
}

const byLastUsed = (a: chrome.tabs.Tab, b: chrome.tabs.Tab) =>
  lastUsed(b) - lastUsed(a);

/** Splits open tabs into groups and loose tabs, most recently used first. */
export function splitTabs(
  tabs: chrome.tabs.Tab[],
  groups: chrome.tabGroups.TabGroup[]
): { tasks: TaskGroup[]; loose: chrome.tabs.Tab[] } {
  const real = tabs
    .filter((tab) => tab.id !== undefined && !isNewTabUrl(tab.url))
    .sort(byLastUsed);

  const tasks = groups
    .map((group) => ({
      id: group.id,
      title: group.title || 'Unnamed group',
      color: group.color,
      windowId: group.windowId,
      tabs: real.filter((tab) => tab.groupId === group.id),
    }))
    .filter((task) => task.tabs.length > 0)
    .sort((a, b) => byLastUsed(a.tabs[0], b.tabs[0]));

  const grouped = new Set(
    tasks.flatMap((task) => task.tabs.map((tab) => tab.id))
  );
  return { tasks, loose: real.filter((tab) => !grouped.has(tab.id)) };
}

export function toClosedItems(
  sessions: chrome.sessions.Session[],
  limit: number
): ClosedItem[] {
  const items: ClosedItem[] = [];
  for (const { tab, window } of sessions) {
    if (tab?.sessionId && !isNewTabUrl(tab.url)) {
      items.push({
        sessionId: tab.sessionId,
        title: tab.title || tab.url!,
        url: tab.url,
        tabCount: 1,
      });
    } else if (window?.sessionId) {
      const tabs = (window.tabs ?? []).filter((t) => !isNewTabUrl(t.url));
      if (tabs.length === 0) continue;
      const title = tabs[0].title || tabs[0].url!;
      items.push({
        sessionId: window.sessionId,
        title:
          tabs.length === 1 ? title : `${title} and ${tabs.length - 1} more`,
        url: tabs[0].url,
        tabCount: tabs.length,
      });
    }
  }
  return items.slice(0, limit);
}

export function hostOf(url: string | undefined): string {
  if (!url) return '';
  try {
    const { hostname, protocol } = new URL(url);
    return hostname.replace(/^www\./, '') || protocol.replace(':', '');
  } catch {
    return '';
  }
}

/** Open tabs whose title, address or group name contains every typed word. */
export function matchTabs(
  query: string,
  tasks: TaskGroup[],
  loose: chrome.tabs.Tab[],
  limit: number
): { tab: chrome.tabs.Tab; task?: TaskGroup }[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const all = [
    ...tasks.flatMap((task) => task.tabs.map((tab) => ({ tab, task }))),
    ...loose.map((tab) => ({ tab, task: undefined })),
  ];
  return all
    .filter(({ tab, task }) => {
      const text =
        `${tab.title ?? ''} ${tab.url ?? ''} ${task?.title ?? ''}`.toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => byLastUsed(a.tab, b.tab))
    .slice(0, limit);
}

/** The address to open when the text is one, or null when it is a search. */
export function toAddress(text: string): string | null {
  const value = text.trim();
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\//i.test(value)) {
    return URL.canParse(value) ? value : null;
  }
  if (/^localhost(:\d+)?(\/.*)?$/i.test(value)) return `http://${value}`;
  if (/^([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(value)) {
    return `https://${value}`;
  }
  return null;
}
