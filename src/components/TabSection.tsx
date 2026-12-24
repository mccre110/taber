import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { TabRow } from './TabRow';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import { groupColor } from '@/lib/group-colors';
import { closeTab, focusTab } from '@/lib/tabs';
import { cn } from '@/lib/utils';

interface TabSectionProps {
  title: string;
  /** Chrome group color. Leave out for tabs that are in no group. */
  color?: chrome.tabGroups.ColorEnum;
  tabs: chrome.tabs.Tab[];
  /** Keep the section open, for example while its tabs match a search. */
  forceOpen?: boolean;
}

const logFailure = (action: string) => (error: unknown) =>
  console.error(`Failed to ${action} tab:`, error);

export const TabSection: React.FC<TabSectionProps> = ({
  title,
  color,
  tabs,
  forceOpen = false,
}) => {
  const [open, setOpen] = useState(true);

  return (
    <Collapsible open={open || forceOpen} onOpenChange={setOpen}>
      <CollapsibleTrigger className="group/section focus-visible:ring-ring/50 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm font-medium outline-none focus-visible:ring-3">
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
          <span className="sr-only">
            {tabs.length === 1 ? ' tab' : ' tabs'}
          </span>
        </span>
        <ChevronDown className="text-muted-foreground ml-auto size-4 shrink-0 -rotate-90 transition-transform group-data-panel-open/section:rotate-0" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="space-y-0.5">
          {tabs.map((tab) => (
            <TabRow
              key={tab.id}
              tab={tab}
              onFocus={(target) =>
                focusTab(target).catch(logFailure('switch to'))
              }
              onClose={(target) => closeTab(target).catch(logFailure('close'))}
            />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
};
