// Control panel for managing automatic tab grouping
import React from 'react';
import { useGroupControl } from '../hooks/useGroupControl';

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
    <div className="space-y-3 p-4 bg-white rounded-lg shadow-sm border border-gray-200">
      <h2 className="text-lg font-semibold text-gray-900 mb-3">Controls</h2>

      <button
        onClick={handleRegroup}
        disabled={isLoading}
        className="w-full px-4 py-2 bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
        title="Re-run grouping algorithm immediately"
      >
        {isLoading ? 'Processing...' : '🔄 Re-run Grouping Now'}
      </button>

      <button
        onClick={handleTogglePause}
        disabled={isLoading}
        className={`w-full px-4 py-2 rounded-md transition-colors ${
          isPaused
            ? 'bg-green-600 text-white hover:bg-green-700'
            : 'bg-yellow-600 text-white hover:bg-yellow-700'
        } disabled:bg-gray-400 disabled:cursor-not-allowed`}
        title={
          isPaused ? 'Resume automatic grouping' : 'Pause automatic grouping'
        }
      >
        {isPaused ? '▶️ Resume Auto-Grouping' : '⏸️ Pause Auto-Grouping'}
      </button>

      <button
        onClick={handleUngroupAll}
        disabled={isLoading}
        className="w-full px-4 py-2 bg-red-600 text-white rounded-md hover:bg-red-700 disabled:bg-gray-400 disabled:cursor-not-allowed transition-colors"
        title="Remove all tab groups"
      >
        {isLoading ? 'Processing...' : '✖️ Ungroup All'}
      </button>

      {isPaused && (
        <div className="mt-3 p-2 bg-yellow-50 border border-yellow-200 rounded-md">
          <p className="text-sm text-yellow-800">⚠️ Auto-grouping is paused</p>
        </div>
      )}
    </div>
  );
};
