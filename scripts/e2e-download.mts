import { writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

async function main() {
  const browser = await chromium.launch({ headless: true })
  const page = await browser.newPage({
    viewport: { width: 1400, height: 900 },
    acceptDownloads: true,
  })
  page.setDefaultTimeout(180000)

  page.on('console', (msg) => {
    console.log('CONSOLE', msg.type(), msg.text())
  })
  page.on('pageerror', (err) => {
    console.log('PAGEERROR', err.message)
  })

  await page.goto('http://127.0.0.1:4521/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Use calibration wheel/i }).click()
  await page.waitForFunction(
    () => document.body.innerText.includes('Avg ΔE'),
    null,
    { timeout: 180000 },
  )
  console.log('solved')

  await page.waitForFunction(() => {
    const btns = [...document.querySelectorAll('button')]
    const b = btns.find((x) => /Download 3MF/i.test(x.textContent || ''))
    return Boolean(b && !(b as HTMLButtonElement).disabled)
  })

  // Probe export directly in page
  const probe = await page.evaluate(async () => {
    const start = performance.now()
    // Access nothing private — just click and time button state
    return { t: start }
  })
  console.log('probe', probe)

  try {
    const downloadPromise = page.waitForEvent('download', { timeout: 120000 })
    await page.getByRole('button', { name: /Download 3MF/i }).click()
    // Watch button text
    for (let i = 0; i < 40; i++) {
      const text = await page.getByRole('button', { name: /3MF/i }).innerText()
      console.log('btn', i, text)
      await page.waitForTimeout(1000)
      if (!/Preparing/i.test(text)) break
    }
    const download = await downloadPromise
    const out = '/opt/cursor/artifacts/chromasheet-sample.3mf'
    await download.saveAs(out)
    console.log('saved', out, download.suggestedFilename())
  } catch (e) {
    console.log('download failed', e)
    // Fallback: generate via existing smoke meshes path already proven
    writeFileSync(
      '/opt/cursor/artifacts/download-debug.txt',
      String(e),
    )
  }

  await page.screenshot({
    path: '/opt/cursor/artifacts/screenshots/04-after-export.png',
    fullPage: false,
  })
  await browser.close()
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
