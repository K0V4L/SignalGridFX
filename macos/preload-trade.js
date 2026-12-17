// Okno „Konto i handel”: Client Secret idzie tylko w jedną stronę (do procesu głównego), nigdy nie wraca do okna.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('trade', {
  status: () => ipcRenderer.invoke('sg:trade:status'),
  set: patch => ipcRenderer.invoke('sg:trade:set', patch),
  saveApp: (id, secret) => ipcRenderer.invoke('sg:ct:app', id, secret),
  login: () => ipcRenderer.invoke('sg:ct:login'),
  logout: () => ipcRenderer.invoke('sg:ct:logout'),
  setAccount: id => ipcRenderer.invoke('sg:ct:account', id),
  kill: () => ipcRenderer.invoke('sg:trade:kill'),
  close: () => ipcRenderer.invoke('sg:trade:close'),
  open: url => ipcRenderer.invoke('sg:trade:open', url),
  vps: { get: () => ipcRenderer.invoke('sg:vps:get'), set: (target, port) => ipcRenderer.invoke('sg:vps:set', String(target || ''), Number(port) || 22), test: () => ipcRenderer.invoke('sg:vps:test'), push: () => ipcRenderer.invoke('sg:vps:push'), onState: fn => ipcRenderer.on('sg:vps', (e, s) => fn(s)) },
  onStatus: fn => ipcRenderer.on('sg:trade:status', (e, s) => fn(s))
});
