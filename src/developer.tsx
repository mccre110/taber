import React from 'react';
import { createRoot } from 'react-dom/client';
import { DeveloperMenu } from './components/developer/DeveloperMenu';
import { useStoredValue } from './hooks/useStoredValue';
import { DEVELOPER_MODE_KEY } from './lib/developer-log';
import '../globals.css';

const DeveloperPage: React.FC = () => {
  const { isLoaded, value } = useStoredValue<boolean>(
    'local',
    DEVELOPER_MODE_KEY
  );
  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6 text-sm">
      <h1 className="text-base font-semibold tracking-tight">
        Taber developer menu
      </h1>
      {value === true ? (
        <DeveloperMenu inTab />
      ) : (
        <p className="text-muted-foreground">
          {isLoaded &&
            'Developer mode is off, and nothing is logged. Turn it on in Settings in the Taber popup.'}
        </p>
      )}
    </main>
  );
};

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <DeveloperPage />
    </React.StrictMode>
  );
}
