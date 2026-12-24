import React from 'react';
import { X } from 'lucide-react';
import { TabFavicon } from './TabFavicon';
import { Button } from '@/components/ui/button';
import { tabHost } from '@/lib/tabs';
import { cn } from '@/lib/utils';

interface TabRowProps {
  tab: chrome.tabs.Tab;
  onFocus: (tab: chrome.tabs.Tab) => void;
  onClose: (tab: chrome.tabs.Tab) => void;
}

export const TabRow: React.FC<TabRowProps> = ({ tab, onFocus, onClose }) => {
  const title = tab.title || tab.url || 'Untitled tab';

  return (
    <li
      className={cn(
        'group/tab hover:bg-muted/60 flex items-center rounded-lg pr-1',
        tab.active && 'bg-muted'
      )}
    >
      <button
        type="button"
        className="focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1.5 pl-2 text-left outline-none focus-visible:ring-3"
        aria-current={tab.active ? 'true' : undefined}
        title={title}
        onClick={() => onFocus(tab)}
      >
        <TabFavicon tab={tab} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{title}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {tabHost(tab.url)}
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        className="opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
        aria-label={`Close ${title}`}
        title="Close tab"
        onClick={() => onClose(tab)}
      >
        <X />
      </Button>
    </li>
  );
};
