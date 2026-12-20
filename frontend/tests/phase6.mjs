import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []

try {
  for (const [width, height] of [[1366, 1000], [390, 844]]) {
    const context = await browser.newContext({
      viewport: { width, height },
      isMobile: width < 600,
      hasTouch: width < 600,
    })
    await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(20000)
    page.on('pageerror', e => errors.push(e.stack || e.message))

    const click = name => page.getByRole('button', { name, exact: true }).click()
    const fill = (label, value) => page.getByLabel(label, { exact: true }).fill(value)
    const username = 'p6_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Six Tester')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 6 Field')
    await fill('Crop', 'Cotton')
    await fill('Sowing date', '2026-06-15')
    for (const [lon, lat] of [[75, 19], [75.002, 19], [75.002, 19.002], [75, 19.002]]) {
      await fill('Longitude', String(lon))
      await fill('Latitude', String(lat))
      await click('Add corner')
    }
    await click('Calculate area')
    await page.getByText('Boundary checked', { exact: false }).waitFor()
    await click('Save farm')
    await page.getByRole('heading', { name: 'Phase 6 Field', exact: true }).waitFor()

    // Request baseline + latest satellite scenes so zones & AI evaluation are enabled.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.getByText('2026-11-20', { exact: true }).waitFor()

    await fill('From date', '2026-12-10')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.getByText('2026-12-14', { exact: true }).waitFor()

    await page.getByRole('tab', { name: 'Ask AI', exact: true }).click()
    await page.getByRole('heading', { name: 'Ask AI and model evaluation', exact: true }).waitFor()

    // Test EN -> Marathi -> Hindi grounded explanations with template fallback.
    await click('Explain measurements')
    await page.getByText('Source: Template fallback (no GPU)', { exact: true }).waitFor()
    await page.locator('.ai-answer-text').getByText('2026-12-14', { exact: false }).waitFor()

    await click('मराठी')
    await click('मोजमाप समजावून सांगा')
    await page.locator('.ai-answer-text').getByText('एकर', { exact: false }).waitFor()

    await click('हिन्दी')
    await click('माप समझाएं')
    await page.locator('.ai-answer-text').getByText('एकड़', { exact: false }).waitFor()

    // Run M01 ML comparison & verify M03 XGBoost deferred gate.
    await click('English')
    await click('Run ML comparison')
    await page.getByText('Phase 5 transparent rules:', { exact: false }).waitFor()
    await page.getByText('K-Means (k=4)', { exact: true }).waitFor()
    await page.getByText('Isolation Forest (64 trees, 10% contamination)', { exact: true }).waitFor()
    await page.getByText('XGBoost supervised gate (M03)', { exact: true }).waitFor()
    await page.getByText('Training deferred:', { exact: false }).waitFor()

    await page.screenshot({ path: 'test-results/phase6-' + width + '.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    await context.close()
    console.log(`${width} × ${height}: Phase 6 EN/MR/HI assistant, template fallback, ML vs rules & XGBoost gate passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
