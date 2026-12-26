// Searchable list of the window's tabs, split by tab group
import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { TabSection } from './TabSection';
import { Input } from '@/components/ui/input';
import {
  dropAttr,
  dropHighlight,
  TabMoveProvider,
  useTabMove,
} from '@/hooks/useTabMove';
import { cn } from '@/lib/utils';
import { useLiveTabs } from '@/hooks/useLiveTabs';
import { focusTab, matchesSearch } from '@/lib/tabs';

export const TabBrowser: React.FC = () => {
  const { tabs, groups, isLoading } = useLiveTabs();
  const [query, setQuery] = useState('');

  const search = query.trim();
  const matches = search
    ? tabs.filter((tab) => matchesSearch(tab, search))
    : tabs;
  const sections = groups
    .map((group) => ({
      group,
      tabs: matches.filter((tab) => tab.groupId === group.id),
    }))
    .filter((section) => section.tabs.length > 0)
    // Same order as the tab strip.
    .sort((a, b) => a.tabs[0].index - b.tabs[0].index);
  const groupIds = new Set(groups.map((group) => group.id));
  const loose = matches.filter((tab) => !groupIds.has(tab.groupId));
  const firstMatch = sections[0]?.tabs[0] ?? loose[0];

  const windowId = tabs[0]?.windowId;

  return (
    <TabMoveProvider
      tabs={tabs}
      groupIds={groups.map((group) => group.id)}
      enabled={search === ''}
    >
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="relative px-4 pb-3">
          <Search className="text-muted-foreground pointer-events-none absolute top-2 left-6.5 size-4" />
          <Input
            type="search"
            aria-label="Search tabs"
            placeholder={
              isLoading
                ? 'Search tabs'
                : `Search ${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`
            }
            className="pl-8 text-sm [&::-webkit-search-cancel-button]:grayscale"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && search && firstMatch) {
                focusTab(firstMatch).catch((error) =>
                  console.error('Failed to switch to tab:', error)
                );
              }
            }}
          />
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-2 pb-2 [scrollbar-width:thin]">
          {sections.map(({ group, tabs: groupTabs }) => (
            <TabSection
              key={group.id}
              title={group.title || 'Unnamed group'}
              color={group.color}
              groupId={group.id}
              windowId={group.windowId}
              tabs={groupTabs}
              forceOpen={search !== ''}
            />
          ))}
          {loose.length > 0 && (
            <TabSection
              title="Not grouped"
              windowId={windowId}
              tabs={loose}
              forceOpen={search !== ''}
            />
          )}
          {loose.length === 0 && windowId !== undefined && (
            <UngroupDrop windowId={windowId} />
          )}
          {search && matches.length === 0 && (
            <p className="text-muted-foreground px-2 py-8 text-center text-sm">
              No tabs match “{search}”
            </p>
          )}
        </div>
      </div>
    </TabMoveProvider>
  );
};

function UngroupDrop({ windowId }: { windowId: number }) {
  const move = useTabMove();
  if (move.dragging?.kind !== 'tab') return null;
  const drop = { kind: 'out' as const, windowId };
  return (
    <p
      data-drop={dropAttr(drop)}
      className={cn(
        'text-muted-foreground rounded-lg border border-dashed px-2 py-3 text-center text-sm',
        dropHighlight(move.isDropTab(drop))
      )}
    >
      Drop here to take the tab out of its group
    </p>
  );
}
