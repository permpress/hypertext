import assert from 'node:assert/strict'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { connect } from '../src/chrome.ts'

/** Stands in for a browser process, so that a test can write what it answers. */
function fakeBrowser() {
  const commands = new PassThrough()
  const answers = new PassThrough()
  const process = Object.assign(new EventEmitter(), {
    stdio: [null, null, null, commands, answers],
  })
  return { process: process as unknown as ChildProcess, answers }
}

for (const message of ['not JSON', 'null']) {
  test(`an answer that is ${message} fails the commands that wait`, async () => {
    const { process, answers } = fakeBrowser()
    const devTools = connect(process)
    const rejected = assert.rejects(devTools.send('Browser.getVersion'), /cannot be read/)
    answers.write(`${message}\0`)
    await rejected
    await assert.rejects(devTools.send('Browser.getVersion'), /cannot be read/)
  })
}

test('a browser that exits fails the commands that wait, though its pipes stay open', {
  timeout: 5000,
}, async () => {
  const { process } = fakeBrowser()
  const devTools = connect(process)
  const rejected = assert.rejects(devTools.send('Browser.getVersion'), /Chrome exited early/)
  // A real process says "close" only once its pipes have ended, which this one never does.
  process.emit('exit', null, 'SIGKILL')
  await rejected
})
