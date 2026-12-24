// Settings component for configuring clustering behavior
import React, { useState, useEffect } from 'react';

interface SettingsProps {
  onClose: () => void;
}

export interface ClusteringSettings {
  enabled: boolean;
  threshold: number;
  intervalSeconds: number;
  autogroupingPaused: boolean;
}

export const Settings: React.FC<SettingsProps> = ({ onClose }) => {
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

      const settings: ClusteringSettings = {
        enabled,
        threshold: validThreshold,
        intervalSeconds: validInterval,
        autogroupingPaused: false, // Keep existing pause state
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

  if (isLoading) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
        <div className="bg-white rounded-lg p-6 w-96">
          <p className="text-center text-gray-600">Loading settings...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg p-6 w-96 max-h-[80vh] overflow-y-auto">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-xl font-bold text-gray-900">Settings</h2>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-700 text-2xl leading-none"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="space-y-6">
          {/* Auto-grouping enabled toggle */}
          <div className="flex items-center justify-between">
            <label
              htmlFor="enabled"
              className="text-sm font-medium text-gray-700"
            >
              Auto-grouping Enabled
            </label>
            <input
              type="checkbox"
              id="enabled"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="h-5 w-5 text-blue-600 rounded focus:ring-blue-500"
            />
          </div>

          {/* Clustering threshold slider */}
          <div>
            <label
              htmlFor="threshold"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Clustering Threshold: {threshold.toFixed(2)}
            </label>
            <input
              type="range"
              id="threshold"
              min="0.3"
              max="0.6"
              step="0.05"
              value={threshold}
              onChange={(e) => setThreshold(parseFloat(e.target.value))}
              className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
            />
            <p className="text-xs text-gray-500 mt-1">
              Lower values create more groups (0.3 - 0.6)
            </p>
          </div>

          {/* Clustering interval input */}
          <div>
            <label
              htmlFor="interval"
              className="block text-sm font-medium text-gray-700 mb-2"
            >
              Clustering Interval (seconds)
            </label>
            <input
              type="number"
              id="interval"
              min="30"
              max="300"
              step="5"
              value={intervalSeconds}
              onChange={(e) => setIntervalSeconds(parseInt(e.target.value, 10))}
              className="w-full px-3 py-2 border border-gray-300 rounded-md focus:ring-blue-500 focus:border-blue-500"
            />
            <p className="text-xs text-gray-500 mt-1">
              How often to check for new groups (30 - 300 seconds)
            </p>
          </div>

          {/* Save message */}
          {saveMessage && (
            <div
              className={`p-3 rounded-md ${
                saveMessage.includes('success')
                  ? 'bg-green-50 text-green-800 border border-green-200'
                  : 'bg-red-50 text-red-800 border border-red-200'
              }`}
            >
              <p className="text-sm">{saveMessage}</p>
            </div>
          )}

          {/* Action buttons */}
          <div className="flex gap-3">
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="flex-1 px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
            >
              {isSaving ? 'Saving...' : 'Save Settings'}
            </button>
            <button
              onClick={handleReset}
              disabled={isSaving}
              className="px-4 py-2 bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 disabled:bg-gray-100 disabled:cursor-not-allowed transition-colors"
            >
              Reset
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
