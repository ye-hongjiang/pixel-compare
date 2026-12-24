const {test, before, after} = require('node:test')
const assert = require('node:assert/strict')
const {readFile} = require('node:fs/promises')
const {pathToFileURL} = require('node:url')
const {chromium} = require('playwright')
const {png} = require('./fixtures.cjs')

let browser
before(async () => {
  browser = await chromium.launch({executablePath:process.env.CHROME_PATH, headless:true})
})
after(async () => browser?.close())

async function page(t) {
  const p = await browser.newPage({viewport:{width:1440,height:980}})
  t.after(() => p.close())
  p.setDefaultTimeout(6000)
  await p.context().setOffline(true)
  const errors = []
  p.on('pageerror', e => errors.push(e.message))
  t.after(() => assert.deepEqual(errors, []))
  await p.addInitScript(raw => {
    const files = raw.map((data,i) => new File([Uint8Array.from(atob(data), c => c.charCodeAt(0))],
      ['a.png','b.png','a.png'][i], {type:'image/png',lastModified:10+i}))
    window.showOpenFilePicker = async () => [0,1].map(i => ({
      kind:'file', getFile:async () => files[i],
      listen(notify) {
        if (!i) window.replace = () => { files[0] = files[2]; notify() }
        return () => {}
      }
    }))
    // Pause one decode reply, leaving the real decoder and all other messages intact.
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args)
        this.addEventListener('message', event => {
          if (!window.hold || !event.data.images) return
          event.stopImmediatePropagation()
          window.release = () => {
            window.hold = false
            this.dispatchEvent(new MessageEvent('message',{data:event.data}))
          }
        })
      }
    }
  }, [10,20,30].map(r => png('a',128,128,[r,1,2,255]).buffer.toString('base64')))
  await p.goto(pathToFileURL(require('../scripts/web-path.cjs')).href)
  return p
}

async function open(p) {
  await p.click('#NewCompare')
  await p.click('#left .empty button')
  await p.waitForSelector('#Info:enabled')
}
async function exportBlend(p) {
  await p.click('#Blend')
  const [download] = await Promise.all([p.waitForEvent('download'),p.click('#SaveDiff')])
  return readFile(await download.path())
}
async function pauseReload(p) {
  await p.focus('#left')
  await p.keyboard.press('Enter')
  await p.waitForSelector('#lock:visible')
  await p.evaluate(() => { window.hold = true; window.replace() })
  await p.waitForFunction(() => !!window.release)
}
async function clear(p) {
  await p.click('#Home')
  await p.click('#clear')
  await p.click('#box button.primary')
  assert.equal(await p.locator('#recent .entry').count(), 0)
}
async function release(p) {
  await p.evaluate(() => {
    window.release()
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  })
}

for (const action of ['Clear History','Delete']) test(`${action} survives a late reload and a later passive refresh`, async t => {
  const p = await page(t)
  await open(p)
  await pauseReload(p)
  if (action === 'Delete') {
    await p.click('#Home')
    await p.click('#recent .entry .more')
    await p.click('#menu button:text("Delete")')
    await p.click('#box button.primary')
  } else await clear(p)
  await release(p)
  assert.equal(await p.locator('#recent .entry').count(), 0)
  await p.click('#tabs button:first-child')
  await p.waitForFunction(() => document.querySelector('#leftHex').textContent === '#1E0102FF')
  await p.click('#Home')
  await p.reload()
  assert.equal(await p.locator('#recent .entry').count(), 0)
})

test('closing a tab while its reload is pending leaves the next comparison usable', async t => {
  const p = await page(t)
  await open(p)
  await pauseReload(p)
  await p.click('#CloseTab')
  await release(p)
  assert.equal(await p.locator('#tabs button span').count(), 0)
  await open(p)
  await p.focus('#left')
  await p.keyboard.press('Enter')
  await p.waitForFunction(() => document.querySelector('#leftHex').textContent === '#1E0102FF')
})

test('turning off Auto Reload during decode keeps the old pixels in both threads', async t => {
  const p = await page(t)
  await open(p)
  const before = await exportBlend(p)
  await pauseReload(p)
  await p.click('#AutoReload')
  await release(p)
  await p.waitForSelector('#Info:enabled')
  await p.click('#Range')
  await p.waitForSelector('#Info:enabled')
  await p.waitForFunction(() => document.querySelector('#leftHex').textContent === '#0A0102FF')
  assert.ok((await exportBlend(p)).equals(before), 'PNG changed after a cancelled reload')
  await p.click('#Info')
  assert.match(await p.innerText('#box'), /RGBA\(10, 1, 2, 255\)/)
})

for (const swapped of [0,1]) test(`reopening a swapped pair selects tab ${swapped+1} with duplicate sources`, async t => {
  const p = await page(t)
  await open(p)
  await open(p)
  const tabs = p.locator('#tabs button')
  await tabs.nth(swapped).click()
  await p.click('#Swap')
  await p.waitForSelector('#Info:enabled')
  await p.click('#Home')
  assert.equal(await p.locator('#recent .entry').count(), 1)
  const entry = p.locator('#recent .entry button:first-child')
  assert.match(await entry.textContent(), /b\.png.*a\.png/)
  await entry.click()
  assert.equal(await p.inputValue('#path0'), 'b.png')
  assert.equal(await p.inputValue('#path1'), 'a.png')
  assert.equal(await p.locator('#tabs button span').count(), 2)
  await tabs.nth(1-swapped).click()
  assert.equal(await p.inputValue('#path0'), 'a.png')
})
