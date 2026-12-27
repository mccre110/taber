import React from 'react';
import { X } from 'lucide-react';
import { DragHandle } from './DragHandle';
import { TabFavicon } from './TabFavicon';
import { Button } from '@/components/ui/button';
import { dropAttr, dropHighlight, useTabMove } from '@/hooks/useTabMove';
import { cn } from '@/lib/utils';

interface TabRowProps {
  tab: chrome.tabs.Tab;
  onFocus: (tab: chrome.tabs.Tab) => void;
  onClose: (tab: chrome.tabs.Tab) => void;
}

export const TabRow: React.FC<TabRowProps> = React.memo(function TabRow({
  tab,
  onFocus,
  onClose,
}) {
  const title = tab.title || tab.url || 'Untitled tab';
  const move = useTabMove();
  const before =
    tab.id !== undefined
      ? { kind: 'before-tab' as const, tabId: tab.id }
      : null;
  const after =
    tab.id !== undefined ? { kind: 'after-tab' as const, tabId: tab.id } : null;
  const grabbed =
    move.draggingMoved &&
    move.dragging?.kind === 'tab' &&
    move.dragging.id === tab.id;

  return (
    <li
      data-drop={before ? dropAttr(before) : undefined}
      className={cn(
        'group/tab hover:bg-muted/60 flex items-center rounded-lg pr-1',
        tab.active && 'bg-muted',
        grabbed && 'cursor-grabbing opacity-50',
        before &&
          dropHighlight(
            move.isDropTab(before) || (after !== null && move.isDropTab(after))
          )
      )}
      onPointerDown={(event) => {
        if (tab.id !== undefined)
          move.startDrag({ kind: 'tab', id: tab.id }, event);
      }}
      onDragStart={(event) => event.preventDefault()}
    >
      <DragHandle className="pl-1" />
      <button
        type="button"
        className="focus-visible:ring-ring/50 flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1.5 pl-1 text-left outline-none focus-visible:ring-3"
        aria-current={tab.active ? 'true' : undefined}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
        title={tab.url ? `${title}\n${tab.url}` : title}
        onClick={() => {
          if (move.consumeClick()) return;
          onFocus(tab);
        }}
        onKeyDown={(event) => {
          if (tab.id !== undefined) move.tabKeyDown(tab.id, event);
        }}
      >
        <TabFavicon tab={tab} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">{title}</span>
          <span className="text-muted-foreground block truncate text-xs">
            {tab.url}
          </span>
        </span>
      </button>
      <Button
        variant="ghost"
        size="icon-xs"
        data-no-drag=""
        className="opacity-0 group-hover/tab:opacity-100 focus-visible:opacity-100"
        aria-label={`Close ${title}`}
        title="Close tab"
        onClick={() => onClose(tab)}
      >
        <X />
      </Button>
    </li>
  );
});
