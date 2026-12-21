/**
 * EasyGamut desktop shell.
 * Serves the built UI on a loopback port and opens it in an app window
 * (no browser chrome / tabs / address bar).
 */
import { createServer } from 'node:http'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, Menu, shell, dialog, ipcMain } from 'electron'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

/** Stable loopback port so the origin stays consistent across launches. */
const DESKTOP_PORT = 14521

/** Last-loaded settings profile — lives in Electron userData. */
const PROFILE_FILE = 'last-profile.easygamut.json'
const LEGACY_PROFILE_FILE = 'last-profile.chromasheet.json'

function profilePath() {
  return join(app.getPath('userData'), PROFILE_FILE)
}

function legacyProfileCandidates() {
  const paths = [join(app.getPath('userData'), LEGACY_PROFILE_FILE)]
  try {
    const appData = app.getPath('appData')
    for (const folder of ['EasyGamut', 'easygamut', 'ChromaSheet', 'chromasheet']) {
      paths.push(join(appData, folder, PROFILE_FILE))
      paths.push(join(appData, folder, LEGACY_PROFILE_FILE))
    }
  } catch {
    /* appData is unavailable before ready in some hosts */
  }
  return paths
}

function readProfileFile() {
  try {
    const current = profilePath()
    if (existsSync(current)) return readFileSync(current, 'utf8')
    for (const candidate of legacyProfileCandidates()) {
      if (candidate === current || !existsSync(candidate)) continue
      const json = readFileSync(candidate, 'utf8')
      writeProfileFile(json)
      return json
    }
    return null
  } catch {
    return null
  }
}

function writeProfileFile(json) {
  if (typeof json !== 'string') return false
  try {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    writeFileSync(profilePath(), json, 'utf8')
    return true
  } catch {
    return false
  }
}

function clearProfileFile() {
  try {
    const paths = [profilePath(), ...legacyProfileCandidates()]
    for (const p of paths) {
      if (existsSync(p)) unlinkSync(p)
    }
    return true
  } catch {
    return false
  }
}

function registerProfileIpc() {
  // Sync handlers — used at preload / first paint so restore cannot race.
  ipcMain.on('profile:load-sync', (event) => {
    event.returnValue = readProfileFile()
  })
  ipcMain.on('profile:save-sync', (event, json) => {
    event.returnValue = writeProfileFile(json)
  })
  ipcMain.on('profile:clear-sync', (event) => {
    event.returnValue = clearProfileFile()
  })

  ipcMain.handle('profile:save', (_event, json) => writeProfileFile(json))
  ipcMain.handle('profile:load', () => readProfileFile())
  ipcMain.handle('profile:clear', () => clearProfileFile())
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
}

function resolveDistRoot() {
  // Packaged: resources/dist  |  Dev after build: ../dist  |  electron-vite-style
  const candidates = [
    join(process.resourcesPath ?? '', 'dist'),
    join(app.getAppPath(), 'dist'),
    join(__dirname, '..', 'dist'),
  ]
  for (const dir of candidates) {
    if (dir && existsSync(join(dir, 'index.html'))) return dir
  }
  return null
}

function startStaticServer(root) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      try {
        const url = new URL(req.url || '/', 'http://127.0.0.1')
        let rel = decodeURIComponent(url.pathname)
        if (rel === '/' || rel === '') rel = '/index.html'
        // Block path escape
        const safe = normalize(rel).replace(/^(\.\.[/\\])+/, '')
        const filePath = join(root, safe)
        if (!filePath.startsWith(root + sep) && filePath !== root) {
          res.writeHead(403)
          res.end('Forbidden')
          return
        }
        if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
          // SPA fallback
          const index = join(root, 'index.html')
          res.writeHead(200, { 'Content-Type': MIME['.html'] })
          res.end(readFileSync(index))
          return
        }
        const ext = extname(filePath).toLowerCase()
        res.writeHead(200, {
          'Content-Type': MIME[ext] || 'application/octet-stream',
          'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400',
        })
        res.end(readFileSync(filePath))
      } catch (err) {
        res.writeHead(500)
        res.end(String(err))
      }
    })

    const onListen = () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Could not bind local server'))
        return
      }
      resolve({ server, port: addr.port })
    }

    server.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        // Fall back to an ephemeral port if the preferred one is taken.
        server.listen(0, '127.0.0.1', onListen)
        return
      }
      reject(err)
    })

    server.listen(DESKTOP_PORT, '127.0.0.1', onListen)
  })
}

/** @type {BrowserWindow | null} */
let mainWindow = null
/** @type {import('node:http').Server | null} */
let staticServer = null

async function createWindow() {
  const distRoot = resolveDistRoot()
  if (!distRoot) {
    dialog.showErrorBox(
      'EasyGamut',
      'App files are missing (dist/index.html).\n\nRebuild with: npm run build',
    )
    app.quit()
    return
  }

  const { server, port } = await startStaticServer(distRoot)
  staticServer = server
  const url = `http://127.0.0.1:${port}/`

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 700,
    title: 'EasyGamut',
    backgroundColor: '#0e1419',
    show: false,
    autoHideMenuBar: true,
    icon: join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      // Preload uses sync IPC for profile restore; sandbox is fine with that.
      sandbox: true,
    },
  })

  // No application menu — feels like a product, not a browser.
  Menu.setApplicationMenu(null)

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    // External links (if any) open in the OS browser.
    if (target.startsWith('http://') || target.startsWith('https://')) {
      void shell.openExternal(target)
    }
    return { action: 'deny' }
  })

  await mainWindow.loadURL(url)

  mainWindow.on('closed', () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  registerProfileIpc()
  void createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
})

app.on('window-all-closed', () => {
  if (staticServer) {
    staticServer.close()
    staticServer = null
  }
  if (process.platform !== 'darwin') app.quit()
})
