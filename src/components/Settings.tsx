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
import { Slider } from '@/components/ui/slider';
import { DeveloperMode } from './developer/DeveloperMode';
import { UsageData } from './UsageData';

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

const DEFAULT_THRESHOLD = 0.325;
const DEFAULT_INTERVAL = 60;

function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds} seconds`;
  const minutes = Number((seconds / 60).toFixed(1));
  return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
}

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

interface SettingSliderProps {
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  format: (value: number) => string;
  onChange: (value: number) => void;
}

const SettingSlider: React.FC<SettingSliderProps> = ({
  id,
  label,
  hint,
  value,
  min,
  max,
  step,
  format,
  onChange,
}) => (
  <div className="space-y-2.5">
    <div className="flex items-baseline justify-between gap-3">
      <span id={id} className="font-medium">
        {label}
      </span>
      <span className="text-muted-foreground tabular-nums">
        {format(value)}
      </span>
    </div>
    <Slider
      aria-labelledby={id}
      getAriaValueText={(_, current) => format(current)}
      min={min}
      max={max}
      step={step}
      value={[value]}
      onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)}
    />
    <p className="text-muted-foreground text-xs">{hint}</p>
  </div>
);

export const Settings: React.FC<SettingsProps> = ({ onClose, open = true }) => {
  const [threshold, setThreshold] = useState(DEFAULT_THRESHOLD);
  const [intervalSeconds, setIntervalSeconds] = useState(DEFAULT_INTERVAL);
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);

  // Load on every open, so edits that were not saved do not come back
  useEffect(() => {
    if (!open) return;
    let stale = false;

    const loadSettings = async () => {
      try {
        const { clusteringSettings } = await chrome.storage.local.get([
          'clusteringSettings',
        ]);
        if (stale) return;
        setThreshold(clusteringSettings?.threshold ?? DEFAULT_THRESHOLD);
        setIntervalSeconds(
          clusteringSettings?.intervalSeconds ?? DEFAULT_INTERVAL
        );
        setSaveFailed(false);
      } catch (error) {
        console.error('Failed to load settings:', error);
      }
    };

    loadSettings();
    return () => {
      stale = true;
    };
  }, [open]);

  const handleSave = async () => {
    setIsSaving(true);
    setSaveFailed(false);

    try {
      const { clusteringSettings: existing } = await chrome.storage.local.get([
        'clusteringSettings',
      ]);
      const settings: ClusteringSettings = {
        enabled: existing?.enabled ?? true,
        threshold: clamp(threshold, 0.3, 0.6),
        intervalSeconds: clamp(intervalSeconds, 30, 300),
        autogroupingPaused: existing?.autogroupingPaused ?? false,
      };

      await chrome.storage.local.set({ clusteringSettings: settings });

      // Notify background script to reload settings
      const response = await chrome.runtime.sendMessage({
        action: 'reloadSettings',
      });
      if (!response?.success) {
        throw new Error(response?.error || 'Reload failed');
      }
      onClose();
    } catch (error) {
      console.error('Failed to save settings:', error);
      setSaveFailed(true);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = () => {
    setThreshold(DEFAULT_THRESHOLD);
    setIntervalSeconds(DEFAULT_INTERVAL);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>How Taber groups your tabs.</DialogDescription>
        </DialogHeader>

        <div className="space-y-6 py-1">
          <SettingSlider
            id="threshold"
            label="Match threshold"
            hint="Higher values make smaller groups of closer matches."
            min={0.3}
            max={0.6}
            step={0.025}
            value={threshold}
            format={(value) => value.toFixed(3)}
            onChange={setThreshold}
          />
          <SettingSlider
            id="interval"
            label="Check for new groups every"
            hint="Taber also checks shortly after tabs change."
            min={30}
            max={300}
            step={30}
            value={intervalSeconds}
            format={formatInterval}
            onChange={setIntervalSeconds}
          />
          <UsageData />
          <DeveloperMode />
          {saveFailed && (
            <Alert variant="destructive">
              <AlertDescription>
                Couldn&apos;t save settings. Try again.
              </AlertDescription>
            </Alert>
          )}
        </div>

        <DialogFooter className="flex-row justify-between sm:justify-between">
          <Button variant="ghost" onClick={handleReset} disabled={isSaving}>
            Reset to defaults
          </Button>
          <Button onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Saving...' : 'Save'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
