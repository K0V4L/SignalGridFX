// Most między dashboardem a procesem głównym. Strona dostaje tylko ceny, świece i stany; tokeny i zlecenia zostają w procesie głównym.
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('fx', {
  onEvent: fn => { ipcRenderer.on('fx:event', (e, m) => fn(m)); },
  cmd: (name, args) => ipcRenderer.invoke('fx:cmd', String(name), args == null ? null : args),
  signal: sig => ipcRenderer.send('fx:signal', sig),
  history: (sym, tf, from, to) => ipcRenderer.invoke('fx:history', String(sym), String(tf), Number(from), Number(to)),
  chart: (sym, tf, count) => ipcRenderer.invoke('fx:chart', String(sym), String(tf), Number(count))
});
