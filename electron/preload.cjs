/**
 * Preload bridge — desktop profile persistence lives in the app userData folder.
 * Sync IPC so the last profile is available before React’s first render.
 * CommonJS so Electron can load it without "type": "module" issues.
 */
const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('chromasheetDesktop', {
  isDesktop: true,
  /** Sync read of last-loaded profile JSON (or null). */
  loadProfileSync: () => ipcRenderer.sendSync('profile:load-sync'),
  /** Sync write — guarantees the file is on disk before continuing. */
  saveProfileSync: (json) => ipcRenderer.sendSync('profile:save-sync', json),
  /** Sync delete of the remembered profile file. */
  clearProfileSync: () => ipcRenderer.sendSync('profile:clear-sync'),
  /** Async aliases (same backing store). */
  saveProfile: (json) => ipcRenderer.invoke('profile:save', json),
  loadProfile: () => ipcRenderer.invoke('profile:load'),
  clearProfile: () => ipcRenderer.invoke('profile:clear'),
})
