// Copyright 2022 Google LLC
//
// Licensed under the Apache License, Version 2.0 (the "License");
// you may not use this file except in compliance with the License.
// You may obtain a copy of the License at
//
//     https://www.apache.org/licenses/LICENSE-2.0
//
// Unless required by applicable law or agreed to in writing, software
// distributed under the License is distributed on an "AS IS" BASIS,
// WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
// See the License for the specific language governing permissions and
// limitations under the License.

import React, { useState, useEffect } from 'react';
import { ControlPanel } from './components/ControlPanel';
import { TabList } from './components/TabList';
import { Settings } from './components/Settings';

export const App: React.FC = () => {
  const [tabs, setTabs] = useState<chrome.tabs.Tab[]>([]);
  const [tabGroups, setTabGroups] = useState<chrome.tabGroups.TabGroup[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);

  // Load all tabs and groups in current window
  useEffect(() => {
    const loadTabsAndGroups = async () => {
      setIsLoading(true);
      try {
        // Get current window
        const [window] = await chrome.windows.getCurrent();

        // Get all tabs in current window
        const allTabs = await chrome.tabs.query({ windowId: window.id });
        setTabs(allTabs);

        // Get all tab groups
        const groups = await chrome.tabGroups.query({ windowId: window.id });
        setTabGroups(groups);
      } catch (error) {
        console.error('Failed to load tabs and groups:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadTabsAndGroups();

    // Refresh when tabs or groups change
    const handleTabUpdate = () => {
      loadTabsAndGroups();
    };

    chrome.tabs.onCreated.addListener(handleTabUpdate);
    chrome.tabs.onRemoved.addListener(handleTabUpdate);
    chrome.tabs.onUpdated.addListener(handleTabUpdate);
    chrome.tabGroups.onCreated?.addListener(handleTabUpdate);
    chrome.tabGroups.onRemoved?.addListener(handleTabUpdate);
    chrome.tabGroups.onUpdated?.addListener(handleTabUpdate);

    return () => {
      chrome.tabs.onCreated.removeListener(handleTabUpdate);
      chrome.tabs.onRemoved.removeListener(handleTabUpdate);
      chrome.tabs.onUpdated.removeListener(handleTabUpdate);
      chrome.tabGroups.onCreated?.removeListener(handleTabUpdate);
      chrome.tabGroups.onRemoved?.removeListener(handleTabUpdate);
      chrome.tabGroups.onUpdated?.removeListener(handleTabUpdate);
    };
  }, []);

  return (
    <div className="w-96 p-4 bg-gray-50 min-h-screen">
      <div className="flex justify-between items-center mb-4">
        <h1 className="text-2xl font-bold text-gray-900">
          Taber - Task-Aware Tab Manager
        </h1>
        <button
          onClick={() => setShowSettings(true)}
          className="px-3 py-1 text-sm bg-gray-200 text-gray-700 rounded-md hover:bg-gray-300 transition-colors"
          title="Open settings"
        >
          ⚙️ Settings
        </button>
      </div>

      <ControlPanel />

      {isLoading ? (
        <div className="mt-4 p-4 text-center text-gray-600">
          Loading tabs...
        </div>
      ) : (
        <>
          {tabGroups.length > 0 && (
            <div className="mt-4 space-y-2">
              <h2 className="text-lg font-semibold text-gray-800">
                Active Groups ({tabGroups.length})
              </h2>
              {tabGroups.map((group) => {
                const groupTabs = tabs.filter(
                  (tab) => tab.groupId === group.id
                );
                return (
                  <div
                    key={group.id}
                    className="p-3 bg-white rounded-lg shadow-sm border-l-4"
                    style={{ borderLeftColor: group.color || '#3b82f6' }}
                  >
                    <h3 className="font-medium text-gray-900 mb-1">
                      {group.title || 'Unnamed Group'}
                    </h3>
                    <p className="text-sm text-gray-600">
                      {groupTabs.length} tab{groupTabs.length !== 1 ? 's' : ''}
                    </p>
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-4">
            <h2 className="text-lg font-semibold text-gray-800 mb-2">
              All Tabs ({tabs.length})
            </h2>
            <TabList tabs={tabs} />
          </div>
        </>
      )}

      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </div>
  );
};
