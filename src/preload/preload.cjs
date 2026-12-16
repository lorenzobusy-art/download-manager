const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state:get'),
  onState: (listener) => {
    const wrapped = (_event, state) => listener(state);
    ipcRenderer.on('state', wrapped);
    return () => ipcRenderer.removeListener('state', wrapped);
  },
  add: (url) => ipcRenderer.invoke('download:add', url),
  chooseTorrent: () => ipcRenderer.invoke('torrent:choose'),
  addDroppedFile: (file) => ipcRenderer.invoke('torrent:add', webUtils.getPathForFile(file)),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  openExtensionFolder: () => ipcRenderer.invoke('extension:reveal'),
  dismissFloating: () => ipcRenderer.invoke('float:dismiss'),
  showWindow: () => ipcRenderer.invoke('window:show'),
  pause: (id) => ipcRenderer.invoke('download:pause', id),
  resume: (id) => ipcRenderer.invoke('download:resume', id),
  remove: (ids, mode) => ipcRenderer.invoke('items:remove', ids, mode),
  transfer: (ids, move) => ipcRenderer.invoke('items:transfer', ids, move),
  addSceneryFolder: () => ipcRenderer.invoke('scenery:add'),
  removeSceneryFolder: (folder) => ipcRenderer.invoke('scenery:remove', folder),
  stop: (id) => ipcRenderer.invoke('download:stop', id),
  openSevenZipSite: () => ipcRenderer.invoke('link:sevenzip'),
  checkUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  cleanNow: () => ipcRenderer.invoke('cleanup:now'),
  open: (id) => ipcRenderer.invoke('download:open', id),
  reveal: (id) => ipcRenderer.invoke('download:reveal', id),
  chooseFolder: () => ipcRenderer.invoke('folder:choose'),
  openFolder: () => ipcRenderer.invoke('folder:open'),
});
