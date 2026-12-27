import React from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DragHandle } from '@/components/DragHandle';
import { dropAttr, dropHighlight, useTabMove } from '@/hooks/useTabMove';
import { closeTab, tabHost } from '@/lib/tabs';
import { cn } from '@/lib/utils';
import { Favicon } from './Favicon';
import { switchTo } from './actions';

export const ROW_CLASS =
  'hover:bg-muted focus-visible:ring-ring/50 flex h-9 w-full min-w-0 items-center gap-2.5 rounded-lg px-2 text-left text-sm outline-none focus-visible:ring-3';

export const TabRow: React.FC<{ tab: chrome.tabs.Tab }> = React.memo(
  function TabRow({ tab }) {
    const title = tab.title || tab.url || 'Untitled';
    const move = useTabMove();
    const drop =
      tab.id !== undefined
        ? ({ kind: 'before-tab', tabId: tab.id } as const)
        : null;
    const grabbed =
      move.draggingMoved &&
      move.dragging?.kind === 'tab' &&
      move.dragging.id === tab.id;
    return (
      <li
        className={cn(
          'group/row relative',
          grabbed && 'cursor-grabbing opacity-50',
          drop &&
            dropHighlight(
              move.isDropTab(drop) ||
                move.isDropTab({ kind: 'after-tab', tabId: tab.id! })
            )
        )}
        data-drop={drop ? dropAttr(drop) : undefined}
        onPointerDown={(event) => {
          if (tab.id !== undefined) {
            move.startDrag({ kind: 'tab', id: tab.id }, event);
          }
        }}
        onDragStart={(event) => event.preventDefault()}
      >
        <button
          type="button"
          className={`${ROW_CLASS} group-focus-within/row:pr-9 group-hover/row:pr-9`}
          title={`${title}\n${tab.url ?? ''}`}
          aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
          onClick={() => {
            if (move.consumeClick()) return;
            switchTo(tab).catch(console.error);
          }}
          onKeyDown={(event) => {
            if (tab.id !== undefined) move.tabKeyDown(tab.id, event);
          }}
        >
          <DragHandle />
          <Favicon url={tab.url} fallback={tab.favIconUrl} />
          <span className="min-w-0 flex-1 truncate">{title}</span>
          <span className="text-muted-foreground max-w-32 shrink-0 truncate text-xs group-focus-within/row:hidden group-hover/row:hidden">
            {tabHost(tab.url)}
          </span>
        </button>
        <Button
          variant="ghost"
          size="icon-xs"
          data-no-drag=""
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
