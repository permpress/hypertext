import * as W from './walkers.mjs'

const functions = [W.capture, W.walkWith, W.walkWithCall, W.frameWalk, W.auditedLate, W.naiveWalk, W.earlyHook]
export const LIBRARY = functions.map((f) => f.toString()).join('\n')
export const HOOK_NAME = '__pm_e10_hook'

/** Source of an expression that runs the named walker in a page and returns plain data. */
export const run = (call) => `(() => { ${LIBRARY}
 return ${call} })()`
export const lateA = run('walkWith(capture(window), document)')
export const lateAVerify = run('walkWith(capture(window), document, true)')
export const lateB = run('frameWalk(undefined, false)')
export const lateBIndex = run('frameWalk(undefined, true)')
export const lateC = run('auditedLate()')
export const naive = run('naiveWalk()')
export const earlyInstall = `(() => { ${LIBRARY}\n earlyHook(${JSON.stringify(HOOK_NAME)}, ${!process.env.E10_NOFREEZE}) })()`
const viaHook = (m) => `window[${JSON.stringify(HOOK_NAME)}].${m}()`
export const earlyA = viaHook('a')
export const earlyACall = viaHook('aCall')
export const earlyB = viaHook('b')
