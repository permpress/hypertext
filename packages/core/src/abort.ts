import { PackmeinError } from './errors.ts'
import type { AbortSignalLike } from './options.ts'

export interface AbortGuard {
  /** Throws `ABORTED` once the signal has aborted. */
  check: () => void
  /** Settles like `work`, or rejects with `ABORTED` as soon as the signal aborts, so a stuck await cannot outlast it. */
  race: <T>(work: Promise<T>) => Promise<T>
  /** Removes the listener; call once, when the run ends. */
  dispose: () => void
}

function abortError(): PackmeinError {
  return new PackmeinError('ABORTED', 'the capture was aborted')
}

/** A signal comes from the caller, so a getter or method that throws is a refusal, not a crash. */
function guarded<T>(read: () => T): T {
  try {
    return read()
  } catch (cause) {
    throw new PackmeinError('INVALID_INPUT', 'the signal cannot be read', { cause })
  }
}

export function createAbortGuard(signal: AbortSignalLike | undefined): AbortGuard {
  if (signal === undefined) {
    return { check: () => {}, race: (work) => work, dispose: () => {} }
  }
  let onAbort = () => {}
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(abortError())
    guarded(() => signal.addEventListener('abort', onAbort, { once: true }))
  })
  // The race below handles this promise; without a handler of its own, an abort nobody awaits would be reported as unhandled.
  aborted.catch(() => {})

  function check(): void {
    if (guarded(() => signal?.aborted === true)) throw abortError()
  }

  return {
    check,
    race: async (work) => {
      check()
      return Promise.race([work, aborted])
    },
    dispose: () => {
      try {
        signal.removeEventListener('abort', onAbort)
      } catch {
        // The run is over; a signal that cannot drop its listener changes nothing for the caller.
      }
    },
  }
}
