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

import React from 'react';
import { api } from '../utils/api';

export interface DisplayTab {
  id?: number;
  title?: string;
  pathname?: string;
  windowId?: number;
}

interface TabItemProps {
  tab: DisplayTab;
}

export const TabItem: React.FC<TabItemProps> = ({ tab }) => {
  const handleClick = async () => {
    if (tab.id === undefined || tab.windowId === undefined) return;
    // need to focus window as well as the active tab
    await api.tabs.update(tab.id, { active: true });
    await api.windows.update(tab.windowId, { focused: true });
  };

  return (
    <li className="hover:bg-muted/70 cursor-pointer border-b px-3 py-2 transition-colors last:border-b-0">
      <a className="block" onClick={handleClick}>
        <h3 className="title text-sm font-medium">{tab.title}</h3>
        <p className="pathname text-muted-foreground mt-0.5 text-xs">
          {tab.pathname}
        </p>
      </a>
    </li>
  );
};
