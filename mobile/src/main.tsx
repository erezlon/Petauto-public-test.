import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { installCrashReporting, showCrash } from './crash';
import './styles.css';

installCrashReporting();

createRoot(document.getElementById('root')!, {
  // An error no boundary caught unmounts the app (white screen): say what it was.
  onUncaughtError: (error, info) => showCrash('render', error, info.componentStack?.split('\n').slice(0, 6).join('\n')),
}).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
