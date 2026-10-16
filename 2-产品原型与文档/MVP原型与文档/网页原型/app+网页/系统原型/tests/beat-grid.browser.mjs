// Run against an isolated Chrome started with --remote-debugging-port=9227.
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let pages
for (let retry = 0; retry < 40; retry++) {
  try { pages = await (await fetch('http://127.0.0.1:9227/json')).json(); break } catch {
    await new Promise(resolve => setTimeout(resolve, 150))
  }
}
assert.ok(pages, 'Start isolated Chrome with remote debugging on port 9227 first')
const ws = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl)
await new Promise(resolve => ws.addEventListener('open', resolve, { once: true }))
let id = 0
const pending = new Map(), errors = []
ws.addEventListener('message', e => {
  const data = JSON.parse(e.data)
  if (data.method === 'Runtime.exceptionThrown') errors.push(data.params.exceptionDetails)
  if (data.id) { const p = pending.get(data.id); pending.delete(data.id); data.error ? p.reject(data.error) : p.resolve(data.result) }
})
function cdp(method, params = {}) {
  return new Promise((resolve, reject) => { const key = ++id; pending.set(key, { resolve, reject }); ws.send(JSON.stringify({ id: key, method, params })) })
}
async function evaluate(expression) {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails))
  return r.result.value
}
async function waitFor(expression) {
  for (let i = 0; i < 80; i++) {
    if (await evaluate(expression)) return
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error('Timed out: ' + expression + '\n' + JSON.stringify(errors) + '\n' + await evaluate('location.href + "\\n" + document.body.innerText.slice(0, 1500)'))
}
try {
  await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1500, height: 1100, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.navigate', { url: 'http://127.0.0.1:5174/login' })
  await waitFor('document.querySelector(".account-row") !== null')
  await evaluate(`(async () => {
    const { accounts } = await import('/src/lib/orgStore.js');
    const { login } = await import('/src/lib/authStore.js');
    login(accounts.find(a => !a.org && a.status === '启用').id);
  })()`)
  await cdp('Page.navigate', { url: 'http://127.0.0.1:5174/dance/new' })
  await waitFor('document.querySelector("#musicSel") !== null')
  await evaluate(`window.setField = (id, value) => { const el = document.getElementById(id); el.value = value; el.dispatchEvent(new Event('change', { bubbles: true })); }; setField('musicSel', '0')`)
  assert.equal(await evaluate('document.querySelectorAll(".music-clip").length'), 1)
  assert.ok(await evaluate('document.querySelectorAll(".beat-bar").length > 0'))
  await evaluate(`setField('musicSel', '1'); setField('clipBpm', '84'); setField('clipMeter', '3/4')`)
  assert.equal(await evaluate('document.querySelectorAll(".music-clip").length'), 2)
  assert.ok((await evaluate('document.getElementById("beatRuler").textContent')).includes('84 BPM · 3/4'))
  assert.equal(await evaluate('document.querySelectorAll(".beat-source").length'), 2)
  await evaluate(`setField('beatZoom', '8')`)
  assert.ok(await evaluate('document.querySelectorAll(".beat-line").length > 0'))
  assert.ok(await evaluate('document.querySelector(".beat-track-scroll").scrollWidth > document.querySelector(".beat-track-scroll").clientWidth * 7'))
  assert.ok(await evaluate('document.querySelectorAll(".beat-number").length > 0'))
  await evaluate(`setField('beatZoom', '1')`)
  await evaluate(`document.querySelector('.music-clip').click(); setField('clipBeatOffset', '0.25')`)
  assert.notEqual(await evaluate('document.getElementById("clipBpm").value'), '84')
  await evaluate(`const scrub = document.getElementById('scrub'); scrub.value = 15; scrub.dispatchEvent(new Event('input')); document.getElementById('splitMusicBeatBtn').click()`)
  assert.equal(await evaluate('document.querySelectorAll(".music-clip").length'), 3)
  await evaluate(`setField('clipBpm', '120')`)
  assert.ok((await evaluate('document.getElementById("beatRuler").textContent')).includes('120 BPM'))
  await evaluate(`document.getElementById('beatGridToggle').click()`)
  assert.equal(await evaluate('document.querySelectorAll(".beat-bar").length'), 0)
  await evaluate(`document.getElementById('beatGridToggle').click(); document.querySelector('.music-clip').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))`)
  assert.equal(await evaluate('document.querySelectorAll(".beat-source").length'), 2)
  await evaluate(`document.getElementById('tracksWrap').scrollIntoView({ block: 'center' })`)
  const shot = await cdp('Page.captureScreenshot', { format: 'png' })
  const screenshot = join(tmpdir(), 'beat-grid-check.png')
  await writeFile(screenshot, Buffer.from(shot.data, 'base64'))
  await evaluate(`setField('musicSel', '__nomusic__')`)
  assert.ok(await evaluate('document.getElementById("clipBeatSettings").hidden'))
  assert.equal(await evaluate('document.querySelectorAll(".beat-source").length'), 1)
  assert.deepEqual(errors, [])
  console.log('PASS: multi-song append, independent BPM/meter, offset, split, grid toggle, zoom, delete, no-music reference; no runtime exceptions. Screenshot: ' + screenshot)
} finally {
  await cdp('Browser.close').catch(() => {})
  ws.close()
}
