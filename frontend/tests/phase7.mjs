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
    const username = 'p7_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Seven Tester')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 7 Field')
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
    await page.getByRole('heading', { name: 'Phase 7 Field', exact: true }).waitFor()

    // Request baseline & latest images -> creates 1 deduplicated alert.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.getByText('2026-11-20', { exact: true }).waitFor()

    await fill('From date', '2026-12-10')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.getByText('2026-12-14', { exact: true }).waitFor()

    // Switch to Alerts tab -> verify weather, monitoring check, alert dedup & acknowledge.
    await page.getByRole('tab', { name: /^Alerts/ }).click()
    await page.getByRole('heading', { name: 'Weather and monitoring timeline', exact: true }).waitFor()
    await page.getByText('RECENT OBSERVED', { exact: true }).waitFor()
    await page.getByText('FORECAST', { exact: true }).waitFor()
    await page.getByText('Open-Meteo', { exact: false }).first().waitFor()

    await Promise.all([
      page.waitForResponse(r => r.url().includes('/monitoring/check') && r.request().method() === 'POST' && r.status() === 200),
      click('Run monitoring check'),
    ])
    await page.getByText('ok', { exact: true }).waitFor()
    await page.getByText('1 alert(s)', { exact: false }).waitFor()

    // Acknowledge the alert.
    await click('Acknowledge')
    await page.getByText('✓ Acknowledged', { exact: true }).waitFor()

    // Switch to My Farm tab to log a farmer visit and record recovery, then inspect Alerts timeline.
    await page.getByRole('tab', { name: 'My Farm', exact: true }).click()
    await page.getByLabel('What did you observe?', { exact: false }).fill('East row dry after weak irrigation.')
    await click('Save visit findings')
    await page.getByText('East row dry after weak irrigation.', { exact: true }).waitFor()

    const recoverySelect = page.getByLabel('Subsequent measurement status', { exact: false }).first()
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/inspections/') && r.request().method() === 'PATCH' && r.status() === 200),
      recoverySelect.selectOption('improving'),
    ])
    await page.getByRole('tab', { name: /^Alerts/ }).click()
    await page.getByText('Completed field visit', { exact: false }).waitFor()
    await page.getByText('Measured recovery status: improving', { exact: false }).waitFor()

    await page.screenshot({ path: 'test-results/phase7-' + width + '.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    await context.close()
    console.log(`${width} × ${height}: Phase 7 weather, monitoring check, alert dedup/ack & separated visit/recovery timeline passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
