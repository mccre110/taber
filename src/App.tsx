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
import { useTabs } from "./hooks/useTabs";
import { GroupButton } from "./components/GroupButton";
import { TabList } from "./components/TabList";
import { QuickLinks } from "./components/QuickLinks";

export const App: React.FC = () => {
  const { tabs, isGrouped, isLoading, groupTabs, ungroupTabs } = useTabs();

  const handleToggleGroup = async () => {
    if (isGrouped) {
      await ungroupTabs();
    } else {
      await groupTabs();
    }
  };

  return (
    <div className="w-80 p-4 bg-gray-50">
      <h1 className="text-2xl font-bold text-gray-900 mb-4">
        Google Dev Docs
      </h1>
      <GroupButton
        isGrouped={isGrouped}
        isLoading={isLoading}
        hasNoTabs={tabs.length === 0}
        onToggleGroup={handleToggleGroup}
      />
      <TabList tabs={tabs} />
      <QuickLinks />
    </div>
  );
};

