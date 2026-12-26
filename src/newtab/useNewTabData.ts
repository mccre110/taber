import { useEffect, useMemo, useState } from 'react';
import { useLiveTabs } from '@/hooks/useLiveTabs';
import {
  SAVED_GROUPS_KEY,
  readSavedGroups,
  type SavedGroup,
} from '@/lib/saved-groups';
import { splitTabs, toClosedItems } from './model';

const CLOSED_LIMIT = 6;
const TOP_SITES_LIMIT = 8;

/** Everything the page shows: open groups and tabs, closed items, top sites. */
export function useNewTabData() {
  const { tabs, groups, isLoading } = useLiveTabs('all');
  const [windowId, setWindowId] = useState<number>();
  const [sessions, setSessions] = useState<chrome.sessions.Session[]>([]);
  const [savedGroups, setSavedGroups] = useState<SavedGroup[]>([]);
  const [topSites, setTopSites] = useState<chrome.topSites.MostVisitedURL[]>(
    []
  );

  useEffect(() => {
    let live = true;

    const loadClosed = async () => {
      try {
        const recent = await chrome.sessions.getRecentlyClosed();
        if (live) setSessions(recent);
      } catch (error) {
        console.error('Failed to load recently closed tabs:', error);
      }
    };

    const loadSaved = async () => {
      try {
        const saved = await readSavedGroups();
        if (live) setSavedGroups(saved);
      } catch (error) {
        console.error('Failed to load saved groups:', error);
      }
    };
    const onStorageChanged = (
      changes: { [key: string]: chrome.storage.StorageChange },
      area: string
    ) => {
      if (area === 'local' && changes[SAVED_GROUPS_KEY]) loadSaved();
    };

    loadClosed();
    loadSaved();
    chrome.topSites
      .get()
      .then((sites) => {
        if (live) setTopSites(sites.slice(0, TOP_SITES_LIMIT));
      })
      .catch((error) => console.error('Failed to load top sites:', error));
    chrome.windows
      .getCurrent()
      .then((current) => {
        if (live) setWindowId(current.id);
      })
      .catch((error) => console.error('Failed to read window:', error));

    chrome.sessions.onChanged.addListener(loadClosed);
    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => {
      live = false;
      chrome.sessions.onChanged.removeListener(loadClosed);
      chrome.storage.onChanged.removeListener(onStorageChanged);
    };
  }, []);

  const split = useMemo(() => splitTabs(tabs, groups), [tabs, groups]);

  const closed = useMemo(() => {
    // The page already lists tabs that are open again or in a saved group.
    const listedUrls = new Set<string>([
      ...tabs.flatMap((tab) => tab.url ?? []),
      ...savedGroups.flatMap((group) => group.tabs.map((tab) => tab.url)),
    ]);
    return toClosedItems(sessions, CLOSED_LIMIT, listedUrls);
  }, [sessions, savedGroups, tabs]);

  return {
    isLoading,
    windowId,
    savedGroups,
    closed,
    topSites,
    tabs,
    groups,
    ...split,
  };
}
