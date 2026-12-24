import { useEffect, useMemo, useState } from 'react';
import { useLiveTabs } from '@/hooks/useLiveTabs';
import { splitTabs, toClosedItems, type ClosedItem } from './model';

const CLOSED_LIMIT = 6;
const TOP_SITES_LIMIT = 8;

/** Everything the page shows: open groups and tabs, closed items, top sites. */
export function useNewTabData() {
  const { tabs, groups, isLoading } = useLiveTabs('all');
  const [windowId, setWindowId] = useState<number>();
  const [closed, setClosed] = useState<ClosedItem[]>([]);
  const [topSites, setTopSites] = useState<chrome.topSites.MostVisitedURL[]>(
    []
  );

  useEffect(() => {
    let live = true;

    const loadClosed = async () => {
      try {
        const sessions = await chrome.sessions.getRecentlyClosed();
        if (live) setClosed(toClosedItems(sessions, CLOSED_LIMIT));
      } catch (error) {
        console.error('Failed to load recently closed tabs:', error);
      }
    };

    loadClosed();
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
    return () => {
      live = false;
      chrome.sessions.onChanged.removeListener(loadClosed);
    };
  }, []);

  const split = useMemo(() => splitTabs(tabs, groups), [tabs, groups]);

  return { isLoading, windowId, closed, topSites, ...split };
}
