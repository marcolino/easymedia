const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recordingProgress', (ranges, duration) => ipcRenderer.send('recording-progress', ranges, duration));
