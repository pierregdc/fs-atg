const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('studio', {
  request: (name, data) => ipcRenderer.invoke('studio', name, data),
  listen: (fn) => {
    ipcRenderer.on('update', (_event, event, data) => fn(event, data));
  },
});
