// Run before Theia reads the locale. Keep a language chosen in Settings.
if (location.hostname === '127.0.0.1' && !localStorage.getItem('localeId'))
  localStorage.setItem('localeId', 'zh-cn');

if (location.hostname === '127.0.0.1' && window.top === window) {
  const { contextBridge, ipcRenderer } = require('electron');
  contextBridge.exposeInMainWorld('sxModel', (operation, data) =>
    ipcRenderer.invoke('sx:model', operation, data),
  );
  ipcRenderer.on('sx:images', () => window.dispatchEvent(new Event('sx-images')));
  contextBridge.exposeInMainWorld('sxDirectory', (operation, data) =>
    ipcRenderer.invoke('sx:directory', operation, data),
  );
  contextBridge.exposeInMainWorld('sxInputSource', (operation, data) =>
    ipcRenderer.invoke('sx:input-source', operation, data),
  );
}
