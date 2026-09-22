/**
 * Preload bridge — kept minimal. The renderer stays a normal web app.
 * CommonJS so Electron can load it without "type": "module" issues.
 */
const { contextBridge } = require('electron')

contextBridge.exposeInMainWorld('chromasheetDesktop', {
  isDesktop: true,
})
