import React from 'react';
import { createRoot } from 'react-dom/client';
import { NewTab } from './newtab/NewTab';
import '../globals.css';

const container = document.getElementById('root');
if (container) {
  createRoot(container).render(
    <React.StrictMode>
      <NewTab />
    </React.StrictMode>
  );
}
