import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { connect } from '../src/chrome.ts'
import { assertFound, leavesNothingBehind, page, scratchPages } from './offline-helpers.ts'

const { check } = scratchPages()

/** Stands in for a browser process, so that a test can write what it answers. */
function fakeBrowser() {
  const commands = new PassThrough()
  const answers = new PassThrough()
  const browser = Object.assign(new EventEmitter(), {
    stdio: [null, null, null, commands, answers],
  })
  return { browser: browser as unknown as ChildProcess, answers }
}

for (const message of ['not JSON', 'null']) {
  test(`an answer that is ${message} fails the commands that wait`, async () => {
    const { browser, answers } = fakeBrowser()
    const devTools = connect(browser)
    const rejected = assert.rejects(devTools.send('Browser.getVersion'), /cannot be read/)
    answers.write(`${message}\0`)
    await rejected
    await assert.rejects(devTools.send('Browser.getVersion'), /cannot be read/)
  })
}

test('a listener that throws fails the commands with its own error', async () => {
  const { browser, answers } = fakeBrowser()
  const devTools = connect(browser)
  devTools.listen(() => {
    throw new Error('the listener broke')
  })
  const rejected = assert.rejects(
    devTools.send('Browser.getVersion'),
    /could not handle a message from Chrome: Error: the listener broke/,
  )
  answers.write(`${JSON.stringify({ method: 'Page.loadEventFired', params: {} })}\0`)
  await rejected
})

test('a browser that exits fails the commands that wait, though its pipes stay open', {
  timeout: 5000,
}, async () => {
  const { browser } = fakeBrowser()
  const devTools = connect(browser)
  const rejected = assert.rejects(devTools.send('Browser.getVersion'), /Chrome exited early/)
  // A real process says "close" only once its pipes have ended, which this one never does.
  browser.emit('exit', null, 'SIGKILL')
  await rejected
})

// The one test that starts Chrome under Bun too: its spawning, pipes and clean up differ from Node's.
test('a started browser reports a page and leaves nothing', { timeout: 120_000 }, async () => {
  const html = page('<script>1</script><img src="http://smoke.invalid/a.png">', '')
  await leavesNothingBehind(async (tempRoot) => {
    const found = await check(html, { tempRoot })
    assertFound(found, 'browser script', 'a script from')
    assertFound(found, 'sinkhole', 'smoke.invalid:80')
  })
})
