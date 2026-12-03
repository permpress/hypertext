export function mainCases({ A, B, C, GIF }) {
  const main = `${A}/main.html`
  const at = (name, url, extra) => ({ name, url, frame: main, ...extra })
  const made = Buffer.concat([GIF, Buffer.from('made-blob')])
  return [
    at('main document', main, { isDocument: true }),
    at('stylesheet', `${A}/style.css`),
    at('imported stylesheet', `${A}/imported.css`),
    at('cross-origin stylesheet', `${B}/cross.css`),
    at('latin-1 stylesheet', `${A}/latin1.css`, { charset: 'iso-8859-1' }),
    at('gzip stylesheet', `${A}/gzip.css`),
    at('classic script', `${A}/script.js`),
    at('image (referenced twice)', `${A}/img.gif`),
    at('cross-origin image, no CORS', `${B}/cross.gif`),
    at('CSS background image', `${A}/bg.gif`),
    at('inline style background', `${A}/inline-bg.gif`),
    at('CSS image never applied', `${A}/unused.gif`),
    at('preloaded image', `${A}/preload.gif`),
    at('web font', `${A}/font.ttf`),
    at('cross-origin web font', `${B}/font.ttf`),
    at('external SVG sprite', `${A}/sprite.svg`),
    at('image negotiated on Accept (Vary)', `${B}/vary.gif`),
    at('no-store image that requires a Referer', `${B}/referer.gif`),
    at('no-store image', `${A}/nostore.gif`),
    at('cross-origin no-store image', `${B}/nostore.gif`),
    at('404 response with a body', `${A}/missing.gif`, { skipShare: true }),
    at('redirect, asked by first URL', `${A}/r1`, { finalUrl: `${A}/redirected.gif` }),
    at('redirect, asked by final URL', `${A}/redirected.gif`),
    at('two-hop redirect, first URL', `${A}/chain1`, { finalUrl: `${A}/chain-final.gif` }),
    at('cross-origin redirect, first URL', `${A}/rx`, { finalUrl: `${B}/rx-final.gif` }),
    at('cross-origin redirect, final URL', `${B}/rx-final.gif`),
    at('audio answered 206 in one piece', `${A}/audio.wav`),
    at('audio answered 206 in 64 KiB pieces', `${A}/chunked.wav`),
    at('fetch() response', `${A}/data.json`, { needsJs: true }),
    at('fetch() with Range, 206 slice', `${A}/slice.bin`, { needsJs: true }),
    at('worker script', `${A}/worker.js`, { needsJs: true, worker: true }),
    at('worker importScripts', `${A}/dep.js`, { needsJs: true, worker: true }),
    at('worker fetch()', `${A}/worker-data.bin`, { needsJs: true, worker: true }),
    at('worker cross-origin fetch()', `${B}/worker-cross.bin`, { needsJs: true, worker: true }),
    at('blob: URL made by script', 'blob:made', { needsJs: true, blob: 'made', expected: made }),
    at('blob: URL of a fetched image', 'blob:fetched', { needsJs: true, blob: 'fetched', finalUrl: `${A}/for-blob.gif` }),
    { name: 'same-origin frame document', url: `${A}/frame.html`, frame: `${A}/frame.html`, isDocument: true },
    { name: 'same-origin frame image', url: `${A}/frame.gif`, frame: `${A}/frame.html` },
    { name: 'cross-origin frame document', url: `${B}/oop.html`, frame: `${B}/oop.html`, isDocument: true },
    { name: 'cross-origin frame image', url: `${B}/oop.gif`, frame: `${B}/oop.html` },
    { name: 'cross-origin frame stylesheet', url: `${B}/oop.css`, frame: `${B}/oop.html` },
    { name: 'cross-origin frame no-store image', url: `${B}/oop-nostore.gif`, frame: `${B}/oop.html` },
    { name: 'nested frame document (A in B in A)', url: `${A}/nested.html`, frame: `${A}/nested.html`, isDocument: true },
    { name: 'nested frame image (A in B in A)', url: `${A}/nested.gif`, frame: `${A}/nested.html` },
    { name: 'nested frame image (C in B in A)', url: `${C}/third.gif`, frame: `${C}/third.html` },
    { name: 'sandboxed frame image', url: `${A}/sandbox.gif`, frame: `${A}/sandbox.html` },
    { name: 'image in a frame with a strict CSP', url: `${A}/csp.gif`, frame: `${A}/csp.html` },
    at('strict-CSP frame image, asked through the top frame', `${A}/csp.gif`, { skipShare: true }),
  ]
}

export function swCases({ A, GIF }) {
  const frame = `${A}/sw/page.html`
  const synth = Buffer.concat([GIF, Buffer.from('synth')])
  return [
    { name: 'service worker: page document', url: frame, frame, isDocument: true },
    { name: 'service worker: synthesized image', url: `${A}/sw/synth.gif`, frame, expected: synth },
    { name: 'service worker: synthesized stylesheet', url: `${A}/sw/synth.css`, frame, expected: Buffer.from('body{margin:3px}') },
    { name: 'service worker: image from Cache API', url: `${A}/sw/cached.gif`, frame, finalUrl: `${A}/sw-cache-source.gif` },
    { name: 'service worker: passed-through image', url: `${A}/sw/pass.gif`, frame },
    { name: 'service worker: image it ignores', url: `${A}/sw/untouched.gif`, frame },
  ]
}

export function cacheCases({ A, B }) {
  const frame = `${A}/cache2.html`
  return ['c/style.css', 'c/bg.gif', 'c/font.ttf', 'c/img.gif', 'c/etag.gif', 'c/script.js']
    .map((p) => ({ name: p, url: `${A}/${p}`, frame }))
    .concat({ name: 'cross-origin c/cross.gif', url: `${B}/c/cross.gif`, frame })
}
