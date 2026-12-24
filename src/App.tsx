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
import { Settings } from 'lucide-react';
import { ControlPanel } from './components/ControlPanel';
import { TabList } from './components/TabList';
import { Settings as SettingsDialog } from './components/Settings';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';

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
        // chrome.windows.getCurrent() resolves to a Window, not an array
        const currentWindow = await chrome.windows.getCurrent();

        // Get all tabs in current window
        const allTabs = await chrome.tabs.query({ windowId: currentWindow.id });
        setTabs(allTabs);

        // Get all tab groups
        const groups = await chrome.tabGroups.query({
          windowId: currentWindow.id,
        });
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
    <div className="bg-muted/40 min-h-screen w-96 p-4">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="text-base leading-tight font-semibold tracking-tight">
            Taber - Task-Aware Tab Manager
          </h1>
          <p className="text-muted-foreground mt-1 text-xs">
            Group and manage tabs in this window
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setShowSettings(true)}
          title="Open settings"
        >
          <Settings />
          Settings
        </Button>
      </div>

      <ControlPanel />

      {isLoading ? (
        <Card className="mt-4">
          <CardContent className="text-muted-foreground py-2 text-center">
            Loading tabs...
          </CardContent>
        </Card>
      ) : (
        <>
          {tabGroups.length > 0 && (
            <div className="mt-4 space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Active Groups</h2>
                <Badge variant="secondary">{tabGroups.length}</Badge>
              </div>
              {tabGroups.map((group) => {
                const groupTabs = tabs.filter(
                  (tab) => tab.groupId === group.id
                );
                return (
                  <Card
                    key={group.id}
                    size="sm"
                    className="border-l-4"
                    style={{ borderLeftColor: group.color || '#3b82f6' }}
                  >
                    <CardHeader>
                      <CardTitle>{group.title || 'Unnamed Group'}</CardTitle>
                      <CardDescription>
                        {groupTabs.length} tab
                        {groupTabs.length !== 1 ? 's' : ''}
                      </CardDescription>
                    </CardHeader>
                  </Card>
                );
              })}
            </div>
          )}

          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between">
              <h2 className="text-sm font-semibold">All Tabs</h2>
              <Badge variant="outline">{tabs.length}</Badge>
            </div>
            <Separator className="mb-2" />
            <TabList tabs={tabs} />
          </div>
        </>
      )}

      <SettingsDialog
        open={showSettings}
        onClose={() => setShowSettings(false)}
      />
    </div>
  );
};
