// Runs in the renderer before the web app, isolated from it (contextIsolation,
// sandbox). Exposes only the desktop app version; nothing from Node or Electron.
const { contextBridge } = require('electron');

const arg = process.argv.find((a) => a.startsWith('--petauto-desktop-version='));
const version = arg ? arg.slice('--petauto-desktop-version='.length) : '';

contextBridge.exposeInMainWorld('petautoDesktop', Object.freeze({ version }));
