const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('seconduTray', {
  openView: hash => ipcRenderer.invoke('hither:tray-open-view', String(hash || '')),
  openMain: () => ipcRenderer.invoke('hither:tray-open-main'),
  quitApp: () => ipcRenderer.invoke('hither:tray-quit'),
  refresh: () => ipcRenderer.invoke('hither:tray-refresh'),
  onSnapshot: callback => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => callback(payload);
    ipcRenderer.on('hither:tray-snapshot', handler);
    return () => ipcRenderer.removeListener('hither:tray-snapshot', handler);
  },
  onTheme: callback => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, theme) => callback(theme);
    ipcRenderer.on('hither:tray-theme', handler);
    return () => ipcRenderer.removeListener('hither:tray-theme', handler);
  },
  onVisibility: callback => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, visible) => callback(Boolean(visible));
    ipcRenderer.on('hither:tray-visible', handler);
    return () => ipcRenderer.removeListener('hither:tray-visible', handler);
  },
});
