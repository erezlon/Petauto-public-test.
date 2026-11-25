// PetAuto Clinic desktop app: an Electron window around the clinic web app
// served by the PetAuto API at <server>/clinic.
//
// Server address, in order of precedence:
//   1. env PETAUTO_SERVER
//   2. <userData>/settings.json  { "serverUrl": "https://..." }
//   3. DEFAULT_SERVER
'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');

const DEFAULT_SERVER = 'https://petauto-demo-khpu.onrender.com';
const APP_PATH = '/clinic?variant=clinic';
const RETRY_MS = 15_000;
const APP_ID = 'com.petauto.clinic.desktop';

let mainWindow = null;
let settingsWindow = null;
let serverUrl = DEFAULT_SERVER;
let retryTimer = null;
let offline = false;

// ---------------------------------------------------------------------------
// Settings

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

/** Returns the normalised origin-ish base URL, or null when invalid. */
function normalizeServerUrl(raw) {
  if (typeof raw !== 'string') return null;
  let value = raw.trim();
  if (!value) return null;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  // Keep only scheme + host (+ port); the clinic app always lives at /clinic.
  return url.origin;
}

function readSettings() {
  try {
    const text = fs.readFileSync(settingsPath(), 'utf8');
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeSettings(patch) {
  const next = { ...readSettings(), ...patch };
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(next, null, 2) + '\n', 'utf8');
}

function resolveServerUrl() {
  const fromEnv = normalizeServerUrl(process.env.PETAUTO_SERVER);
  if (fromEnv) return fromEnv;
  const fromFile = normalizeServerUrl(readSettings().serverUrl);
  if (fromFile) return fromFile;
  return DEFAULT_SERVER;
}

function appUrl() {
  return serverUrl + APP_PATH;
}

function isServerUrl(target) {
  try {
    return new URL(target).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}

function isOfflinePage(target) {
  return typeof target === 'string' && target.startsWith('file:') && target.includes('offline.html');
}

// ---------------------------------------------------------------------------
// Main window

function loadApp() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  offline = false;
  mainWindow.loadURL(appUrl());
}

function stopRetry() {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleRetry() {
  stopRetry();
  retryTimer = setTimeout(() => {
    retryTimer = null;
    loadApp();
  }, RETRY_MS);
}

function showOffline() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  offline = true;
  mainWindow.loadFile(path.join(__dirname, 'offline.html'), {
    query: { url: appUrl(), server: serverUrl, retry: String(RETRY_MS / 1000) },
  });
  scheduleRetry();
}

function openExternal(url) {
  if (/^https?:\/\//i.test(url) || /^mailto:/i.test(url) || /^tel:/i.test(url)) {
    shell.openExternal(url);
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 640,
    title: 'PetAuto Clinic',
    backgroundColor: '#1E3A5F',
    show: false,
    icon: process.platform === 'linux' ? path.join(__dirname, 'build', 'icon.png') : undefined,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
      additionalArguments: [`--petauto-desktop-version=${app.getVersion()}`],
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // Keep our own title; the web app sets its own <title>.
  mainWindow.on('page-title-updated', (event) => event.preventDefault());

  const wc = mainWindow.webContents;

  // target=_blank / window.open → system browser, never a new Electron window. A blob: URL (a
  // document the app built in memory; its origin reads as the server's) cannot open outside
  // and must not replace the app, so it gets a child window of its own.
  wc.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('blob:')) return { action: 'allow' };
    if (isServerUrl(url)) {
      mainWindow.loadURL(url);
    } else {
      openExternal(url);
    }
    return { action: 'deny' };
  });

  // Stay inside the server's origin; anything else goes to the system browser. A blob: document
  // would replace the app with no way back: it opens through window.open (above) instead.
  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('blob:')) {
      event.preventDefault();
      return;
    }
    if (isServerUrl(url) || isOfflinePage(url)) return;
    event.preventDefault();
    openExternal(url);
  });

  wc.on('did-fail-load', (event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (!isMainFrame) return;
    if (errorCode === -3) return; // ERR_ABORTED: a newer navigation replaced this one
    if (!isServerUrl(validatedURL)) return;
    console.warn(`Load failed (${errorCode} ${errorDescription}) for ${validatedURL}`);
    showOffline();
  });

  // A hosting provider's own 502/503 page (e.g. while a free instance wakes up)
  // counts as "not reachable" too.
  wc.on('did-navigate', (event, url, httpResponseCode) => {
    if (isServerUrl(url) && httpResponseCode >= 500) {
      console.warn(`Server answered HTTP ${httpResponseCode} for ${url}`);
      showOffline();
    }
  });

  wc.on('did-finish-load', () => {
    if (!offline && isServerUrl(wc.getURL())) stopRetry();
  });

  mainWindow.on('closed', () => {
    stopRetry();
    mainWindow = null;
  });

  loadApp();
}

// ---------------------------------------------------------------------------
// "Server address…" dialog

function openServerDialog() {
  if (settingsWindow && !settingsWindow.isDestroyed()) {
    settingsWindow.focus();
    return;
  }
  settingsWindow = new BrowserWindow({
    width: 520,
    height: 300,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    parent: mainWindow || undefined,
    modal: Boolean(mainWindow),
    title: 'Server address',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'server-dialog-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  settingsWindow.setMenuBarVisibility(false);
  settingsWindow.once('ready-to-show', () => settingsWindow.show());
  settingsWindow.on('closed', () => {
    settingsWindow = null;
  });
  settingsWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  settingsWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  settingsWindow.loadFile(path.join(__dirname, 'server-dialog.html'), {
    query: {
      current: serverUrl,
      default: DEFAULT_SERVER,
      locked: process.env.PETAUTO_SERVER ? '1' : '',
    },
  });
}

function closeServerDialog() {
  if (settingsWindow && !settingsWindow.isDestroyed()) settingsWindow.close();
}

ipcMain.on('server-dialog:cancel', (event) => {
  if (settingsWindow && event.sender === settingsWindow.webContents) closeServerDialog();
});

ipcMain.handle('server-dialog:save', (event, raw) => {
  if (!settingsWindow || event.sender !== settingsWindow.webContents) return { ok: false };
  const next = normalizeServerUrl(raw);
  if (!next) return { ok: false, error: 'invalid' };
  if (process.env.PETAUTO_SERVER) return { ok: false, error: 'locked' };
  try {
    writeSettings({ serverUrl: next });
  } catch (err) {
    return { ok: false, error: `write: ${err.message}` };
  }
  serverUrl = next;
  closeServerDialog();
  stopRetry();
  loadApp();
  return { ok: true, serverUrl: next };
});

// ---------------------------------------------------------------------------
// Menu

function buildMenu() {
  const isMac = process.platform === 'darwin';
  const versionLabel = `PetAuto Clinic ${app.getVersion()}`;

  const fileMenu = {
    label: 'File',
    submenu: [
      { label: 'Server address…', accelerator: 'CmdOrCtrl+,', click: openServerDialog },
      { type: 'separator' },
      {
        label: 'Reload',
        accelerator: 'CmdOrCtrl+R',
        click: () => {
          stopRetry();
          loadApp();
        },
      },
      { type: 'separator' },
      { role: 'zoomIn' },
      { role: 'zoomOut' },
      { role: 'resetZoom' },
      { type: 'separator' },
      isMac ? { role: 'close' } : { role: 'quit' },
    ],
  };

  const editMenu = {
    label: 'Edit',
    submenu: [
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste' },
      ...(isMac
        ? [{ role: 'pasteAndMatchStyle' }, { role: 'delete' }, { role: 'selectAll' }]
        : [{ role: 'delete' }, { type: 'separator' }, { role: 'selectAll' }]),
    ],
  };

  const viewMenu = {
    label: 'View',
    submenu: [{ role: 'togglefullscreen' }, { type: 'separator' }, { role: 'toggleDevTools' }],
  };

  const helpMenu = {
    role: 'help',
    submenu: [
      { label: versionLabel, enabled: false },
      { label: `Server: ${serverUrl}`, enabled: false },
      { type: 'separator' },
      { label: 'Open in browser', click: () => shell.openExternal(appUrl()) },
      {
        label: 'About',
        click: () => {
          dialog.showMessageBox(mainWindow || undefined, {
            type: 'info',
            title: 'PetAuto Clinic',
            message: versionLabel,
            detail: `Server: ${serverUrl}\nElectron ${process.versions.electron}, Chromium ${process.versions.chrome}`,
          });
        },
      },
    ],
  };

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : []),
    fileMenu,
    editMenu,
    viewMenu,
    ...(isMac ? [{ role: 'windowMenu' }] : []),
    helpMenu,
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------
// App lifecycle

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.setAppUserModelId(APP_ID);
  app.setAboutPanelOptions({
    applicationName: 'PetAuto Clinic',
    applicationVersion: app.getVersion(),
  });

  app.whenReady().then(() => {
    serverUrl = resolveServerUrl();
    buildMenu();
    createMainWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  // Smoke test hook used by CI / headless checks: quit after N ms.
  const autoQuit = Number(process.env.PETAUTO_AUTOQUIT_MS);
  if (autoQuit > 0) setTimeout(() => app.quit(), autoQuit);
}
