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
    const username = 'p9_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Nine Reviewer')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    await click('Add your first farm')
    await fill('Farm name', 'Phase 9 Validation Plot')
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
    await page.getByRole('heading', { name: 'Phase 9 Validation Plot', exact: true }).waitFor()

    // Request baseline & latest scenes so field validation samples link to real analyses.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.getByText('2026-11-20', { exact: true }).waitFor()

    await fill('From date', '2026-12-10')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.getByText('2026-12-14', { exact: true }).waitFor()

    // 1) Open V01 validation panel on My Farm, check consent gating, then grant consent.
    await page.getByText('Field validation consent & trial sample', { exact: false }).click()
    assert.equal(
      await page.getByRole('button', { name: 'Record validation sample', exact: true }).isDisabled(),
      true,
      'Validation sample submission must stay disabled before farmer consent'
    )

    await Promise.all([
      page.waitForResponse(r => r.url().includes('/validation-settings') && r.request().method() === 'PATCH' && r.status() === 200),
      page.getByLabel('Farmer validation consent granted', { exact: false }).check(),
    ])
    assert.equal(await page.getByRole('button', { name: 'Record validation sample', exact: true }).isDisabled(), false)

    // 2) Record flagged_patch=confirmed_issue, typical_patch=no_issue_normal, and unknown outcome.
    const submitSample = async () => {
      await Promise.all([
        page.waitForResponse(r => r.url().includes('/validation-samples') && r.request().method() === 'POST' && r.status() === 201),
        click('Record validation sample'),
      ])
    }

    await fill('Visit date', '2026-12-16')
    await page.getByLabel('Sampled area group').selectOption('flagged_patch')
    await page.getByLabel('Ground validation outcome').selectOption('confirmed_issue')
    await submitSample()

    await page.getByLabel('Sampled area group').selectOption('typical_patch')
    await page.getByLabel('Ground validation outcome').selectOption('no_issue_normal')
    await submitSample()

    await page.getByLabel('Sampled area group').selectOption('flagged_patch')
    await page.getByLabel('Ground validation outcome').selectOption('unknown')
    await submitSample()

    await page.getByText('Field validation consent & trial sample (V01 · 3)', { exact: true }).waitFor()

    // 3) Check Profile Validation Report (prototype status, unknown exclusion & laptop RSS).
    await page.locator('#tab-profile').click()
    await page.getByRole('heading', { name: 'Field validation & prototype report (V01 / V02)', exact: true }).waitFor()
    await page.getByText('! Research prototype · claims open', { exact: true }).waitFor()
    await page.getByText('2 labeled', { exact: true }).waitFor()
    await page.getByText('1 unknown excluded', { exact: true }).waitFor()
    await page.getByText('MB RSS', { exact: false }).waitFor()
    await page.getByText('Untested claims & known limitations', { exact: true }).click()
    await page.getByText('Untested:', { exact: false }).first().waitFor()

    await page.screenshot({ path: `test-results/phase9-report-${width}.png`, fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    await context.close()
    console.log(`${width} × ${height}: Phase 9 V01 consent, sample splits, unknown exclusion & V02 resource report passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
