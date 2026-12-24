// Control panel for managing automatic tab grouping
import React from 'react';
import { Pause, Play, RefreshCw, Ungroup } from 'lucide-react';
import { useGroupControl } from '../hooks/useGroupControl';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export const ControlPanel: React.FC = () => {
  const { isPaused, isLoading, regroup, pause, unpause, ungroupAll } =
    useGroupControl();

  const handleRegroup = async () => {
    try {
      await regroup();
    } catch (error) {
      console.error('Failed to regroup tabs:', error);
    }
  };

  const handleTogglePause = async () => {
    try {
      if (isPaused) {
        await unpause();
      } else {
        await pause();
      }
    } catch (error) {
      console.error('Failed to toggle pause:', error);
    }
  };

  const handleUngroupAll = async () => {
    const confirmed = window.confirm(
      'Are you sure you want to ungroup all tabs? This will remove all tab groups in the current window.'
    );
    if (!confirmed) return;

    try {
      await ungroupAll();
    } catch (error) {
      console.error('Failed to ungroup all tabs:', error);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Controls</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <Button
          className="w-full"
          onClick={handleRegroup}
          disabled={isLoading}
          title="Re-run grouping algorithm immediately"
        >
          <RefreshCw />
          {isLoading ? 'Processing...' : 'Re-run Grouping Now'}
        </Button>

        <Button
          className="w-full"
          variant={isPaused ? 'default' : 'secondary'}
          onClick={handleTogglePause}
          disabled={isLoading}
          title={
            isPaused ? 'Resume automatic grouping' : 'Pause automatic grouping'
          }
        >
          {isPaused ? <Play /> : <Pause />}
          {isPaused ? 'Resume Auto-Grouping' : 'Pause Auto-Grouping'}
        </Button>

        <Button
          className="w-full"
          variant="destructive"
          onClick={handleUngroupAll}
          disabled={isLoading}
          title="Remove all tab groups"
        >
          <Ungroup />
          {isLoading ? 'Processing...' : 'Ungroup All'}
        </Button>

        {isPaused && (
          <Alert>
            <AlertDescription>Auto-grouping is paused</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
};
