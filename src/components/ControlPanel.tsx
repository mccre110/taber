// Control panel for managing automatic tab grouping
import React, { Suspense, useState } from 'react';
import { Layers, Ungroup } from 'lucide-react';
import { useGroupControl } from '../hooks/useGroupControl';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';

const UngroupAllDialog = React.lazy(() =>
  import('./UngroupAllDialog').then((module) => ({
    default: module.UngroupAllDialog,
  }))
);

export const ControlPanel: React.FC = () => {
  const { isReady, isPaused, isLoading, regroup, pause, unpause, ungroupAll } =
    useGroupControl();
  const [message, setMessage] = useState('');
  const [ungroupDialogOpen, setUngroupDialogOpen] = useState(false);
  const [ungroupDialogMounted, setUngroupDialogMounted] = useState(false);

  const run = async (action: () => Promise<void>, failure: string) => {
    setMessage('');
    try {
      await action();
    } catch (error) {
      console.error(`${failure}:`, error);
      setMessage(`${failure}. Try again.`);
    }
  };

  const handleRegroup = () =>
    run(async () => {
      await regroup();
      const groups = await chrome.tabGroups.query({});
      if (groups.length === 0) {
        setMessage('No tabs are similar enough to group.');
      }
    }, "Couldn't group tabs");

  return (
    <div className="grid gap-3 px-4 pb-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="auto-grouping">Auto-grouping</Label>
          <p
            className={cn(
              'text-muted-foreground mt-1 text-xs',
              !isReady && 'invisible'
            )}
          >
            {isPaused
              ? 'Paused. Your groups stay as they are.'
              : 'Groups related tabs as you browse.'}
          </p>
        </div>
        <Switch
          id="auto-grouping"
          className={cn(!isReady && 'invisible')}
          checked={!isPaused}
          disabled={isLoading}
          onCheckedChange={(on) =>
            on
              ? run(unpause, "Couldn't resume auto-grouping")
              : run(pause, "Couldn't pause auto-grouping")
          }
        />
      </div>

      <div className="flex gap-2">
        <Button className="flex-1" onClick={handleRegroup} disabled={isLoading}>
          <Layers />
          Group tabs now
        </Button>
        <Button
          variant="outline"
          className="flex-1"
          disabled={isLoading}
          onClick={() => {
            setUngroupDialogMounted(true);
            setUngroupDialogOpen(true);
          }}
        >
          <Ungroup />
          Ungroup all
        </Button>
      </div>

      {ungroupDialogMounted ? (
        <Suspense fallback={null}>
          <UngroupAllDialog
            open={ungroupDialogOpen}
            onOpenChange={setUngroupDialogOpen}
            willRegroup={!isPaused}
            onConfirm={() => run(ungroupAll, "Couldn't ungroup tabs")}
          />
        </Suspense>
      ) : null}

      <p role="status" className="text-muted-foreground text-xs empty:hidden">
        {message}
      </p>
    </div>
  );
};
