/**
 * Build production assets and zip portable Windows + Mac *browser* packages.
 * For the desktop app window (no browser chrome), use: npm run package:desktop
 *
 * Usage: npm run package
 * Output under release/:
 *   ChromaSheet-Offline.zip  (Windows + Mac starters)
 *   ChromaSheet-Windows.zip
 *   ChromaSheet-Mac.zip
 */
import { execSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  chmodSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const releaseDir = path.join(root, 'release')
const staging = path.join(releaseDir, '_staging')

function run(cmd) {
  console.log('>', cmd)
  execSync(cmd, { cwd: root, stdio: 'inherit' })
}

function copyInto(dest) {
  mkdirSync(path.join(dest, 'scripts'), { recursive: true })
  cpSync(path.join(root, 'dist'), path.join(dest, 'dist'), { recursive: true })
  cpSync(path.join(root, 'Start-Windows.bat'), path.join(dest, 'Start-Windows.bat'))
  cpSync(path.join(root, 'Start-Mac.command'), path.join(dest, 'Start-Mac.command'))
  cpSync(
    path.join(root, 'scripts', 'static-server.ps1'),
    path.join(dest, 'scripts', 'static-server.ps1'),
  )
  cpSync(path.join(root, 'INSTALL.txt'), path.join(dest, 'INSTALL.txt'))
  cpSync(path.join(root, 'README.md'), path.join(dest, 'README.md'))
  try {
    chmodSync(path.join(dest, 'Start-Mac.command'), 0o755)
  } catch {
    /* ignore on platforms that ignore mode */
  }
}

function addTree(zip, dir, zipPrefix) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name)
    const rel = `${zipPrefix}/${name}`.replace(/\\/g, '/')
    if (statSync(full).isDirectory()) {
      addTree(zip, full, rel)
    } else {
      const unixMode = name.endsWith('.command') ? 0o100755 : undefined
      zip.file(rel, readFileSync(full), unixMode ? { unixPermissions: unixMode } : undefined)
    }
  }
}

async function writeZip(folderName, fileName) {
  const folder = path.join(staging, folderName)
  const zip = new JSZip()
  addTree(zip, folder, folderName)
  const data = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
    platform: 'UNIX',
  })
  const out = path.join(releaseDir, fileName)
  writeFileSync(out, data)
  console.log(`Wrote ${out} (${(data.length / 1024).toFixed(0)} KB)`)
}

console.log('Building production bundle…')
run('npm run build')

if (!existsSync(path.join(root, 'dist', 'index.html'))) {
  throw new Error('Build failed: dist/index.html missing')
}

mkdirSync(releaseDir, { recursive: true })
rmSync(staging, { recursive: true, force: true })
mkdirSync(staging, { recursive: true })

copyInto(path.join(staging, 'ChromaSheet'))
copyInto(path.join(staging, 'ChromaSheet-Windows'))
copyInto(path.join(staging, 'ChromaSheet-Mac'))

await writeZip('ChromaSheet', 'ChromaSheet-Offline.zip')
await writeZip('ChromaSheet-Windows', 'ChromaSheet-Windows.zip')
await writeZip('ChromaSheet-Mac', 'ChromaSheet-Mac.zip')

rmSync(staging, { recursive: true, force: true })
console.log('\nDone. Share the zips in release/')
