'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('pill', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  onState: (cb) => {
    const handler = (_e, state) => cb(state);
    ipcRenderer.on('state', handler);
    return () => ipcRenderer.removeListener('state', handler);
  },
  resize: (expanded, height) => ipcRenderer.send('resize', { expanded, height }),
  hide: () => ipcRenderer.send('hide-window'),
  openDashboard: () => ipcRenderer.send('open-dashboard'),
  getMessages: (sid, limit) => ipcRenderer.invoke('get-messages', sid, limit),
  openExternal: (url) => ipcRenderer.send('open-external', url),
});
