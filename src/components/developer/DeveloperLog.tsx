import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Copy, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  NativeSelect,
  NativeSelectOption,
} from '@/components/ui/native-select';
import { Switch } from '@/components/ui/switch';
import { useStoredValue } from '@/hooks/useStoredValue';
import {
  DEVELOPER_LOG_KEY,
  formatLog,
  formatMessage,
  formatTab,
  formatTime,
  LOG_AREAS,
  LOG_LEVELS,
  sendDeveloperMessage,
  type LogEntry,
} from '@/lib/developer-log';
import { cn } from '@/lib/utils';

const NO_ENTRIES: LogEntry[] = [];
/** Longer lists of tabs start closed, so they do not bury the next entry. */
const OPEN_TAB_LIMIT = 4;

const Entry = React.memo(function Entry({ entry }: { entry: LogEntry }) {
  const tabs = entry.tabs ?? [];
  const count = tabs.length + (entry.moreTabs ?? 0);
  return (
    <li className="space-y-1 px-3 py-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <time className="text-muted-foreground font-mono tabular-nums">
          {formatTime(entry.at)}
        </time>
        {entry.level !== 'info' && (
          <Badge variant={entry.level === 'error' ? 'destructive' : 'outline'}>
            {LOG_LEVELS[entry.level]}
          </Badge>
        )}
        <span className="text-muted-foreground">{LOG_AREAS[entry.area]}</span>
      </div>
      <p className="wrap-anywhere">{formatMessage(entry, true)}</p>
      {count > 0 && (
        <details open={count <= OPEN_TAB_LIMIT}>
          <summary className="text-muted-foreground cursor-pointer">
            {count === 1 ? '1 tab' : `${count} tabs`}
          </summary>
          <ul className="text-muted-foreground mt-1 list-disc space-y-1 pl-4 wrap-anywhere">
            {tabs.map((tab) => (
              <li key={tab.id}>{formatTab(tab, true)}</li>
            ))}
            {entry.moreTabs ? <li>and {entry.moreTabs} more tabs</li> : null}
          </ul>
        </details>
      )}
    </li>
  );
});

export const DeveloperLog: React.FC<{ className?: string }> = ({
  className,
}) => {
  const { isLoaded, value } = useStoredValue<LogEntry[]>(
    'session',
    DEVELOPER_LOG_KEY
  );
  const entries = value ?? NO_ENTRIES;
  const [level, setLevel] = useState('all');
  const [area, setArea] = useState('all');
  const [withNames, setWithNames] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [status, setStatus] = useState('');
  const list = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);

  const shown = useMemo(
    () =>
      entries.filter(
        (entry) =>
          (level === 'all' ||
            entry.level === level ||
            (level === 'problems' && entry.level !== 'info')) &&
          (area === 'all' || entry.area === area)
      ),
    [entries, level, area]
  );
  const isFiltered = level !== 'all' || area !== 'all';

  // Follow new entries, unless the reader has scrolled up.
  useLayoutEffect(() => {
    if (list.current && isAtEnd.current) {
      list.current.scrollTop = list.current.scrollHeight;
    }
  }, [shown]);

  const copy = async (lines: LogEntry[]) => {
    try {
      await navigator.clipboard.writeText(
        formatLog(lines, {
          withNames,
          version: chrome.runtime.getManifest().version,
          now: Date.now(),
        })
      );
      const count = lines.length === 1 ? '1 entry' : `${lines.length} entries`;
      setStatus(
        withNames
          ? `Copied ${count}, including tab titles, addresses and group names.`
          : `Copied ${count}. Tab titles, addresses and group names are left out.`
      );
    } catch (error) {
      console.error('Failed to copy the log:', error);
      setStatus("Couldn't copy the log. Try again.");
    }
  };

  const clear = async () => {
    try {
      await sendDeveloperMessage({ action: 'clearDeveloperLog' });
      setStatus('Log cleared.');
    } catch (error) {
      console.error('Failed to clear the log:', error);
      setStatus("Couldn't clear the log. Try again.");
    }
  };

  return (
    <section aria-labelledby="developer-log" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="developer-log" className="font-medium">
          Log
        </h2>
        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:w-auto">
          <NativeSelect
            size="sm"
            className="w-full"
            aria-label="Level"
            value={level}
            onChange={(event) => setLevel(event.target.value)}
          >
            <NativeSelectOption value="all">All levels</NativeSelectOption>
            <NativeSelectOption value="problems">
              Warnings and errors
            </NativeSelectOption>
            <NativeSelectOption value="error">Errors</NativeSelectOption>
          </NativeSelect>
          <NativeSelect
            size="sm"
            className="w-full"
            aria-label="Area"
            value={area}
            onChange={(event) => setArea(event.target.value)}
          >
            <NativeSelectOption value="all">All areas</NativeSelectOption>
            {Object.entries(LOG_AREAS).map(([key, label]) => (
              <NativeSelectOption key={key} value={key}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
      </div>

      <div
        ref={list}
        role="region"
        aria-label="Log entries"
        tabIndex={0}
        className={cn(
          'focus-visible:border-ring focus-visible:ring-ring/50 overflow-y-auto rounded-lg border text-xs outline-none focus-visible:ring-3',
          className
        )}
        onScroll={({
          currentTarget: { scrollTop, scrollHeight, clientHeight },
        }) => {
          isAtEnd.current = scrollHeight - scrollTop - clientHeight < 24;
        }}
      >
        {shown.length > 0 ? (
          <ol className="divide-y">
            {shown.map((entry) => (
              <Entry key={entry.id} entry={entry} />
            ))}
          </ol>
        ) : (
          <p className="text-muted-foreground p-3">
            {!isLoaded
              ? ''
              : entries.length > 0
                ? 'No entries match these filters.'
                : 'Nothing logged yet. Taber adds entries when tabs change and at each check.'}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="copy-names">Copy titles and addresses too</Label>
          <p className="text-muted-foreground mt-1 text-xs">
            {withNames
              ? 'Copies will include tab titles, addresses and group names. Check them before you share.'
              : 'Copies leave out tab titles, addresses and group names.'}
          </p>
        </div>
        <Switch
          id="copy-names"
          checked={withNames}
          onCheckedChange={setWithNames}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {isFiltered && (
          <Button
            size="sm"
            disabled={shown.length === 0}
            onClick={() => copy(shown)}
          >
            <Copy />
            Copy filtered ({shown.length})
          </Button>
        )}
        <Button
          size="sm"
          variant={isFiltered ? 'outline' : 'default'}
          disabled={entries.length === 0}
          onClick={() => copy(entries)}
        >
          <Copy />
          Copy all ({entries.length})
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={entries.length === 0}
          onClick={() => setIsClearing(true)}
        >
          <Trash2 />
          Clear
        </Button>
      </div>
      <p role="status" className="text-muted-foreground text-xs empty:hidden">
        {status}
      </p>

      <ConfirmDialog
        open={isClearing}
        onOpenChange={setIsClearing}
        title="Clear the log?"
        description="This deletes every entry. Developer mode stays on, so Taber keeps logging."
        action="Clear"
        onConfirm={clear}
      />
    </section>
  );
};
