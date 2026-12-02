const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ironGate', {
  getArenaPreloadPath: () => ipcRenderer.invoke('app:get-arena-preload-path'),
  getCurriculum: () => ipcRenderer.invoke('app:get-curriculum'),
  prepareViva: (titleSlug) => ipcRenderer.invoke('app:prepare-viva', titleSlug),
  getStatus: () => ipcRenderer.invoke('service:status'),
  detectValorant: () => ipcRenderer.invoke('service:detect-valorant'),
  pickGameFiles: (pickFolder) => ipcRenderer.invoke('service:pick-game-files', pickFolder),
  addGame: (payload) => ipcRenderer.invoke('service:add-game', payload),
  configure: (payload) => ipcRenderer.invoke('service:configure', payload),
  activateStrictLock: () => ipcRenderer.invoke('service:activate-strict-lock'),
  startProblem: (titleSlug) => ipcRenderer.invoke('service:start-problem', titleSlug),
  verifyProblem: (payload) => ipcRenderer.invoke('service:verify-problem', payload),
  syncAndBuildQueue: () => ipcRenderer.invoke('leetcode:sync-and-build-queue'),

  onPasteBlocked: (cb) => ipcRenderer.on('arena:paste-blocked', () => cb()),
  onNavigationBlocked: (cb) => ipcRenderer.on('arena:navigation-blocked', (_e, url) => cb(url)),
  onGameIntercepted: (cb) => ipcRenderer.on('service:game-intercepted', (_e, data) => cb(data))
});
