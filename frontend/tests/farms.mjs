import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' })
const password = 'a memorable testing passphrase'
const errors = []
try {
  for (const [width,height] of [[1366,1000],[390,844]]) {
    const context = await browser.newContext({viewport:{width,height},isMobile:width<600,hasTouch:width<600})
    // Render polygons independently of an external tile service.
    await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    await context.route('https://server.arcgisonline.com/**', route => route.abort())
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    page.on('pageerror', e => errors.push(e.stack || e.message))
    const heading = name => page.getByRole('heading', {name,exact:true}).waitFor()
    const click = name => page.getByRole('button', {name,exact:true}).click()
    const fill = (label,value) => page.getByLabel(label, {exact:true}).fill(value)
    const username = 'test_' + width + '_' + Date.now()
    await page.goto('http://127.0.0.1:5174/')
    await heading('Welcome back')
    await page.screenshot({path:'test-results/accounts-' + width + '.png',fullPage:true})
    await click('Create account')
    await fill('Your name','Test Farmer')
    await fill('Username',username)
    await fill('Password',password)
    await click('Create my account')
    await heading('Your first farm belongs here')
    await click('Add your first farm')
    await heading('A place for your farm')
    await fill('Farm name','Riverside field')
    await fill('Crop','Cotton')
    await fill('Sowing date','2026-06-15')
    for (const [lon,lat] of [[75,19],[75.001,19],[75.001,19.001],[75,19.001]]) {
      await fill('Longitude',String(lon)); await fill('Latitude',String(lat)); await click('Add corner')
    }
    await click('Calculate area')
    await page.getByText('Boundary checked', {exact:false}).waitFor()
    assert.match(await page.locator('.area-result').innerText(), /acres/)
    if (width > 600) {
      await click('Edit boundary')
      const before = await page.locator('.corner-list li').first().innerText()
      const marker = await page.locator('.corner-marker').first().boundingBox()
      await page.mouse.move(marker.x + 14, marker.y + 14)
      await page.mouse.down()
      await page.mouse.move(marker.x + 22, marker.y + 14, {steps:5})
      await page.mouse.up()
      await click('Finish editing corners')
      assert.notEqual(await page.locator('.corner-list li').first().innerText(), before)
      assert.equal(await page.getByRole('button',{name:'Save farm',exact:true}).isDisabled(),true)
      await click('Calculate area')
      await page.getByText('Boundary checked', {exact:false}).waitFor()
    }
    await page.screenshot({path:'test-results/boundary-' + width + '.png',fullPage:true})
    if (width > 600 && process.env.CHECK_MAP_TILES === '1') {
      await context.unroute('https://tile.openstreetmap.org/**')
    }
    await click('Save farm')
    await heading('Riverside field')
    if (width > 600 && process.env.CHECK_MAP_TILES === '1') {
      await page.waitForFunction(() => {
        const tiles = [...document.querySelectorAll('.leaflet-tile')]
        return tiles.length > 0 && tiles.every(image => image.complete && image.naturalWidth > 0)
      }, undefined, {timeout:15000})
      await page.screenshot({path:'test-results/map-live-1366.png',fullPage:true})
      console.log('All visible live OpenStreetMap tiles loaded')
      await context.route('https://tile.openstreetmap.org/**', route => route.abort())
    }
    assert.equal(await page.locator('.seasons h3').innerText(),'Cotton')
    const farmsResponse = await context.request.get('http://127.0.0.1:5174/api/farms')
    const firstId = (await farmsResponse.json()).items[0].id
    await click('Add season')
    await fill('Crop','Wheat')
    await fill('Sowing date','2026-11-15')
    await click('Save season')
    await page.getByRole('heading',{name:'Wheat',exact:true}).waitFor()
    await click('Edit boundary')
    await click('Clear outline')
    // Create a self-crossing outline and verify the real server rejects it.
    for (const [lon,lat] of [[75,19],[75.002,19.002],[75,19.002],[75.002,19]]) {
      await fill('Longitude',String(lon)); await fill('Latitude',String(lat)); await click('Add corner')
    }
    await click('Calculate area')
    await page.getByRole('alert').filter({hasText:'Edges must not cross'}).waitFor()
    assert.equal(await page.getByRole('button',{name:'Save boundary',exact:true}).isDisabled(),true)
    await click('Clear outline')
    for (const [lon,lat] of [[75,19],[75.002,19],[75.002,19.002],[75,19.002]]) {
      await fill('Longitude',String(lon)); await fill('Latitude',String(lat)); await click('Add corner')
    }
    await click('Calculate area')
    await page.getByText('Boundary checked', {exact:false}).waitFor()
    await click('Save boundary')
    await heading('Riverside field')
    await page.getByLabel('Boundary history').selectOption('1')
    await page.getByText('Viewing an earlier boundary.', {exact:false}).waitFor()
    await page.getByLabel('Boundary history').selectOption('2')
    await page.screenshot({path:'test-results/farm-detail-' + width + '.png',fullPage:true})
    await click('All farms')
    await click('Add farm')
    await fill('Farm name','North field')
    await fill('Crop','Maize')
    await fill('Sowing date','2026-07-01')
    // Exercise actual mouse/touch map entry, independent of coordinate entry.
    await page.locator('.map-canvas').scrollIntoViewIfNeeded()
    for (let i=0; i<9; i++) await page.locator('.leaflet-control-zoom-in').click()
    await click('Add farm corners')
    await page.locator('.map-canvas').scrollIntoViewIfNeeded()
    const box = await page.locator('.map-canvas').boundingBox()
    for (const [rx,ry] of [[.3,.3],[.65,.3],[.65,.65],[.3,.65]]) {
      if (width<600) await page.touchscreen.tap(box.x+box.width*rx,box.y+box.height*ry)
      else await page.mouse.click(box.x+box.width*rx,box.y+box.height*ry)
    }
    assert.equal(await page.locator('.corner-list li').count(),4)
    await click('Finish drawing')
    await click('Calculate area')
    await page.getByText('Boundary checked', {exact:false}).waitFor()
    await click('Save farm')
    await heading('North field')
    await page.reload()
    await heading('My farms')
    await page.locator('.farm-card').nth(1).waitFor()
    assert.equal(await page.locator('.farm-card').count(),2)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await page.screenshot({path:'test-results/farms-' + width + '.png',fullPage:true})
    await click('Sign out')
    await heading('Welcome back')
    await fill('Username',username); await fill('Password',password)
    await click('Sign in to my farms')
    await heading('My farms')
    await page.locator('.farm-card').nth(1).waitFor()
    assert.equal(await page.locator('.farm-card').count(),2)
    // A second independent browser session cannot read the first farmer's records.
    const other = await browser.newContext({viewport:{width,height}})
    const second = await other.newPage()
    await second.goto('http://127.0.0.1:5174/')
    await second.getByRole('button',{name:'Create account',exact:true}).click()
    await second.getByLabel('Your name').fill('Other Farmer')
    await second.getByLabel('Username').fill(username + '_b')
    await second.getByLabel('Password',{exact:true}).fill(password)
    await second.getByRole('button',{name:'Create my account',exact:true}).click()
    await second.getByRole('heading',{name:'Your first farm belongs here'}).waitFor()
    const forbidden = await other.request.get('http://127.0.0.1:5174/api/farms/' + firstId)
    assert.equal(forbidden.status(),404)
    await other.close()
    await context.close()
    console.log(width + ' × ' + height + ': registration, two farms, reload, login, area, map input, validation, versions, seasons and isolation passed')
  }
  assert.deepEqual(errors,[])
} finally { await browser.close() }
