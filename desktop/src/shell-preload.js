// Bridge for the app's own screens (title bar, splash, offline screen, update window). Local pages only.
const { contextBridge, ipcRenderer } = require('electron');
const OUT = new Set(['go', 'back', 'forward', 'reload', 'menu', 'retry', 'palette', 'install-update', 'shell-ready', 'update-later', 'update-ready-ui', 'badge']);
const IN = new Set(['state', 'update', 'draw-badge']);
contextBridge.exposeInMainWorld('atharShell', {
  platform: process.platform,
  send: (ch, data) => { if (OUT.has(ch)) ipcRenderer.send('shell:' + ch, data); },
  on: (ch, fn) => { if (IN.has(ch)) ipcRenderer.on('shell:' + ch, (_e, s) => fn(s)); }
});
