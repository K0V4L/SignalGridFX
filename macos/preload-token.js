const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('sg', {
  saveToken: t => ipcRenderer.invoke('sg:token:set', t),
  hasToken: () => ipcRenderer.invoke('sg:token:has')
});
