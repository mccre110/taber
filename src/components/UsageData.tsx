// The usage data switch, and everything a report would contain.
import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import {
  sendUsageDataMessage,
  type UsageDataMessage,
  type UsageDataState,
  type UsageReport,
} from '@/lib/usage-data';

// Typed by the report, so a field cannot be added without being shown here.
const FIELD_LABELS: Record<keyof UsageReport, string> = {
  tabsMovedOut: 'Tabs you moved out of a group',
  tabsMovedIn: 'Tabs you added to a group',
  groupsRenamed: 'Groups you renamed',
  groupsUngrouped: 'Groups you ungrouped',
  ungroupAll: 'Times you ungrouped all',
  regroups: 'Times you grouped tabs now',
  tabsGrouped: 'Tabs Taber grouped',
  tabs: 'Usual number of open tabs',
  groups: 'Usual number of Taber groups',
  titleMs: 'Slowest title matching, in ms',
  groupingMs: 'Slowest grouping, in ms',
  titles: 'Title matching used',
  threshold: 'Match threshold',
  tuning: 'Grouping version',
  extension: 'Taber version',
  schema: 'Report format',
};

const FIELDS = Object.entries(FIELD_LABELS) as [keyof UsageReport, string][];

function statusText({ enabled, report }: UsageDataState): string {
  if (!enabled) return 'Off. Nothing is being counted.';
  if (!report) return 'On. Totals appear after Taber next groups your tabs.';
  return 'On. These are your totals so far, as ranges.';
}

export const UsageData: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<UsageDataState | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState('');

  useEffect(() => {
    if (!open) return;
    let stale = false;
    const load = async () => {
      try {
        const next = await sendUsageDataMessage({ action: 'getUsageData' });
        if (!stale) setState(next);
      } catch (error) {
        console.error('Failed to load usage data:', error);
        if (!stale) setFailure("Couldn't load usage data. Try again.");
      }
    };
    const handleChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes.usageData) load();
    };

    load();
    chrome.storage.onChanged.addListener(handleChange);
    return () => {
      stale = true;
      chrome.storage.onChanged.removeListener(handleChange);
    };
  }, [open]);

  const run = async (message: UsageDataMessage, failureText: string) => {
    setIsBusy(true);
    setFailure('');
    try {
      setState(await sendUsageDataMessage(message));
    } catch (error) {
      console.error(`${message.action} failed:`, error);
      setFailure(failureText);
    } finally {
      setIsBusy(false);
    }
  };

  const report = state?.report;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setFailure('');
        setOpen(nextOpen);
      }}
    >
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            className="-mx-2.5 w-[calc(100%+1.25rem)] justify-between"
          />
        }
      >
        Usage data
        <ChevronRight className="text-muted-foreground" />
      </DialogTrigger>
      <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Usage data</DialogTitle>
          <DialogDescription>
            Counts how often you correct Taber&apos;s groups. It never includes
            tab titles, addresses, sites, group names or title vectors.
          </DialogDescription>
        </DialogHeader>

        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="usage-data">Count my corrections</Label>
          <Switch
            id="usage-data"
            checked={state?.enabled ?? false}
            disabled={!state || isBusy}
            onCheckedChange={(enabled) =>
              run(
                { action: 'setUsageData', enabled },
                "Couldn't change usage data. Try again."
              )
            }
          />
        </div>

        <p className="text-muted-foreground text-xs">
          Totals stay on this device. This version of Taber can&apos;t send them
          or use them to change grouping. They start over every 7 days, and
          turning this off deletes them.
        </p>

        {failure && (
          <Alert variant="destructive">
            <AlertDescription>{failure}</AlertDescription>
          </Alert>
        )}

        <section aria-labelledby="usage-report" className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <h3 id="usage-report" className="font-medium">
              What a report contains
            </h3>
            <Button
              variant="outline"
              size="sm"
              disabled={!state?.enabled || isBusy}
              onClick={() =>
                run(
                  { action: 'clearUsageData' },
                  "Couldn't clear the totals. Try again."
                )
              }
            >
              Clear totals
            </Button>
          </div>
          <p role="status" className="text-muted-foreground text-xs">
            {state && statusText(state)}
          </p>
          <dl className="divide-y text-xs">
            {FIELDS.map(([field, label]) => (
              <div key={field} className="flex justify-between gap-3 py-1.5">
                <dt>{label}</dt>
                <dd className="text-muted-foreground tabular-nums">
                  {report ? report[field] : '–'}
                </dd>
              </div>
            ))}
          </dl>
          {report && (
            <Collapsible>
              <CollapsibleTrigger
                render={<Button variant="link" size="sm" className="px-0" />}
              >
                Show the exact report
              </CollapsibleTrigger>
              <CollapsibleContent>
                <pre className="bg-muted rounded-md p-2 text-xs">
                  {JSON.stringify(report, null, 2)}
                </pre>
              </CollapsibleContent>
            </Collapsible>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
};
