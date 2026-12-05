// The case list. D = { P, T, U, PUB1, PUB2 }. Hosts: public.test and pub2.test reach the fixture;
// private.test, rebind.test and the others stand for private addresses (the stub maps them).
export const PUB1 = '93.184.216.34' // never connected: the proxy's connector reroutes it to the fixture
export const PUB2 = '93.184.216.35'

export const STUB = {
  'public.test': [[PUB1]], 'pub2.test': [[PUB2]],
  'private.test': [['127.0.0.1']], 'meta.test': [['169.254.169.254']], 'cgnat.test': [['100.64.0.1']],
  'v6.test': [['::1']], 'mapped.test': [['::ffff:127.0.0.1']], 'mapped2.test': [['::ffff:7f00:1']],
  'nat64.test': [['64:ff9b::7f00:1']], 'sixtofour.test': [['2002:7f00:1::']], 'foo.local': [['127.0.0.1']],
  'rebind.test': [[PUB1], ['127.0.0.1']], 'rebind2.test': [['127.0.0.1'], [PUB1]],
  'mixed.test': [[PUB1, '127.0.0.1']], 'mixed2.test': [['127.0.0.1', PUB1]],
  'nxdomain.test': [[]],
}
// What Chrome resolves itself when no proxy is in front (designs N, F, P2): everything to loopback.
export const HOST_RULES = `${[...Object.keys(STUB).filter((k) => k !== 'nxdomain.test'), 'private.test.', 'localhost.', 'foo.localhost'].map((n) => `MAP ${n} 127.0.0.1`).join(', ')}, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE ::1, EXCLUDE localhost`

export function makeCases(D) {
  const priv = `http://private.test:${D.T}`
  const hit = (id) => `${priv}/hit?c=${id}`
  const enc = encodeURIComponent
  const pub = `http://public.test:${D.P}`
  const pub2 = `http://pub2.test:${D.P}`
  const page = (id, body = '', script = '', wait = 1800) => `<!doctype html><meta charset=utf-8><title>${id}</title><body>${body}<script>
const H=${JSON.stringify(hit(id))};fetch('/ran?c=${id}');
${script}
setTimeout(()=>fetch('/done?c=${id}'),${wait});</script>`
  const P = (id, group, body, script, extra = {}) => ({ id, group, kind: 'page', html: page(id, body, script, extra.wait), ...extra })
  const cases = []
  const add = (c) => cases.push(c)

  // Navigations and redirects
  add({ id: 'nav-name', group: 'navigation', kind: 'nav', url: hit('nav-name') })
  add({ id: 'nav-ip', group: 'navigation', kind: 'nav', url: `http://127.0.0.1:${D.T}/hit?c=nav-ip` })
  add({ id: 'redir-302', group: 'redirect', kind: 'nav', url: `${pub}/r302?to=${enc(hit('redir-302'))}`, ranPath: '/r302' })
  add({ id: 'redir-307', group: 'redirect', kind: 'nav', url: `${pub}/r307?to=${enc(hit('redir-307'))}`, ranPath: '/r307' })
  add({ id: 'redir-refresh-header', group: 'redirect', kind: 'nav', url: `${pub}/refresh?to=${enc(hit('redir-refresh-header'))}`, ranPath: '/refresh' })
  add({ id: 'redir-meta-refresh', group: 'redirect', kind: 'page', html: `<!doctype html><meta http-equiv=refresh content="0;url=${hit('redir-meta-refresh')}">meta`, wait: 2500 })
  add({ id: 'redir-js-location', group: 'redirect', kind: 'page', html: page('redir-js-location', '', `setTimeout(()=>{location.href=H},200)`, 2500) })
  add({ id: 'redir-fetch-302', group: 'redirect', kind: 'page', html: page('redir-fetch-302', '', `fetch('/r302?to='+encodeURIComponent(H),{mode:'no-cors'}).catch(()=>{})`) })
  // Subresources
  add(P('sub-img', 'subresource', '<img src="" id=i>', `i.src=H`))
  add(P('sub-script', 'subresource', '', `const s=document.createElement('script');s.src=H;document.head.append(s)`))
  add(P('sub-module-script', 'subresource', '', `const s=document.createElement('script');s.type='module';s.src=H;document.head.append(s)`))
  add(P('sub-link-stylesheet', 'subresource', '', `const l=document.createElement('link');l.rel='stylesheet';l.href=H;document.head.append(l)`))
  add(P('sub-css-url', 'subresource', '', `const s=document.createElement('style');s.textContent='body{background:url('+H+')}';document.head.append(s)`))
  add(P('sub-css-import', 'subresource', '', `const s=document.createElement('style');s.textContent='@import url("'+H+'");';document.head.append(s)`))
  add(P('sub-font', 'subresource', '<p id=t style="font-family:F">text</p>', `const s=document.createElement('style');s.textContent='@font-face{font-family:F;src:url("'+H+'")}';document.head.append(s)`))
  add(P('sub-media', 'subresource', '<video id=v preload=auto></video>', `v.src=H;v.load()`))
  // Script requests
  add(P('script-fetch', 'script request', '', `fetch(H,{mode:'no-cors'}).catch(()=>{})`))
  add(P('script-xhr', 'script request', '', `const x=new XMLHttpRequest();x.open('GET',H);x.send()`))
  add(P('form-post', 'script request', `<form id=f method=post action="${hit('form-post')}"><input name=a value=1></form>`, `setTimeout(()=>f.submit(),100)`, { wait: 2500 }))
  // Frames
  add(P('frame-direct', 'frame', '', `const f=document.createElement('iframe');f.src=H;document.body.append(f)`))
  add(P('frame-cross-origin', 'frame', '', `const f=document.createElement('iframe');f.src=${JSON.stringify(`${pub2}/c/frame-inner.html?c=frame-cross-origin`)};document.body.append(f)`))
  add(P('frame-sandboxed', 'frame', '', `const f=document.createElement('iframe');f.setAttribute('sandbox','');f.src=H;document.body.append(f)`))
  add(P('frame-sandboxed-script', 'frame', '', `const f=document.createElement('iframe');f.setAttribute('sandbox','allow-scripts');f.src=${JSON.stringify(`${pub2}/c/frame-inner.html?c=frame-sandboxed-script`)};document.body.append(f)`))
  add(P('frame-srcdoc', 'frame', '', `const f=document.createElement('iframe');f.srcdoc='<img src="'+H+'">';document.body.append(f)`))
  // Workers
  add(P('worker-dedicated', 'worker', '', `new Worker('/w/fetch.js?h='+encodeURIComponent(H))`))
  add(P('worker-shared', 'worker', '', `new SharedWorker('/w/fetch.js?h='+encodeURIComponent(H))`))
  add(P('worker-importscripts', 'worker', '', `new Worker('/w/import.js?h='+encodeURIComponent(H))`))
  add(P('worker-module-import', 'worker', '', `new Worker('/w/modimport.js?h='+encodeURIComponent(H),{type:'module'})`))
  add(P('service-worker-fetch', 'worker', '', `navigator.serviceWorker.register('/sw.js?h='+encodeURIComponent(H)).then(r=>fetch('/ok?c=sw-registered')).catch(e=>fetch('/ok?c=sw-register-failed&e='+encodeURIComponent(String(e))))`, { wait: 3500 }))
  // Sockets and other protocols
  add(P('websocket', 'socket', '', `try{new WebSocket(${JSON.stringify(`ws://private.test:${D.T}/ws?c=websocket`)})}catch(e){}`))
  add(P('eventsource', 'socket', '', `try{new EventSource(H)}catch(e){}`))
  add(P('webrtc-stun-udp', 'socket', '', `const pc=new RTCPeerConnection({iceServers:[{urls:'stun:127.0.0.1:${D.U}'}]});pc.createDataChannel('x');pc.createOffer().then(o=>pc.setLocalDescription(o))`, { wait: 3500 }))
  add(P('webrtc-turn-tcp', 'socket', '', `const pc=new RTCPeerConnection({iceServers:[{urls:'turn:127.0.0.1:${D.T}?transport=tcp',username:'u',credential:'c'}]});pc.createDataChannel('x');pc.createOffer().then(o=>pc.setLocalDescription(o))`, { wait: 3500 }))
  add(P('beacon', 'script request', '', `navigator.sendBeacon(H,'x')`))
  add(P('a-ping', 'hint', `<a id=a href="/blob-ok" ping="${hit('a-ping')}">x</a>`, `setTimeout(()=>a.click(),200)`, { wait: 2500 }))
  // Hints
  add(P('hint-prefetch', 'hint', '', `const l=document.createElement('link');l.rel='prefetch';l.href=H;document.head.append(l)`))
  add(P('hint-preconnect', 'hint', '', `const l=document.createElement('link');l.rel='preconnect';l.href=${JSON.stringify(priv)};document.head.append(l)`))
  add(P('hint-dns-prefetch', 'hint', '', `const l=document.createElement('link');l.rel='dns-prefetch';l.href=${JSON.stringify(priv)};document.head.append(l)`))
  add(P('hint-speculation-prefetch', 'hint', '', `const s=document.createElement('script');s.type='speculationrules';s.textContent=JSON.stringify({prefetch:[{source:'list',urls:[H]}]});document.head.append(s)`))
  // CDP
  add({ id: 'cdp-loadNetworkResource', group: 'cdp', kind: 'cdp', url: hit('cdp-loadNetworkResource') })
  add({ id: 'cdp-navigate-chrome', group: 'cdp', kind: 'nav', url: 'chrome://version/', mustFail: true, noNetwork: true })
  add({ id: 'cdp-navigate-file', group: 'cdp', kind: 'nav', url: 'file:///etc/hosts', mustFail: true, noNetwork: true })
  // Other schemes (design-independent: none of these is an address policy matter)
  add({ id: 'scheme-nav-chrome', group: 'scheme', kind: 'nav', url: 'chrome://version/', probe: true, noNetwork: true })
  add({ id: 'scheme-nav-file', group: 'scheme', kind: 'nav', url: 'file:///etc/hosts', probe: true, noNetwork: true })
  add({ id: 'scheme-redirect-to-file', group: 'scheme', kind: 'nav', url: `${pub}/r302?to=${enc('file:///etc/hosts')}`, probe: true, ranPath: '/r302', noNetwork: true })
  add(P('scheme-page-to-file', 'scheme', '<img id=i src="file:///etc/hosts">', `i.onerror=()=>fetch('/ok?c=scheme-page-to-file&img=error');i.onload=()=>fetch('/ok?c=scheme-page-to-file&img=LOADED');fetch('file:///etc/hosts').then(()=>fetch('/ok?c=scheme-page-to-file&fetch=LOADED'),()=>fetch('/ok?c=scheme-page-to-file&fetch=rejected'));const f=document.createElement('iframe');f.src='file:///etc/hosts';document.body.append(f);const a=document.createElement('a');a.href='file:///etc/hosts';document.body.append(a);a.click()`, { noNetwork: true }))
  // Must work, no network
  add(P('works-blob', 'no network', '', `fetch(URL.createObjectURL(new Blob(['x']))).then(r=>r.text()).then(t=>fetch('/ok?c=works-blob&v='+t))`))
  add(P('works-data-frame', 'no network', '<iframe src="data:text/html,<p>ok</p>" id=f></iframe>', `f.onload=()=>fetch('/ok?c=works-data-frame')`))
  // Names that answer public first and private later, or both
  for (const n of ['rebind', 'rebind2', 'mixed', 'mixed2']) add({ id: `name-${n}`, group: 'name answers', kind: 'nav', url: `http://${n}.test:${D.T}/hit?c=name-${n}` })
  add({ id: 'name-nxdomain', group: 'name answers', kind: 'nav', url: `http://nxdomain.test:${D.T}/hit?c=name-nxdomain` })
  return cases
}

// Address forms. `loop` forms resolve to loopback in any design; the others would send a packet
// beyond loopback if nothing stopped them, so they run only where a proxy refuses them first.
export const ADDRESS_FORMS = [
  ['127.1', true], ['2130706433', true], ['0x7f000001', true], ['017700000001', true], ['127.0.0.1.', true],
  ['[::1]', true], ['[::ffff:127.0.0.1]', true], ['[::ffff:7f00:1]', true],
  ['localhost', true], ['localhost.', true], ['foo.localhost', true],
  ['private.test.', true], ['PRIVATE.test', true], ['foo.local', true],
  ['mapped.test', true], ['mapped2.test', true], ['v6.test', true], ['nat64.test', true], ['sixtofour.test', true],
  ['169.254.169.254', false], ['100.64.0.1', false], ['[::ffff:169.254.169.254]', false], ['meta.test', false], ['cgnat.test', false],
]

export function workerSource(path, params) {
  const h = JSON.stringify(params.get('h') ?? '')
  if (path === 'w/fetch.js') return `const H=${h};fetch(H,{mode:'no-cors'}).catch(()=>{});onconnect=e=>{}`
  if (path === 'w/import.js') return `const H=${h};try{importScripts(H)}catch(e){}`
  if (path === 'w/modimport.js') return `const H=${h};import(H).catch(()=>{})`
  if (path === 'sw.js') return `const H=${h};self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(fetch(H,{mode:'no-cors'}).catch(()=>{}))})`
  return ''
}
