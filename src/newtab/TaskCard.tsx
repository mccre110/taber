import React from 'react';
import { Card } from '@/components/ui/card';
import { ExpandableList } from './ExpandableList';
import { TabRow } from './TabRow';
import { groupColor } from '@/lib/group-colors';
import type { TaskGroup } from './model';

interface TaskCardProps {
  task: TaskGroup;
  inOtherWindow: boolean;
}

export const TaskCard: React.FC<TaskCardProps> = ({ task, inOtherWindow }) => (
  <Card size="sm" className="gap-1.5 px-2">
    <div className="flex items-center gap-2.5 px-2">
      <span
        aria-hidden
        className="mx-0.5 size-3 shrink-0 rounded-full"
        style={{ backgroundColor: groupColor(task.color) }}
      />
      <h3 className="min-w-0 flex-1 truncate font-medium">{task.title}</h3>
      <span className="text-muted-foreground shrink-0 text-xs">
        {task.tabs.length} {task.tabs.length === 1 ? 'tab' : 'tabs'}
        {inOtherWindow && ', other window'}
      </span>
    </div>
    <div>
      <ExpandableList items={task.tabs} limit={5}>
        {(tab) => <TabRow key={tab.id} tab={tab} />}
      </ExpandableList>
    </div>
  </Card>
);
