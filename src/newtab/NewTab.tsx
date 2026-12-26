import React, { Suspense, useState } from 'react';
import { Layers, Settings } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useGroupControl } from '@/hooks/useGroupControl';
import {
  dropAttr,
  dropHighlight,
  TabMoveProvider,
  useTabMove,
} from '@/hooks/useTabMove';
import { tabHost } from '@/lib/tabs';
import { sendGroupMessage } from '@/lib/saved-groups';
import { cn } from '@/lib/utils';
import { ExpandableList } from './ExpandableList';
import { Favicon } from './Favicon';
import { SearchBox } from './SearchBox';
import { ROW_CLASS, TabRow } from './TabRow';
import { SavedGroupCard } from './SavedGroupCard';
import { TaskCard } from './TaskCard';
import { reopen } from './actions';
import { useNewTabData } from './useNewTabData';

const SettingsDialog = React.lazy(() =>
  import('@/components/Settings').then((module) => ({
    default: module.Settings,
  }))
);

const SECTION_TITLE = 'mb-3 text-sm font-medium';

export const NewTab: React.FC = () => {
  const {
    isLoading,
    windowId,
    tasks,
    savedGroups,
    loose,
    closed,
    topSites,
    tabs,
    groups,
  } = useNewTabData();
  const control = useGroupControl();
  const [showSettings, setShowSettings] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);
  const [message, setMessage] = useState('');

  const run = async (action: () => Promise<unknown>, failure: string) => {
    setMessage('');
    try {
      await action();
    } catch (error) {
      console.error(`${failure}:`, error);
      setMessage(`${failure}. Try again.`);
    }
  };

  return (
    <TabMoveProvider tabs={tabs} groupIds={groups.map((group) => group.id)}>
      <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-6 pb-16">
        <header className="flex h-16 items-center gap-2">
          <img
            src="/images/icon-48.png"
            alt=""
            className="size-7 dark:invert"
          />
          <span className="font-semibold">Taber</span>
          <div className="ml-auto flex items-center gap-1">
            <p
              role="status"
              className="text-muted-foreground mr-2 text-sm empty:hidden"
            >
              {message}
            </p>
            <div
              className={cn(
                'mr-2 flex items-center gap-2',
                !control.isReady && 'invisible'
              )}
            >
              <Label htmlFor="auto-grouping">Auto-grouping</Label>
              <Switch
                id="auto-grouping"
                checked={!control.isPaused}
                disabled={control.isLoading}
                onCheckedChange={(on) =>
                  on
                    ? run(control.unpause, "Couldn't resume auto-grouping")
                    : run(control.pause, "Couldn't pause auto-grouping")
                }
              />
            </div>
            <Button
              variant="ghost"
              disabled={control.isLoading}
              onClick={() => run(control.regroup, "Couldn't group tabs")}
            >
              <Layers />
              Group tabs now
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="Settings"
              onClick={() => {
                setSettingsMounted(true);
                setShowSettings(true);
              }}
            >
              <Settings />
            </Button>
          </div>
        </header>

        <main className="flex flex-col gap-10 pt-10">
          <h1 className="sr-only">New tab</h1>
          <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
            <SearchBox tasks={tasks} loose={loose} />
            {topSites.length > 0 && (
              <nav aria-label="Most visited sites">
                <ul className="flex flex-wrap justify-center gap-1">
                  {topSites.map((site) => (
                    <li key={site.url}>
                      <a
                        href={site.url}
                        title={site.title}
                        className="hover:bg-muted focus-visible:ring-ring/50 flex w-19 flex-col items-center gap-2 rounded-xl px-1.5 py-2.5 outline-none focus-visible:ring-3"
                      >
                        <span className="bg-muted flex size-10 items-center justify-center rounded-full">
                          <Favicon url={site.url} className="size-5" />
                        </span>
                        <span className="w-full truncate text-center text-xs">
                          {site.title || tabHost(site.url)}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>

          {!isLoading && (
            <>
              <section aria-labelledby="groups-title">
                <h2 id="groups-title" className={SECTION_TITLE}>
                  Tab groups
                </h2>
                {tasks.length > 0 ? (
                  <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {tasks.map((task) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        inOtherWindow={task.windowId !== windowId}
                        onToggle={() =>
                          run(
                            () =>
                              chrome.tabGroups.update(task.id, {
                                collapsed: !task.collapsed,
                              }),
                            `Couldn't ${task.collapsed ? 'expand' : 'collapse'} the group`
                          )
                        }
                        onMinimize={() =>
                          run(
                            () =>
                              sendGroupMessage({
                                action: 'minimizeGroup',
                                groupId: task.id,
                              }),
                            "Couldn't minimize the group"
                          )
                        }
                      />
                    ))}
                  </div>
                ) : (
                  <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
                    {control.isPaused
                      ? 'No groups. Auto-grouping is paused.'
                      : 'No groups yet. Related tabs show up here once Taber groups them.'}
                  </p>
                )}
              </section>

              {savedGroups.length > 0 && (
                <section aria-labelledby="saved-title">
                  <h2 id="saved-title" className={SECTION_TITLE}>
                    Minimized groups
                  </h2>
                  <div className="grid items-start gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {savedGroups.map((group) => (
                      <SavedGroupCard
                        key={group.id}
                        group={group}
                        onRestore={() =>
                          run(
                            () =>
                              sendGroupMessage({
                                action: 'restoreGroup',
                                id: group.id,
                                windowId,
                              }),
                            "Couldn't reopen the group"
                          )
                        }
                        onDelete={() =>
                          run(
                            () =>
                              sendGroupMessage({
                                action: 'forgetSavedGroup',
                                id: group.id,
                              }),
                            "Couldn't delete the group"
                          )
                        }
                      />
                    ))}
                  </div>
                </section>
              )}

              <div className="grid items-start gap-10 md:grid-cols-2 md:gap-6">
                <LooseTabs loose={loose} />
                {closed.length > 0 && (
                  <section aria-labelledby="closed-title" className="min-w-0">
                    <h2 id="closed-title" className={SECTION_TITLE}>
                      Recently closed
                    </h2>
                    <ul className="-mx-2">
                      {closed.map((item) => (
                        <li key={item.sessionId}>
                          <button
                            type="button"
                            className={ROW_CLASS}
                            title={item.title}
                            onClick={() =>
                              reopen(item.sessionId).catch(console.error)
                            }
                          >
                            <Favicon url={item.url} />
                            <span className="min-w-0 flex-1 truncate">
                              {item.title}
                            </span>
                            <span className="text-muted-foreground max-w-32 shrink-0 truncate text-xs">
                              {item.tabCount > 1 ? 'Window' : tabHost(item.url)}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            </>
          )}
        </main>

        {settingsMounted ? (
          <Suspense fallback={null}>
            <SettingsDialog
              open={showSettings}
              onClose={() => setShowSettings(false)}
            />
          </Suspense>
        ) : null}
      </div>
    </TabMoveProvider>
  );
};

function LooseTabs({ loose }: { loose: chrome.tabs.Tab[] }) {
  const move = useTabMove();
  const drop = { kind: 'out' } as const;
  if (loose.length === 0 && move.dragging?.kind !== 'tab') return null;
  return (
    <section
      aria-labelledby="loose-title"
      className={cn('min-w-0', drop && dropHighlight(move.isDropTab(drop)))}
      data-drop={drop ? dropAttr(drop) : undefined}
    >
      <h2 id="loose-title" className={SECTION_TITLE}>
        Other open tabs
      </h2>
      {loose.length > 0 ? (
        <div className="-mx-2">
          <ExpandableList items={loose} limit={6}>
            {(tab) => <TabRow key={tab.id} tab={tab} />}
          </ExpandableList>
        </div>
      ) : (
        <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
          Drop a tab here to take it out of its group
        </p>
      )}
    </section>
  );
}
