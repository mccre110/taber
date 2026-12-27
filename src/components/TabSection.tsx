import React, { useCallback, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { GroupColor } from './GroupColor';
import { GroupRename } from './GroupRename';
import { TabRow } from './TabRow';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { dropAttr, dropHighlight, useTabMove } from '@/hooks/useTabMove';
import { groupColor } from '@/lib/group-colors';
import { closeTab, focusTab } from '@/lib/tabs';
import { cn } from '@/lib/utils';

interface TabSectionProps {
  title: string;
  /** Chrome group color. Leave out for tabs that are in no group. */
  color?: chrome.tabGroups.ColorEnum;
  groupId?: number;
  windowId?: number;
  tabs: chrome.tabs.Tab[];
  /** Keep the section open, for example while its tabs match a search. */
  forceOpen?: boolean;
}

const logFailure = (action: string) => (error: unknown) =>
  console.error(`Failed to ${action} tab:`, error);

export const TabSection: React.FC<TabSectionProps> = ({
  title,
  color,
  groupId,
  windowId,
  tabs,
  forceOpen = false,
}) => {
  const [open, setOpen] = useState(true);
  const move = useTabMove();
  const groupDrop =
    groupId !== undefined
      ? ({ kind: 'into-group', groupId } as const)
      : windowId !== undefined
        ? ({ kind: 'out', windowId } as const)
        : null;
  const reorderDrop =
    groupId !== undefined ? ({ kind: 'before-group', groupId } as const) : null;
  const handleFocus = useCallback(
    (target: chrome.tabs.Tab) =>
      focusTab(target).catch(logFailure('switch to')),
    []
  );
  const handleClose = useCallback(
    (target: chrome.tabs.Tab) => closeTab(target).catch(logFailure('close')),
    []
  );

  const header = (
    <CollapsibleTrigger
      data-drop={
        groupDrop
          ? dropAttr(
              reorderDrop && move.dragging?.kind === 'group'
                ? reorderDrop
                : groupDrop
            )
          : undefined
      }
      className={cn(
        'group/section focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium outline-none focus-visible:ring-3',
        groupDrop &&
          dropHighlight(
            move.dragging?.kind === 'group' && reorderDrop
              ? move.isDropGroup(reorderDrop)
              : move.isDropTab(groupDrop)
          )
      )}
      aria-keyshortcuts={
        groupId !== undefined ? 'Alt+ArrowUp Alt+ArrowDown' : undefined
      }
      onPointerDown={(event) => {
        if (groupId !== undefined) {
          move.startDrag({ kind: 'group', id: groupId }, event);
        }
      }}
      onDragStart={(event) => event.preventDefault()}
      onClick={(event) => {
        if (move.consumeClick()) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (groupId !== undefined) move.groupKeyDown(groupId, event);
      }}
    >
      <span
        className={cn(
          'min-w-0 truncate',
          color ? 'rounded-md px-2 py-0.5' : 'text-muted-foreground'
        )}
        style={
          color && {
            backgroundColor: groupColor(color),
            color: 'var(--group-foreground)',
          }
        }
      >
        {title}
      </span>
      <span className="text-muted-foreground text-xs font-normal tabular-nums">
        {tabs.length}
        <span className="sr-only">{tabs.length === 1 ? ' tab' : ' tabs'}</span>
      </span>
      <ChevronDown className="text-muted-foreground ml-auto size-4 shrink-0 -rotate-90 transition-transform group-data-panel-open/section:rotate-0" />
    </CollapsibleTrigger>
  );

  return (
    <Collapsible open={open || forceOpen} onOpenChange={setOpen}>
      {groupId !== undefined ? (
        <div className="flex items-center gap-0.5">
          {color && (
            <GroupColor groupId={groupId} title={title} color={color} />
          )}
          <GroupRename groupId={groupId} title={title}>
            {header}
          </GroupRename>
        </div>
      ) : (
        header
      )}
      <CollapsibleContent>
        <ul className="space-y-0.5">
          {tabs.map((tab) => (
            <TabRow
              key={tab.id}
              tab={tab}
              onFocus={handleFocus}
              onClose={handleClose}
            />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
};
