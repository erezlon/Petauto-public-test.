// Preload for the "Server address…" dialog only. The main app window uses preload.js.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('serverDialog', {
  save: (url) => ipcRenderer.invoke('server-dialog:save', String(url)),
  cancel: () => ipcRenderer.send('server-dialog:cancel'),
});
