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
import { TabItem } from "./TabItem";

interface TabListProps {
  tabs: ProcessedTab[];
}

export const TabList: React.FC<TabListProps> = ({ tabs }) => {
  if (tabs.length === 0) {
    return null;
  }

  return (
    <ul className="list-none p-0 m-0 border border-gray-200 rounded-lg overflow-hidden shadow-sm">
      {tabs.map((tab) => (
        <TabItem key={tab.id} tab={tab} />
      ))}
    </ul>
  );
};

