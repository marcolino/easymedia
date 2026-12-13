const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('recordingRemote', () => ipcRenderer.invoke('recording-remote-profile'));
contextBridge.exposeInMainWorld('recordingProgress', (ranges, duration) => ipcRenderer.send('recording-progress', ranges, duration));

contextBridge.exposeInMainWorld('onRecordingRemoteAction', callback => ipcRenderer.on('recording-remote-action', (_event, action) => callback(action)));
