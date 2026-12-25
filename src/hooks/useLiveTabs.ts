// Live view of open tabs and tab groups
import { useCallback, useEffect, useRef, useState } from 'react';

interface LiveTabs {
  tabs: chrome.tabs.Tab[];
  groups: chrome.tabGroups.TabGroup[];
  isLoading: boolean;
}

const COALESCE_MS = 75;

function tabIdentityKey(tab: chrome.tabs.Tab): string {
  return [
    tab.id,
    tab.title,
    tab.url,
    tab.pendingUrl,
    tab.favIconUrl,
    tab.windowId,
    tab.groupId,
    tab.pinned,
    tab.active,
    tab.index,
    tab.lastAccessed,
  ].join('|');
}

function reuseStableTabs(
  previous: chrome.tabs.Tab[],
  incoming: chrome.tabs.Tab[]
): chrome.tabs.Tab[] {
  const byId = new Map(
    previous
      .filter((tab) => tab.id !== undefined)
      .map((tab) => [tab.id!, tab] as const)
  );
  return incoming.map((tab) => {
    if (tab.id === undefined) {
      return tab;
    }
    const existing = byId.get(tab.id);
    if (existing && tabIdentityKey(existing) === tabIdentityKey(tab)) {
      return existing;
    }
    return tab;
  });
}

/**
 * Tabs and groups that stay in sync with the browser. Covers the current
 * window by default, or every window with `scope: 'all'`.
 */
export function useLiveTabs(scope: 'window' | 'all' = 'window'): LiveTabs {
  const [state, setState] = useState<LiveTabs>({
    tabs: [],
    groups: [],
    isLoading: true,
  });
  const reloadPending = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const query =
        scope === 'window'
          ? { windowId: (await chrome.windows.getCurrent()).id }
          : {};
      const [tabs, groups] = await Promise.all([
        chrome.tabs.query(query),
        chrome.tabGroups.query(query),
      ]);
      if (request !== latestRequest.current) {
        return;
      }
      setState((previous) => ({
        tabs: reuseStableTabs(previous.tabs, tabs),
        groups,
        isLoading: false,
      }));
    } catch (error) {
      console.error('Failed to load tabs and groups:', error);
      if (request === latestRequest.current) {
        setState((previous) => ({ ...previous, isLoading: false }));
      }
    }
  }, [scope]);

  const scheduleLoad = useCallback(
    (immediate = false) => {
      if (!immediate && typeof document !== 'undefined' && document.hidden) {
        reloadPending.current = true;
        return;
      }
      if (immediate) {
        if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        void load();
        return;
      }
      if (timerRef.current) {
        return;
      }
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void load();
      }, COALESCE_MS);
    },
    [load]
  );

  useEffect(() => {
    const bootstrap = setTimeout(() => scheduleLoad(true), 0);

    const onVisible = () => {
      if (!document.hidden && reloadPending.current) {
        reloadPending.current = false;
        scheduleLoad(true);
      }
    };
    document.addEventListener('visibilitychange', onVisible);

    const events = [
      chrome.tabs.onCreated,
      chrome.tabs.onRemoved,
      chrome.tabs.onUpdated,
      chrome.tabs.onActivated,
      chrome.tabs.onMoved,
      chrome.tabs.onAttached,
      chrome.tabs.onDetached,
      chrome.tabGroups.onCreated,
      chrome.tabGroups.onRemoved,
      chrome.tabGroups.onUpdated,
    ] as unknown as chrome.events.Event<() => void>[];

    const onEvent = () => scheduleLoad();
    events.forEach((event) => event.addListener(onEvent));

    return () => {
      clearTimeout(bootstrap);
      latestRequest.current += 1;
      document.removeEventListener('visibilitychange', onVisible);
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
      events.forEach((event) => event.removeListener(onEvent));
    };
  }, [load, scheduleLoad]);

  return state;
}
