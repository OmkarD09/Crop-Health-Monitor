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
    const username = 'p3_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Three Tester')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 3 Field')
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
    await page.getByRole('heading', { name: 'Phase 3 Field', exact: true }).waitFor()

    // 1) Request usable Sentinel-2 observation (ready/partial).
    await fill('From date', '2026-12-01')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')

    await page.getByText('ACQUISITION DATE', { exact: true }).waitFor()
    await page.getByText('2026-12-14', { exact: true }).waitFor()
    await page.getByText('USABLE COVERAGE', { exact: true }).waitFor()

    // Verify Compare slider keyboard control & Visible / Inspect switching.
    const slider = page.getByRole('slider', { name: 'Natural colour versus greenness divider' })
    await slider.waitFor()
    const beforeVal = Number(await slider.getAttribute('aria-valuenow'))
    await slider.focus()
    await page.keyboard.press('ArrowRight')
    const afterVal = Number(await slider.getAttribute('aria-valuenow'))
    assert.ok(afterVal > beforeVal)

    await click('Visible')
    assert.equal(await page.getByRole('button', { name: 'Visible', exact: true }).getAttribute('aria-pressed'), 'true')
    await click('Inspect')
    assert.equal(await page.getByRole('button', { name: 'Inspect', exact: true }).getAttribute('aria-pressed'), 'true')
    await click('Lowest greenness')
    await page.locator('.sat-spot-card').waitFor()

    await page.screenshot({ path: 'test-results/phase3-compare-' + width + '.png', fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    // Capture analysis ID for cross-account isolation check.
    const farmsList = await (await context.request.get('http://127.0.0.1:5174/api/farms')).json()
    const farmId = farmsList.items[0].id
    const analysesList = await (await context.request.get(`http://127.0.0.1:5174/api/farms/${farmId}/analyses`)).json()
    const analysisId = analysesList[0].id

    // 2) Request all-cloudy window -> honest no_data state.
    await fill('From date', '2026-11-01')
    await fill('To date', '2026-11-15')
    await click('Get satellite image')
    await page.getByText('No clear observation available', { exact: false }).waitFor()

    // 3) Request provider outage window -> failed state + Retry button.
    await fill('From date', '2026-10-01')
    await fill('To date', '2026-10-15')
    await click('Get satellite image')
    await page.getByText('Satellite retrieval failed', { exact: false }).waitFor()
    await page.getByRole('button', { name: 'Try again', exact: true }).waitFor()

    // 4) Cross-account isolation on analysis & protected PNG layer.
    const other = await browser.newContext({ viewport: { width, height } })
    const second = await other.newPage()
    await second.goto('http://127.0.0.1:5174/')
    await second.getByRole('button', { name: 'Create account', exact: true }).click()
    await second.getByLabel('Your name').fill('Other Farmer')
    await second.getByLabel('Username').fill(username + '_other')
    await second.getByLabel('Password', { exact: true }).fill(password)
    await second.getByRole('button', { name: 'Create my account', exact: true }).click()
    await second.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    assert.equal((await other.request.get(`http://127.0.0.1:5174/api/analyses/${analysisId}`)).status(), 404)
    assert.equal((await other.request.get(`http://127.0.0.1:5174/api/analyses/${analysisId}/layers/ndvi.png`)).status(), 404)
    assert.equal((await other.request.get(`http://127.0.0.1:5174/api/analyses/${analysisId}/grid`)).status(), 404)

    await other.close()
    await context.close()
    console.log(`${width} × ${height}: Phase 3 satellite search, compare, inspect, no_data, failure & isolation passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
