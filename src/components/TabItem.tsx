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

import React from "react";
import { ProcessedTab } from "../types";
import { api } from "../utils/api";

interface TabItemProps {
  tab: ProcessedTab;
}

export const TabItem: React.FC<TabItemProps> = ({ tab }) => {
  const handleClick = async () => {
    // need to focus window as well as the active tab
    await api.tabs.update(tab.id, { active: true });
    await api.windows.update(tab.windowId, { focused: true });
  };

  return (
    <li className="p-1 odd:bg-gray-200/30 even:bg-white cursor-pointer hover:bg-blue-50 transition-colors">
      <a className="block" onClick={handleClick}>
        <h3 className="title font-semibold text-gray-900 text-sm">
          {tab.title}
        </h3>
        <p className="pathname text-xs text-gray-600 mt-0.5">{tab.pathname}</p>
      </a>
    </li>
  );
};

