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

import { useState, useEffect } from 'react';
import { ProcessedTab } from '../types';
import { api, isTabGrouped } from '../utils/api';

interface UseTabsReturn {
  tabs: ProcessedTab[];
  isGrouped: boolean;
  isLoading: boolean;
  groupTabs: () => Promise<void>;
  ungroupTabs: () => Promise<void>;
}

export const useTabs = (): UseTabsReturn => {
  const [tabs, setTabs] = useState<ProcessedTab[]>([]);
  const [isGrouped, setIsGrouped] = useState<boolean>(false);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  useEffect(() => {
    const loadTabs = async () => {
      try {
        const queryResult = await api.tabs.query({
          url: [
            'https://developer.chrome.com/docs/webstore/*',
            'https://developer.chrome.com/docs/extensions/*',
          ],
        });

        // https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/Collator
        const collator = new Intl.Collator();
        queryResult.sort((a, b) =>
          collator.compare(a.title || '', b.title || '')
        );

        const processedTabs: ProcessedTab[] = queryResult.map((tab) => {
          const title = (tab.title || '').split('|')[0].trim();
          const pathname = tab.url
            ? new URL(tab.url).pathname.slice('/docs'.length)
            : '';

          return {
            id: tab.id!,
            title,
            pathname,
            url: tab.url!,
            windowId: tab.windowId!,
          };
        });

        setTabs(processedTabs);

        // Check if tabs are grouped
        if (processedTabs.length > 0) {
          const firstTab = await api.tabs.get(processedTabs[0].id);
          setIsGrouped(isTabGrouped(firstTab.groupId));
        }
      } catch (error) {
        console.error('Error loading tabs:', error);
      } finally {
        setIsLoading(false);
      }
    };

    loadTabs();
  }, []);

  const groupTabs = async () => {
    const tabIds = tabs.map(({ id }) => id);
    if (tabIds.length === 0) return;

    try {
      const group = await api.tabs.group({ tabIds });
      await api.tabGroups.update(group, { title: 'DOCS' });
      setIsGrouped(true);
    } catch (error) {
      console.error('Error grouping tabs:', error);
    }
  };

  const ungroupTabs = async () => {
    const tabIds = tabs.map(({ id }) => id);
    if (tabIds.length === 0) return;

    try {
      await api.tabs.ungroup(tabIds);
      setIsGrouped(false);
    } catch (error) {
      console.error('Error ungrouping tabs:', error);
    }
  };

  return {
    tabs,
    isGrouped,
    isLoading,
    groupTabs,
    ungroupTabs,
  };
};
