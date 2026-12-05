// The entry of INSTALL_SCRIPT. The host wraps it in a function whose two parameters are named
// PACKMEIN_MODE and PACKMEIN_HOOK, so that neither is a global the page can read.
import { type Installed, type InstallMode, install } from './install.ts'
import { type WalkOptions, walk } from './walk.ts'

declare const PACKMEIN_MODE: InstallMode
declare const PACKMEIN_HOOK: string

const MODES: readonly InstallMode[] = ['new-document', 'isolated-world', 'late']

/** Freezes what a page can reach through the hook, so that it cannot swap a saved function. */
function frozen(installed: Installed): Installed {
  for (const loss of installed.losses) Object.freeze(loss)
  Object.freeze(installed.losses)
  Object.freeze(installed.flags)
  Object.freeze(installed.saved)
  return Object.freeze(installed)
}

/** The hook carries this bundle's `walk`, which was made at document start, with the saved getters. */
function withWalk(installed: Installed): Installed {
  return {
    ...installed,
    walk: (page: Document, options?: WalkOptions) => walk(page, installed, options),
  }
}

function defineHook(): void {
  if (!MODES.includes(PACKMEIN_MODE)) throw new Error(`unknown install mode ${PACKMEIN_MODE}`)
  if (typeof PACKMEIN_HOOK !== 'string' || PACKMEIN_HOOK === '') {
    throw new Error('the hook needs a name')
  }
  if (Object.hasOwn(globalThis, PACKMEIN_HOOK)) throw new Error('the hook is already installed')
  // Not writable, not enumerable, not configurable: no assignment, `defineProperty` or `delete` works.
  Object.defineProperty(globalThis, PACKMEIN_HOOK, {
    value: frozen(withWalk(install(PACKMEIN_MODE, document))),
  })
}

defineHook()
