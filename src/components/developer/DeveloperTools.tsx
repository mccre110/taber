import React, { useEffect, useState } from 'react';
import { Copy, Eye, Layers, RotateCcw, Scale } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { Button } from '@/components/ui/button';
import {
  NativeSelect,
  NativeSelectOptGroup,
  NativeSelectOption,
} from '@/components/ui/native-select';
import {
  formatMessage,
  formatTab,
  sendDeveloperMessage,
  type LogLine,
  type TabComparison,
} from '@/lib/developer-log';

interface ToolProps {
  id: string;
  title: string;
  hint: string;
  status: string;
  children: React.ReactNode;
}

const Tool: React.FC<ToolProps> = ({ id, title, hint, status, children }) => (
  <section aria-labelledby={id} className="min-w-0 space-y-2">
    <h2 id={id} className="font-medium">
      {title}
    </h2>
    <p className="text-muted-foreground text-xs">{hint}</p>
    {children}
    <p role="status" className="text-muted-foreground text-xs empty:hidden">
      {status}
    </p>
  </section>
);

/** Runs one action at a time and keeps its outcome as text. */
function useAction() {
  const [isBusy, setIsBusy] = useState(false);
  const [status, setStatus] = useState('');
  const run = async (action: () => Promise<string>, failure: string) => {
    setIsBusy(true);
    setStatus('');
    try {
      setStatus(await action());
    } catch (error) {
      console.error(`${failure}:`, error);
      setStatus(`${failure}. Try again.`);
    } finally {
      setIsBusy(false);
    }
  };
  return { isBusy, status, run };
}

export const Diagnostics: React.FC = () => {
  const { isBusy, status, run } = useAction();
  const [text, setText] = useState('');

  const copy = () =>
    run(async () => {
      const summary = await sendDeveloperMessage<string>({
        action: 'getDiagnostics',
      });
      setText(summary);
      await navigator.clipboard.writeText(summary);
      return 'Copied.';
    }, "Couldn't copy the summary");

  return (
    <Tool
      id="diagnostics"
      title="Diagnostics summary"
      hint="Version, browser, settings, and how many tabs each window has and in what state. No titles or addresses."
      status={status}
    >
      <Button size="sm" variant="outline" disabled={isBusy} onClick={copy}>
        <Copy />
        Copy summary
      </Button>
      {text && (
        <pre className="bg-muted max-h-60 overflow-auto rounded-md p-2 text-xs whitespace-pre-wrap">
          {text}
        </pre>
      )}
    </Tool>
  );
};

export const PreviewGrouping: React.FC = () => {
  const { isBusy, status, run } = useAction();
  const [changes, setChanges] = useState<LogLine[] | null>(null);

  const preview = () =>
    run(async () => {
      const planned = await sendDeveloperMessage<LogLine[]>({
        action: 'previewGrouping',
      });
      setChanges(planned);
      return planned.length === 0 ? 'A run would change nothing now.' : '';
    }, "Couldn't preview grouping");

  const apply = () =>
    run(async () => {
      await sendDeveloperMessage({ action: 'runGroupingNow' });
      setChanges(null);
      return 'Done. The log has the details.';
    }, "Couldn't run grouping");

  return (
    <Tool
      id="preview-grouping"
      title="Run grouping now"
      hint="Preview shows what a run would change without changing anything. It works while auto-grouping is paused."
      status={status}
    >
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={isBusy} onClick={preview}>
          <Eye />
          Preview
        </Button>
        <Button size="sm" variant="outline" disabled={isBusy} onClick={apply}>
          <Layers />
          Run now
        </Button>
      </div>
      {changes && changes.length > 0 && (
        <ol
          aria-label="Planned changes"
          className="max-h-60 divide-y overflow-y-auto rounded-lg border text-xs"
        >
          {changes.map((change, index) => (
            <li key={index} className="space-y-1 px-3 py-2 wrap-anywhere">
              <p>{formatMessage(change, true)}</p>
              <ul className="text-muted-foreground list-disc space-y-1 pl-4">
                {change.tabs?.map((tab) => (
                  <li key={tab.id}>{formatTab(tab, true)}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </Tool>
  );
};

const tabLabel = (tab: chrome.tabs.Tab) =>
  tab.incognito
    ? `Private tab ${tab.id}`
    : `${tab.id}: ${tab.title || tab.url || 'Untitled'}`;

const TabSelect: React.FC<{
  label: string;
  tabs: chrome.tabs.Tab[];
  value: string;
  onChange: (value: string) => void;
}> = ({ label, tabs, value, onChange }) => (
  <NativeSelect
    size="sm"
    className="w-full"
    aria-label={label}
    value={value}
    onChange={(event) => onChange(event.target.value)}
  >
    <NativeSelectOption value="">{label}</NativeSelectOption>
    {[...new Set(tabs.map((tab) => tab.windowId))].map((windowId) => (
      <NativeSelectOptGroup key={windowId} label={`Window ${windowId}`}>
        {tabs
          .filter((tab) => tab.windowId === windowId)
          .map((tab) => (
            <NativeSelectOption key={tab.id} value={String(tab.id)}>
              {tabLabel(tab)}
            </NativeSelectOption>
          ))}
      </NativeSelectOptGroup>
    ))}
  </NativeSelect>
);

export const CompareTabs: React.FC = () => {
  const { isBusy, status, run } = useAction();
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([]);
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const [result, setResult] = useState<TabComparison | null>(null);

  useEffect(() => {
    let stale = false;
    const load = async () => {
      try {
        const open = await chrome.tabs.query({});
        if (!stale) setTabs(open);
      } catch (error) {
        console.error('Failed to list tabs:', error);
      }
    };
    load();
    window.addEventListener('focus', load);
    return () => {
      stale = true;
      window.removeEventListener('focus', load);
    };
  }, []);

  const choose = (set: (value: string) => void) => (value: string) => {
    set(value);
    setResult(null);
  };

  const compare = () =>
    run(async () => {
      setResult(
        await sendDeveloperMessage<TabComparison>({
          action: 'compareTabs',
          tabIds: [Number(first), Number(second)],
        })
      );
      return '';
    }, "Couldn't compare the tabs");

  return (
    <Tool
      id="compare-tabs"
      title="Compare two tabs"
      hint="Why Taber puts two tabs together, or doesn't."
      status={status}
    >
      <TabSelect
        label="First tab"
        tabs={tabs}
        value={first}
        onChange={choose(setFirst)}
      />
      <TabSelect
        label="Second tab"
        tabs={tabs}
        value={second}
        onChange={choose(setSecond)}
      />
      <Button
        size="sm"
        variant="outline"
        disabled={isBusy || !first || !second}
        onClick={compare}
      >
        <Scale />
        Compare
      </Button>
      {result && (
        <div className="space-y-2 rounded-lg border p-3 text-xs">
          <p>{result.verdict}</p>
          {result.score !== undefined && (
            <dl className="divide-y">
              {result.signals.map(({ name, value, weight }) => (
                <div key={name} className="flex justify-between gap-3 py-1.5">
                  <dt>{name}</dt>
                  <dd className="text-muted-foreground tabular-nums">
                    {value.toFixed(3)} × {Math.round(weight * 100)}%
                  </dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 py-1.5 font-medium">
                <dt>Score</dt>
                <dd className="tabular-nums">
                  {result.score.toFixed(3)}, needs {result.threshold}
                </dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </Tool>
  );
};

export const ResetSession: React.FC = () => {
  const { isBusy, status, run } = useAction();
  const [isOpen, setIsOpen] = useState(false);

  const reset = () =>
    run(async () => {
      await sendDeveloperMessage({ action: 'resetSession' });
      return 'Session data was reset.';
    }, "Couldn't reset session data");

  return (
    <Tool
      id="reset-session"
      title="Reset session data"
      hint="Makes Taber forget which groups are its own, the tabs you moved, how you switch between tabs, and title vectors. Taber's groups come apart so those tabs can be grouped again."
      status={status}
    >
      <Button
        size="sm"
        variant="destructive"
        disabled={isBusy}
        onClick={() => setIsOpen(true)}
      >
        <RotateCcw />
        Reset
      </Button>
      <ConfirmDialog
        open={isOpen}
        onOpenChange={setIsOpen}
        title="Reset session data?"
        description="Taber's groups come apart so the next grouping run can group those tabs again. Groups you made stay as they are. Your settings, saved groups and the log stay."
        action="Reset"
        onConfirm={reset}
      />
    </Tool>
  );
};
