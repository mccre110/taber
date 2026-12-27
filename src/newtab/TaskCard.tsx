import React, { useState } from 'react';
import { ChevronDown, Minus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { GroupRename } from '@/components/GroupRename';
import { dropAttr, dropHighlight, useTabMove } from '@/hooks/useTabMove';
import { groupColor } from '@/lib/group-colors';
import { cn } from '@/lib/utils';
import { ExpandableList } from './ExpandableList';
import { TabRow } from './TabRow';
import type { TaskGroup } from './model';

interface TaskCardProps {
  task: TaskGroup;
  inOtherWindow: boolean;
  onToggle: () => void;
  onMinimize: () => Promise<void>;
}

export const TaskCard: React.FC<TaskCardProps> = ({
  task,
  inOtherWindow,
  onToggle,
  onMinimize,
}) => {
  const [isBusy, setIsBusy] = useState(false);
  const isPrivate = task.tabs.some((tab) => tab.incognito);
  const move = useTabMove();
  const into = { kind: 'into-group' as const, groupId: task.id };
  const reorder = { kind: 'before-group' as const, groupId: task.id };

  return (
    <Card
      size="sm"
      data-drop={dropAttr(move.dragging?.kind === 'group' ? reorder : into)}
      className={cn(
        'gap-1.5 px-2',
        dropHighlight(
          move.dragging?.kind === 'group'
            ? move.isDropGroup(reorder) ||
                move.isDropGroup({ kind: 'after-group', groupId: task.id })
            : move.isDropTab(into)
        )
      )}
    >
      <div className="flex items-center gap-1 pr-0.5">
        <h3 className="min-w-0 flex-1 font-medium">
          <GroupRename groupId={task.id} title={task.title}>
            <button
              type="button"
              aria-expanded={!task.collapsed}
              aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
              title={task.collapsed ? 'Expand group' : 'Collapse group'}
              className="focus-visible:ring-ring/50 flex h-7 w-full items-center gap-2.5 rounded-lg px-2 text-left outline-none focus-visible:ring-3"
              onClick={() => {
                if (move.consumeClick()) return;
                onToggle();
              }}
              onPointerDown={(event) =>
                move.startDrag({ kind: 'group', id: task.id }, event)
              }
              onDragStart={(event) => event.preventDefault()}
              onKeyDown={(event) => move.groupKeyDown(task.id, event)}
            >
              <span
                aria-hidden
                className="mx-0.5 size-3 shrink-0 rounded-full"
                style={{ backgroundColor: groupColor(task.color) }}
              />
              <span className="min-w-0 truncate">{task.title}</span>
              <ChevronDown
                className={cn(
                  'text-muted-foreground size-4 shrink-0 transition-transform',
                  task.collapsed && '-rotate-90'
                )}
              />
              <span className="text-muted-foreground ml-auto shrink-0 text-xs font-normal">
                {task.tabs.length} {task.tabs.length === 1 ? 'tab' : 'tabs'}
                {inOtherWindow && ', other window'}
              </span>
            </button>
          </GroupRename>
        </h3>
        <Button
          variant="ghost"
          size="icon-sm"
          data-no-drag=""
          aria-label={`Minimize ${task.title}`}
          title={
            isPrivate
              ? "Groups in private windows can't be minimized"
              : 'Minimize: close these tabs and keep the group here'
          }
          disabled={isBusy || isPrivate}
          onClick={async () => {
            setIsBusy(true);
            await onMinimize();
            setIsBusy(false);
          }}
        >
          <Minus />
        </Button>
      </div>
      {!task.collapsed && (
        <div>
          <ExpandableList items={task.tabs} limit={5}>
            {(tab) => <TabRow key={tab.id} tab={tab} />}
          </ExpandableList>
        </div>
      )}
    </Card>
  );
};
