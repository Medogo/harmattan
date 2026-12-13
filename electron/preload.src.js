// Harmattan preload. Bundled with esbuild into dist/preload.js so it runs in a
// sandboxed preload (which cannot require npm modules at runtime).
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

// SmartSpectra's own preload bridge (exposes window.__smartspectraBridge).
require('@smartspectra/node-sdk/preload');

contextBridge.exposeInMainWorld('harmattan', {
  getConfig: () => ipcRenderer.invoke('harmattan:config'),
});
