const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ironGate', {
  getArenaPreloadPath: () => ipcRenderer.invoke('app:get-arena-preload-path'),
  getVideoPreloadPath: () => ipcRenderer.invoke('app:get-video-preload-path'),
  getCurriculum: () => ipcRenderer.invoke('app:get-curriculum'),
  getStatus: () => ipcRenderer.invoke('service:status'),
  detectValorant: () => ipcRenderer.invoke('service:detect-valorant'),
  pickGameFiles: (pickFolder) => ipcRenderer.invoke('service:pick-game-files', pickFolder),
  addGame: (payload) => ipcRenderer.invoke('service:add-game', payload),
  removeGame: (payload) => ipcRenderer.invoke('service:remove-game', payload),
  configure: (payload) => ipcRenderer.invoke('service:configure', payload),
  activateStrictLock: () => ipcRenderer.invoke('service:activate-strict-lock'),
  startProblem: (titleSlug) => ipcRenderer.invoke('service:start-problem', titleSlug),
  reportVideoProgress: (payload) => ipcRenderer.invoke('service:report-video-progress', payload),
  syncSubmissions: () => ipcRenderer.invoke('service:sync-submissions'),
  syncAndBuildQueue: (forceRebuild = false) => ipcRenderer.invoke('leetcode:sync-and-build-queue', forceRebuild),

  onPasteBlocked: (cb) => ipcRenderer.on('arena:paste-blocked', (_e, reason) => cb(reason)),
  onNavigationBlocked: (cb) => ipcRenderer.on('arena:navigation-blocked', (_e, url) => cb(url)),
  onGameIntercepted: (cb) => ipcRenderer.on('service:game-intercepted', (_e, data) => cb(data))
});
