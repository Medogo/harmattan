// Harmattan: Electron main process.
// Owns the SmartSpectra native SDK (through bindSmartSpectraIpc) and the API key.
'use strict';

const path = require('path');
const { app, BrowserWindow, session, ipcMain } = require('electron');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const FORCE_SIM = process.argv.includes('--sim');

// Load the native binding lazily so the simulation mode still opens on a
// machine where the native runtime is missing.
let bindSmartSpectraIpc = null;
let sdkLoadError = null;
try {
  ({ bindSmartSpectraIpc } = require('@smartspectra/node-sdk/main'));
} catch (err) {
  sdkLoadError = String(err && err.message ? err.message : err);
}

ipcMain.handle('harmattan:config', () => ({
  // The key is read from .env in the main process and only handed to the
  // renderer-side SDK object, which forwards it to the native SDK. It is never
  // written to disk by this app or logged.
  apiKey: FORCE_SIM ? '' : (process.env.SMARTSPECTRA_API_KEY || ''),
  forceSim: FORCE_SIM,
  sdkAvailable: !!bindSmartSpectraIpc,
  sdkLoadError,
}));

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#1b1410',
    title: 'Harmattan',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, '..', 'dist', 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });
  if (bindSmartSpectraIpc) bindSmartSpectraIpc(win);
  win.loadFile(path.join(__dirname, '..', 'index.html'));

  // Closing mid-session used to abort in the native SDK: end the session first,
  // give the native teardown a moment, then destroy the window.
  let closing = false;
  win.on('close', (e) => {
    e.preventDefault();
    if (closing) return;
    closing = true;
    win.hide();
    const giveUp = new Promise((resolve) => setTimeout(resolve, 5000));
    const ended = win.webContents.executeJavaScript('window.harmattanShutdown && window.harmattanShutdown()');
    Promise.race([ended, giveUp])
      .catch(() => {})
      .then(() => setTimeout(() => win.destroy(), 1500));
  });

  // Never let the window navigate away or open other pages.
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

app.whenReady().then(() => {
  // Grant only the camera, and only to our own bundled page.
  session.defaultSession.setPermissionRequestHandler((wc, permission, callback, details) => {
    const url = (details && details.requestingUrl) || (wc && wc.getURL()) || '';
    const mediaTypes = (details && details.mediaTypes) || [];
    const wantsMic = mediaTypes.includes('audio');
    callback(permission === 'media' && !wantsMic && url.startsWith('file://'));
  });
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// Linux workaround: after a camera session, the SDK's native binding can abort
// (SIGABRT) while Node tears itself down. The session is already ended and the
// windows are closed here, so save the best score and leave without teardown.
app.on('will-quit', (e) => {
  if (process.platform !== 'linux') return;
  e.preventDefault();
  session.defaultSession.flushStorageData();
  setTimeout(() => process.reallyExit(0), 300);
});
