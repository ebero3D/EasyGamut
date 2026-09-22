/**
 * Preload bridge — desktop profile persistence lives in the app userData folder.
 * CommonJS so Electron can load it without "type": "module" issues.
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('chromasheetDesktop', {
  isDesktop: true,
  /** Write the remembered profile JSON into the app data folder. */
  saveProfile: (json) => ipcRenderer.invoke('profile:save', json),
  /** Read the remembered profile JSON, or null. */
  loadProfile: () => ipcRenderer.invoke('profile:load'),
  /** Delete the remembered profile file. */
  clearProfile: () => ipcRenderer.invoke('profile:clear'),
})
