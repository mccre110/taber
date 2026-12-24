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

export function useGroupControl(): GroupControlState & GroupControlActions {
  const [isPaused, setIsPaused] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  // Load pause state from storage on mount
  useEffect(() => {
    const loadPauseState = async () => {
      try {
        const result = await chrome.storage.local.get(['autogroupingPaused']);
        setIsPaused(result.autogroupingPaused ?? false);
      } catch (error) {
        console.error('Failed to load pause state:', error);
      }
    };
    loadPauseState();
  }, []);

  // Listen for storage changes
  useEffect(() => {
    const handleStorageChange = (
      changes: { [key: string]: chrome.storage.StorageChange },
      areaName: string
    ) => {
      if (areaName === 'local' && changes.autogroupingPaused) {
        setIsPaused(changes.autogroupingPaused.newValue ?? false);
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
        throw new Error('Regroup failed');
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
        throw new Error('Pause failed');
      }
      await chrome.storage.local.set({ autogroupingPaused: true });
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
        throw new Error('Unpause failed');
      }
      await chrome.storage.local.set({ autogroupingPaused: false });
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
        throw new Error('Ungroup all failed');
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
