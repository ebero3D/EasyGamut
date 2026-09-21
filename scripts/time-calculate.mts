/**
 * Browser timing for Calculate on a large image.
 * Run: npx playwright test --config=... or npx tsx scripts/time-calculate.mts
 */
import { chromium } from 'playwright'
import { copyFileSync, mkdirSync } from 'fs'

const ART = '/opt/cursor/artifacts'
const IMG = '/tmp/chromasheet-large-test.png'
mkdirSync(ART, { recursive: true })

const browser = await chromium.launch({ headless: true })
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
page.on('console', (m) => {
  if (m.type() === 'error') console.log('console.error', m.text())
})

await page.goto('http://127.0.0.1:43123/', { waitUntil: 'networkidle' })
await page.screenshot({ path: `${ART}/calc_speed_before_upload.png`, fullPage: true })

const fileInput = page.locator('input[type="file"]').first()
await fileInput.setInputFiles(IMG)
// Wait for upload to settle (Calculate enabled)
const calc = page.getByRole('button', { name: /Calculate/i })
await calc.waitFor({ state: 'visible', timeout: 15000 })
await page.waitForTimeout(500)
await page.screenshot({ path: `${ART}/calc_speed_after_upload.png`, fullPage: true })

const t0 = Date.now()
await calc.click()
// Wait until Calculate is idle again (label back to Calculate, not spinner)
await page.waitForFunction(
  () => {
    const btns = [...document.querySelectorAll('button')]
    const calcBtn = btns.find((b) => /Calculate/i.test(b.textContent || ''))
    if (!calcBtn) return false
    // While solving, button often disabled or shows progress text
    return !calcBtn.disabled && /Calculate/.test(calcBtn.textContent || '')
  },
  { timeout: 60000 },
)
// Also wait for canvas / expected preview presence
await page.waitForTimeout(300)
const elapsed = Date.now() - t0
console.log(`CALCULATE_MS=${elapsed}`)

await page.screenshot({ path: `${ART}/calc_speed_after_solve.png`, fullPage: true })
copyFileSync(IMG, `${ART}/chromasheet-large-test.png`)

await browser.close()
if (elapsed > 8000) {
  console.error('FAIL: Calculate took longer than 8s')
  process.exit(1)
}
console.log('PASS: Calculate finished in a few seconds')
