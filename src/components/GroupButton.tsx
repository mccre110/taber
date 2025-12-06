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

interface GroupButtonProps {
  isGrouped: boolean;
  isLoading: boolean;
  hasNoTabs: boolean;
  onToggleGroup: () => void;
}

export const GroupButton: React.FC<GroupButtonProps> = ({
  isGrouped,
  isLoading,
  hasNoTabs,
  onToggleGroup,
}) => {
  const getButtonText = () => {
    if (isLoading) return "Loading...";
    if (hasNoTabs) return "No Tabs";
    return isGrouped ? "Ungroup Tabs" : "Group Tabs";
  };

  return (
    <button
      className="w-full bg-blue-600 hover:bg-blue-700 disabled:bg-gray-400 text-white font-medium py-2 px-4 rounded-lg transition-colors duration-200 mb-4"
      onClick={onToggleGroup}
      disabled={isLoading || hasNoTabs}
    >
      {getButtonText()}
    </button>
  );
};

