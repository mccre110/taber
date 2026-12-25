import React from 'react';
import { Favicon } from '@/newtab/Favicon';

interface TabFaviconProps {
  tab: Pick<chrome.tabs.Tab, 'favIconUrl' | 'title' | 'url'>;
}

export const TabFavicon: React.FC<TabFaviconProps> = ({ tab }) => (
  <Favicon
    url={tab.url}
    fallback={tab.favIconUrl}
    placeholder={
      <span
        aria-hidden
        className="bg-muted text-muted-foreground grid size-4 shrink-0 place-items-center rounded-sm text-[0.625rem] font-medium"
      >
        {(tab.title?.trim()[0] ?? '?').toUpperCase()}
      </span>
    }
  />
);
