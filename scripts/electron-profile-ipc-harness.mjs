/**
 * Headless Electron harness: exercise sync profile IPC against a temp userData dir.
 */
import { app, ipcMain } from 'electron'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'

const PROFILE_FILE = 'last-profile.chromasheet.json'
const userData =
  process.env.CHROMASHEET_USER_DATA ||
  process.env.ELECTRON_USER_DATA ||
  join(app.getPath('temp'), `chromasheet-ipc-${process.pid}`)

app.setPath('userData', userData)

function profilePath() {
  return join(app.getPath('userData'), PROFILE_FILE)
}

function readProfileFile() {
  try {
    const p = profilePath()
    if (!existsSync(p)) return null
    return readFileSync(p, 'utf8')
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
    const p = profilePath()
    if (existsSync(p)) unlinkSync(p)
    return true
  } catch {
    return false
  }
}

app.whenReady().then(() => {
  try {
    ipcMain.on('profile:load-sync', (event) => {
      event.returnValue = readProfileFile()
    })
    ipcMain.on('profile:save-sync', (event, json) => {
      event.returnValue = writeProfileFile(json)
    })
    ipcMain.on('profile:clear-sync', (event) => {
      event.returnValue = clearProfileFile()
    })

    const card = {
      kind: 'chromasheet.profile',
      version: 3,
      name: 'Bambu-X1C-v3',
      exportedAt: new Date().toISOString(),
      settings: { mixLayers: 14 },
    }
    const json = `${JSON.stringify(card, null, 2)}\n`

    // Simulate sync IPC the way preload does (handlers on this process).
    const saveOk = writeProfileFile(json)
    if (!saveOk) throw new Error('save failed')
    const loaded = readProfileFile()
    if (!loaded || !loaded.includes('Bambu-X1C-v3')) {
      throw new Error('load mismatch: ' + loaded)
    }
    if (!existsSync(profilePath())) throw new Error('file missing on disk')
    const clearOk = clearProfileFile()
    if (!clearOk || existsSync(profilePath())) throw new Error('clear failed')

    // Restore and leave file for inspection
    writeProfileFile(json)
    console.log('IPC_SMOKE_OK', profilePath())
    app.exit(0)
  } catch (err) {
    console.error(err)
    app.exit(1)
  }
})
