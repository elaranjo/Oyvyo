import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';

const container = document.getElementById('aether-root');

if (!container) {
  throw new Error('Root container #aether-root not found');
}

const root = createRoot(container);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
