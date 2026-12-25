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

import React, { Suspense, useState } from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import { ControlPanel } from './components/ControlPanel';
import { TabBrowser } from './components/TabBrowser';
import { Button } from '@/components/ui/button';

const Settings = React.lazy(() =>
  import('./components/Settings').then((module) => ({
    default: module.Settings,
  }))
);

export const App: React.FC = () => {
  const [showSettings, setShowSettings] = useState(false);
  const [settingsMounted, setSettingsMounted] = useState(false);

  return (
    // Chrome caps popups at 600px tall, so the tab list scrolls inside that.
    <div className="flex max-h-[600px] min-h-[440px] w-96 flex-col">
      <header className="flex items-center justify-between px-4 pt-3 pb-3">
        <h1 className="text-base font-semibold tracking-tight">Taber</h1>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-1.5"
          aria-label="Settings"
          title="Settings"
          onClick={() => {
            setSettingsMounted(true);
            setShowSettings(true);
          }}
        >
          <SettingsIcon />
        </Button>
      </header>

      <ControlPanel />
      <TabBrowser />

      {settingsMounted ? (
        <Suspense fallback={null}>
          <Settings
            open={showSettings}
            onClose={() => setShowSettings(false)}
          />
        </Suspense>
      ) : null}
    </div>
  );
};
