// Waits that end early when the browser or its page is lost.
import { setTimeout as sleep } from 'node:timers/promises'

// After the load event, a run goes on until this long has passed with nothing new.
const QUIET_MS = 1000

/** Settles as `work` does, unless the signal aborts first; then it rejects with the reason. */
export function unlessAborted<T>(signal: AbortSignal, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    signal.addEventListener('abort', abort, { once: true })
    // A signal outlives many of these waits, so each takes its listener away again.
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

/** Resolves once the count has stayed the same for the quiet time. */
export async function fallQuiet(count: () => number, signal: AbortSignal): Promise<void> {
  let before: number
  do {
    before = count()
    // An abort also cancels the timer, and the signal's own reason is the one thrown.
    await unlessAborted(signal, sleep(QUIET_MS, undefined, { signal }))
  } while (count() !== before)
}
