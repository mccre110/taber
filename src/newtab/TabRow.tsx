import React from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { closeTab, tabHost } from '@/lib/tabs';
import { Favicon } from './Favicon';
import { switchTo } from './actions';

export const ROW_CLASS =
  'hover:bg-muted focus-visible:ring-ring/50 flex h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-3';

export const TabRow: React.FC<{ tab: chrome.tabs.Tab }> = React.memo(
  function TabRow({ tab }) {
    const title = tab.title || tab.url || 'Untitled';
    return (
      <li className="group/row relative">
        <button
          type="button"
          className={`${ROW_CLASS} group-focus-within/row:pr-9 group-hover/row:pr-9`}
          title={`${title}\n${tab.url ?? ''}`}
          onClick={() => switchTo(tab).catch(console.error)}
        >
          <Favicon url={tab.url} fallback={tab.favIconUrl} />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <span className="text-muted-foreground max-w-32 shrink-0 truncate text-xs group-focus-within/row:hidden group-hover/row:hidden">
            {tabHost(tab.url)}
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={`Close ${title}`}
          className="absolute top-1.5 right-1.5 opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
          onClick={() => closeTab(tab).catch(console.error)}
        >
          <X />
        </Button>
      </li>
    );
  }
);
