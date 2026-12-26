// The Developer mode switch in Settings, and the menu it reveals.
import React, { Suspense, useState } from 'react';
import { ChevronRight, ExternalLink } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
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
import { useStoredValue } from '@/hooks/useStoredValue';
import { DEVELOPER_MODE_KEY, sendDeveloperMessage } from '@/lib/developer-log';

const DeveloperMenu = React.lazy(() =>
  import('./DeveloperMenu').then((module) => ({
    default: module.DeveloperMenu,
  }))
);

const openInTab = () =>
  chrome.tabs.create({ url: chrome.runtime.getURL('pages/developer.html') });

export const DeveloperMode: React.FC = () => {
  const { isLoaded, value } = useStoredValue<boolean>(
    'local',
    DEVELOPER_MODE_KEY
  );
  const [isBusy, setIsBusy] = useState(false);
  const [hasFailed, setHasFailed] = useState(false);
  const isOn = value === true;

  const toggle = async (enabled: boolean) => {
    setIsBusy(true);
    setHasFailed(false);
    try {
      await sendDeveloperMessage({ action: 'setDeveloperMode', enabled });
    } catch (error) {
      console.error('Failed to change Developer mode:', error);
      setHasFailed(true);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="developer-mode">Developer mode</Label>
          <p className="text-muted-foreground mt-1 text-xs">
            Logs what Taber does, so you can see why tabs were grouped or not.
            Turning it off deletes the log.
          </p>
        </div>
        <Switch
          id="developer-mode"
          checked={isOn}
          disabled={!isLoaded || isBusy}
          onCheckedChange={toggle}
        />
      </div>

      {hasFailed && (
        <Alert variant="destructive">
          <AlertDescription>
            Couldn&apos;t change Developer mode. Try again.
          </AlertDescription>
        </Alert>
      )}

      {isOn && (
        <Dialog>
          <DialogTrigger
            render={
              <Button
                variant="ghost"
                className="-mx-2.5 w-[calc(100%+1.25rem)] justify-between"
              />
            }
          >
            Developer menu
            <ChevronRight className="text-muted-foreground" />
          </DialogTrigger>
          <DialogContent className="max-h-[calc(100%-2rem)] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Developer menu</DialogTitle>
              <DialogDescription>
                What Taber did, and tools to find out why.
              </DialogDescription>
            </DialogHeader>
            <Button variant="outline" onClick={openInTab}>
              <ExternalLink />
              Open in a tab
            </Button>
            <Suspense fallback={null}>
              <DeveloperMenu />
            </Suspense>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
};
