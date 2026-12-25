// Live view of open tabs and tab groups
import { useEffect, useState } from 'react';

interface LiveTabs {
  tabs: chrome.tabs.Tab[];
  groups: chrome.tabGroups.TabGroup[];
  isLoading: boolean;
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

  useEffect(() => {
    let latest = 0;

    const load = async () => {
      const request = ++latest;
      try {
        const query =
          scope === 'window'
            ? { windowId: (await chrome.windows.getCurrent()).id }
            : {};
        const [tabs, groups] = await Promise.all([
          chrome.tabs.query(query),
          chrome.tabGroups.query(query),
        ]);
        // Events arrive in bursts, so drop results a newer load has replaced.
        if (request === latest) setState({ tabs, groups, isLoading: false });
      } catch (error) {
        console.error('Failed to load tabs and groups:', error);
        if (request === latest) {
          setState((previous) => ({ ...previous, isLoading: false }));
        }
      }
    };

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

    load();
    events.forEach((event) => event.addListener(load));
    return () => {
      latest = -1;
      events.forEach((event) => event.removeListener(load));
    };
  }, [scope]);

  return state;
}
