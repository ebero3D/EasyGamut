/**
 * ChromaSheet desktop shell.
 * Serves the built UI on a loopback port and opens it in an app window
 * (no browser chrome / tabs / address bar).
 */
import { createServer } from 'node:http'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, Menu, shell, dialog } from 'electron'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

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

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        reject(new Error('Could not bind local server'))
        return
      }
      resolve({ server, port: addr.port })
    })
    server.on('error', reject)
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
      'ChromaSheet',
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
    title: 'ChromaSheet',
    backgroundColor: '#0e1419',
    show: false,
    autoHideMenuBar: true,
    icon: join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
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
