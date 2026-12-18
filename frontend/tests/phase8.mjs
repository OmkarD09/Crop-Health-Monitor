import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []

async function assertMinTouchTargets(page) {
  const small = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.farm-app button, .farm-app [role="tab"], .farm-app select, .farm-app .profile-link-btn')]
    const bad = []
    for (const el of els) {
      const style = window.getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const rect = el.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) continue
      if (el.classList.contains('leaflet-control-zoom-in') || el.classList.contains('leaflet-control-zoom-out')) continue
      if (rect.height < 43.5) {
        bad.push({ text: el.textContent?.trim().slice(0, 30), h: Math.round(rect.height), cls: el.className })
      }
    }
    return bad
  })
  assert.deepEqual(small, [], `Interactive buttons/tabs must be >= 44px high: ${JSON.stringify(small)}`)
}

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
    const username = 'p8_' + width + '_' + Date.now()

    await page.goto('http://127.0.0.1:5174/')
    await click('Create account')
    await fill('Your name', 'Phase Eight Farmer')
    await fill('Username', username)
    await fill('Password', password)
    await click('Create my account')
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()

    // 1) Check all 5 tabs render and support WAI-ARIA keyboard navigation when empty.
    for (const label of ['Home', 'My Farm', 'Alerts', 'Ask AI', 'Profile']) {
      await page.getByRole('tab', { name: label, exact: true }).waitFor()
    }
    await page.locator('#tab-home').focus()
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('#tab-my-farm').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('#tab-alerts').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('#tab-ask-ai').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('ArrowRight')
    assert.equal(await page.locator('#tab-profile').getAttribute('aria-selected'), 'true')
    await page.keyboard.press('Home')
    assert.equal(await page.locator('#tab-home').getAttribute('aria-selected'), 'true')

    // Explicit empty states on Alerts & Ask AI when 0 farms exist.
    await page.locator('#tab-alerts').click()
    await page.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()
    await page.locator('#tab-home').click()

    // 2) Add first farm -> lands cleanly in My Farm.
    await click('Add your first farm')
    await fill('Farm name', 'Phase 8 Cotton')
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
    await page.getByRole('heading', { name: 'Phase 8 Cotton', exact: true }).waitFor()

    // Ask AI before fetching imagery -> honest empty state.
    await page.locator('#tab-ask-ai').click()
    await page.getByText('No measured field image available yet', { exact: true }).waitFor()
    await page.locator('#tab-my-farm').click()

    // 3) Fetch November baseline scene -> Home must show explicit dated stale observation warning.
    await fill('From date', '2026-11-15')
    await fill('To date', '2026-11-25')
    await click('Get satellite image')
    await page.getByText('2026-11-20', { exact: true }).waitFor()

    await page.locator('#tab-home').click()
    await page.getByText('Observation notice:', { exact: false }).waitFor()
    await page.getByText('2026-11-20', { exact: false }).first().waitFor()

    // 4) Fetch December latest scene with drop -> priority patch appears on Home!
    await page.locator('#tab-my-farm').click()
    await fill('From date', '2026-12-10')
    await fill('To date', '2026-12-18')
    await click('Get satellite image')
    await page.getByText('2026-12-14', { exact: true }).waitFor()

    // Color-independent zone symbol checks on My Farm.
    await page.locator('.zone-dot').first().waitFor()
    const dotSymbol = (await page.locator('.zone-dot').first().innerText()).trim()
    assert.ok(dotSymbol.length >= 1, 'Priority patch dot must render non-color symbol')

    // Go to Home -> check priority card (<10s overview without index jargon) + Read aloud transcript fallback.
    await page.locator('#tab-home').click()
    await page.getByRole('heading', { name: 'Today’s field summary', exact: true }).waitFor()
    await page.getByText('Check first #1', { exact: false }).waitFor()
    await page.getByText('2026-12-14', { exact: false }).first().waitFor()
    const priorityCardText = await page.locator('.home-priority-card').innerText()
    assert.ok(!priorityCardText.includes('NDVI'), 'Home priority summary must not require NDVI index names')

    await click('Read aloud')
    await page.getByText('Readable voice summary (always available without audio)', { exact: true }).waitFor()
    await assertMinTouchTargets(page)
    await page.screenshot({ path: `test-results/phase8-home-en-${width}.png`, fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    // 5) Check Ask AI tab example chip + voice graceful fallback.
    await page.locator('#tab-ask-ai').click()
    await page.getByRole('button', { name: 'Speak question', exact: true }).click()
    await page.getByText('Voice input is unavailable in this browser', { exact: false }).waitFor()
    await page.getByRole('button', { name: 'Explain measurements', exact: true }).click()
    await page.locator('.ai-answer-text').getByText('2026-12-14', { exact: false }).waitFor()

    // 6) Profile -> switch to Marathi + Large Text, verify persistence across page reload.
    await page.locator('#tab-profile').click()
    await page.getByRole('heading', { name: 'Farmer profile and preferences', exact: true }).waitFor()
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/auth/preferences') && r.request().method() === 'PATCH' && r.status() === 200),
      page.getByRole('button', { name: 'मराठी', exact: true }).click(),
    ])
    await page.waitForFunction(() => document.documentElement.lang === 'mr')
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/auth/preferences') && r.request().method() === 'PATCH' && r.status() === 200),
      page.locator('.profile-toggle-row input[type="checkbox"]').first().check(),
    ])
    await page.locator('.farm-app.large-text').waitFor()

    // Verify Marathi Alerts preserves date, area & uncertainty.
    await page.locator('#tab-alerts').click()
    await page.getByText('2026-12-14', { exact: false }).first().waitFor()
    await page.getByText('एकर', { exact: false }).first().waitFor()
    await page.getByText('खात्री', { exact: false }).first().waitFor()
    await assertMinTouchTargets(page)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    // Reload browser -> Marathi & Large Text must persist from PostgreSQL with real priority patch hydrated.
    await page.reload()
    await page.waitForFunction(() => document.documentElement.lang === 'mr')
    await page.locator('.farm-app.large-text').waitFor()
    await page.locator('.home-priority-badge.tone-high').waitFor()
    await page.screenshot({ path: `test-results/phase8-home-mr-${width}.png`, fullPage: true })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    // Switch to Hindi in Profile -> check Hindi Alerts preserves date, area & uncertainty.
    await page.locator('#tab-profile').click()
    await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/auth/preferences') && r.request().method() === 'PATCH' && r.status() === 200),
      page.getByRole('button', { name: 'हिन्दी', exact: true }).click(),
    ])
    await page.waitForFunction(() => document.documentElement.lang === 'hi')
    await page.locator('#tab-alerts').click()
    await page.getByText('2026-12-14', { exact: false }).first().waitFor()
    await page.getByText('एकड़', { exact: false }).first().waitFor()
    await page.getByText('पुष्टि', { exact: false }).first().waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))

    // 7) Cross-account isolation on localized timeline.
    const farmsList = await (await context.request.get('http://127.0.0.1:5174/api/farms')).json()
    const farmId = farmsList.items[0].id
    const other = await browser.newContext({ viewport: { width, height } })
    const second = await other.newPage()
    await second.goto('http://127.0.0.1:5174/')
    await second.getByRole('button', { name: 'Create account', exact: true }).click()
    await second.getByLabel('Your name').fill('Other User')
    await second.getByLabel('Username').fill(username + '_b')
    await second.getByLabel('Password', { exact: true }).fill(password)
    await second.getByRole('button', { name: 'Create my account', exact: true }).click()
    await second.getByRole('heading', { name: 'Your first farm belongs here', exact: true }).waitFor()
    assert.equal((await other.request.get(`http://127.0.0.1:5174/api/farms/${farmId}/timeline?lang=hi`)).status(), 404)

    await other.close()
    await context.close()
    console.log(`${width} × ${height}: Phase 8 5-tab UX, keyboard nav, touch targets, EN/MR/HI persistence & voice fallback passed`)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
