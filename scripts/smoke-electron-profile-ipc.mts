/**
 * Smoke-test Electron userData profile IPC without a visible window.
 * Writes, reads, and clears last-profile.chromasheet.json via the same
 * handlers the portable app uses.
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'

const require = createRequire(import.meta.url)
const electronPath = require('electron')

const userData = join('/tmp', `chromasheet-profile-ipc-${process.pid}`)
rmSync(userData, { recursive: true, force: true })

const child = spawn(
  electronPath,
  [join(process.cwd(), 'scripts', 'electron-profile-ipc-harness.mjs')],
  {
    env: {
      ...process.env,
      ELECTRON_USER_DATA: userData,
      CHROMASHEET_USER_DATA: userData,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  },
)

let out = ''
child.stdout.on('data', (d) => {
  out += String(d)
  process.stdout.write(d)
})
child.stderr.on('data', (d) => process.stderr.write(d))

const code = await new Promise((resolve) => child.on('close', resolve))
if (code !== 0) {
  console.error('electron harness exited', code)
  process.exit(code || 1)
}
if (!out.includes('IPC_SMOKE_OK')) {
  console.error('missing IPC_SMOKE_OK in output')
  process.exit(1)
}
console.log('electron profile IPC smoke passed')
