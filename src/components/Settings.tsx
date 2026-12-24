// Settings component for configuring clustering behavior
import React, { useState, useEffect } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';

interface SettingsProps {
  onClose: () => void;
  open?: boolean;
}

export interface ClusteringSettings {
  enabled: boolean;
  threshold: number;
  intervalSeconds: number;
  autogroupingPaused: boolean;
}

export const Settings: React.FC<SettingsProps> = ({ onClose, open = true }) => {
  const [threshold, setThreshold] = useState<number>(0.4);
  const [intervalSeconds, setIntervalSeconds] = useState<number>(60);
  const [enabled, setEnabled] = useState<boolean>(true);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveMessage, setSaveMessage] = useState<string>('');

  // Load settings on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const result = await chrome.storage.local.get(['clusteringSettings']);
        if (result.clusteringSettings) {
          const settings = result.clusteringSettings;
          setThreshold(settings.threshold ?? 0.4);
          setIntervalSeconds(settings.intervalSeconds ?? 60);
          setEnabled(settings.enabled ?? true);
        }
      } catch (error) {
        console.error('Failed to load settings:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadSettings();
  }, []);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveMessage('');

    try {
      // Validate settings
      const validThreshold = Math.max(0.3, Math.min(0.6, threshold));
      const validInterval = Math.max(30, Math.min(300, intervalSeconds));

      const existing = await chrome.storage.local.get(['clusteringSettings']);
      const settings: ClusteringSettings = {
        enabled,
        threshold: validThreshold,
        intervalSeconds: validInterval,
        autogroupingPaused:
          existing.clusteringSettings?.autogroupingPaused ?? false,
      };

      await chrome.storage.local.set({ clusteringSettings: settings });

      // Notify background script to reload settings
      await chrome.runtime.sendMessage({ action: 'reloadSettings' });

      setSaveMessage('Settings saved successfully!');
      setTimeout(() => {
        setSaveMessage('');
      }, 3000);
    } catch (error) {
      console.error('Failed to save settings:', error);
      setSaveMessage('Failed to save settings');
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setThreshold(0.4);
    setIntervalSeconds(60);
    setEnabled(true);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      onClose();
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-h-[80vh] overflow-y-auto sm:max-w-sm">
        {isLoading ? (
          <>
            <DialogHeader>
              <DialogTitle>Loading settings...</DialogTitle>
              <DialogDescription>
                Fetching clustering preferences.
              </DialogDescription>
            </DialogHeader>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle>Settings</DialogTitle>
              <DialogDescription>
                Configure automatic tab grouping for this browser.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="enabled">Auto-grouping Enabled</Label>
                <Switch
                  id="enabled"
                  checked={enabled}
                  onCheckedChange={setEnabled}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="threshold">
                  Clustering Threshold: {threshold.toFixed(2)}
                </Label>
                <Slider
                  id="threshold"
                  aria-label={`Clustering Threshold: ${threshold.toFixed(2)}`}
                  min={0.3}
                  max={0.6}
                  step={0.05}
                  value={threshold}
                  onValueChange={(value) => {
                    const next = Array.isArray(value) ? value[0] : value;
                    setThreshold(next);
                  }}
                />
                <p className="text-muted-foreground text-xs">
                  Higher values keep groups smaller and stricter (0.3 - 0.6)
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="interval">Clustering Interval (seconds)</Label>
                <Input
                  type="number"
                  id="interval"
                  min="30"
                  max="300"
                  step="5"
                  value={intervalSeconds}
                  onChange={(e) =>
                    setIntervalSeconds(parseInt(e.target.value, 10))
                  }
                />
                <p className="text-muted-foreground text-xs">
                  How often to check for new groups (30 - 300 seconds)
                </p>
              </div>

              {saveMessage && (
                <Alert
                  variant={
                    saveMessage.includes('success') ? 'default' : 'destructive'
                  }
                >
                  <AlertDescription>{saveMessage}</AlertDescription>
                </Alert>
              )}
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={handleReset}
                disabled={isSaving}
              >
                Reset
              </Button>
              <Button onClick={handleSave} disabled={isSaving}>
                {isSaving ? 'Saving...' : 'Save Settings'}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
