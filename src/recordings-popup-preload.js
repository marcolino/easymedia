const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('recordingsPopup', {
  list: () => ipcRenderer.invoke('tray-popup-list'),
  action: (id, action) => ipcRenderer.invoke('tray-popup-action', id, action)
});
