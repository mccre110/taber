// Custom hook for controlling automatic tab grouping
import { useState, useEffect, useCallback } from 'react';

interface GroupControlState {
  isPaused: boolean;
  isLoading: boolean;
}

interface GroupControlActions {
  regroup: () => Promise<void>;
  pause: () => Promise<void>;
  unpause: () => Promise<void>;
  ungroupAll: () => Promise<void>;
}

async function readPaused(): Promise<boolean> {
  const result = await chrome.storage.local.get(['clusteringSettings']);
  return Boolean(result.clusteringSettings?.autogroupingPaused);
}

export function useGroupControl(): GroupControlState & GroupControlActions {
  const [isPaused, setIsPaused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    const loadPauseState = async () => {
      try {
        setIsPaused(await readPaused());
      } catch (error) {
        console.error('Failed to load pause state:', error);
      }
    };
    loadPauseState();
  }, []);

  useEffect(() => {
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes.clusteringSettings) {
        setIsPaused(
          Boolean(changes.clusteringSettings.newValue?.autogroupingPaused)
        );
      }
    };

    chrome.storage.onChanged.addListener(handleStorageChange);
    return () => {
      chrome.storage.onChanged.removeListener(handleStorageChange);
    };
  }, []);

  const regroup = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await chrome.runtime.sendMessage({ action: 'regroup' });
      if (!response?.success) {
        throw new Error(response?.error || 'Regroup failed');
      }
    } catch (error) {
      console.error('Failed to regroup tabs:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const pause = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await chrome.runtime.sendMessage({ action: 'pause' });
      if (!response?.success) {
        throw new Error(response?.error || 'Pause failed');
      }
      setIsPaused(true);
    } catch (error) {
      console.error('Failed to pause auto-grouping:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const unpause = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await chrome.runtime.sendMessage({ action: 'unpause' });
      if (!response?.success) {
        throw new Error(response?.error || 'Unpause failed');
      }
      setIsPaused(false);
    } catch (error) {
      console.error('Failed to unpause auto-grouping:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  const ungroupAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await chrome.runtime.sendMessage({
        action: 'ungroupAll',
      });
      if (!response?.success) {
        throw new Error(response?.error || 'Ungroup all failed');
      }
    } catch (error) {
      console.error('Failed to ungroup all tabs:', error);
      throw error;
    } finally {
      setIsLoading(false);
    }
  }, []);

  return {
    isPaused,
    isLoading,
    regroup,
    pause,
    unpause,
    ungroupAll,
  };
}
