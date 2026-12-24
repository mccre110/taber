import React, { useState } from 'react';
import { Pause, Play, RefreshCw, Settings } from 'lucide-react';
import { Settings as SettingsDialog } from '@/components/Settings';
import { Button } from '@/components/ui/button';
import { useGroupControl } from '@/hooks/useGroupControl';
import { ExpandableList } from './ExpandableList';
import { Favicon } from './Favicon';
import { SearchBox } from './SearchBox';
import { ROW_CLASS, TabRow } from './TabRow';
import { TaskCard } from './TaskCard';
import { reopen } from './actions';
import { hostOf } from './model';
import { useNewTabData } from './useNewTabData';

const SECTION_TITLE = 'mb-3 text-sm font-medium';

export const NewTab: React.FC = () => {
  const { isLoading, windowId, tasks, loose, closed, topSites } =
    useNewTabData();
  const control = useGroupControl();
  const [showSettings, setShowSettings] = useState(false);

  const togglePause = () =>
    (control.isPaused ? control.unpause() : control.pause()).catch(() => {});

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col px-6 pb-16">
      <header className="flex h-16 items-center gap-2">
        <img src="/icons/icon-48.png" alt="" className="size-7 rounded-md" />
        <span className="font-semibold">Taber</span>
        <div className="ml-auto flex items-center gap-1">
          <Button
            variant="ghost"
            disabled={control.isLoading}
            onClick={() => control.regroup().catch(() => {})}
          >
            <RefreshCw />
            Regroup
          </Button>
          <Button
            variant="ghost"
            disabled={control.isLoading}
            onClick={togglePause}
          >
            {control.isPaused ? <Play /> : <Pause />}
            {control.isPaused ? 'Resume grouping' : 'Pause grouping'}
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Settings"
            onClick={() => setShowSettings(true)}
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
                        {site.title || hostOf(site.url)}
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
                    />
                  ))}
                </div>
              ) : (
                <p className="text-muted-foreground rounded-xl border border-dashed px-4 py-8 text-center text-sm">
                  {control.isPaused
                    ? 'No groups. Grouping is paused.'
                    : 'No groups yet. Related tabs show up here once Taber groups them.'}
                </p>
              )}
            </section>

            <div className="grid items-start gap-10 md:grid-cols-2 md:gap-6">
              {loose.length > 0 && (
                <section aria-labelledby="loose-title" className="min-w-0">
                  <h2 id="loose-title" className={SECTION_TITLE}>
                    Other open tabs
                  </h2>
                  <div className="-mx-2">
                    <ExpandableList items={loose} limit={6}>
                      {(tab) => <TabRow key={tab.id} tab={tab} />}
                    </ExpandableList>
                  </div>
                </section>
              )}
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
                            {item.tabCount > 1 ? 'Window' : hostOf(item.url)}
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

      <SettingsDialog
        open={showSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>
  );
};
