# Chrome handed over 1,287 of 1,289 public-page resources, but turning cookies off needed a browser setting

**As of December 2026.** Byte retrieval and the isolated-world read **pass**. Cookies off **partly** passes: no plain DevTools Protocol method that was tried stops both sending and storing cookies.

A launch-time profile preference does stop both, as judged at a local test server. It also changes how some pages render.

## The experiment answers its question with one pass and one partial

| Check | Verdict | Evidence |
|---|---|---|
| Share recorded per method and case | Pass | Local test site, large bodies, ten public pages |
| Isolated-world script reads the page with page scripts off | Pass, with limits | Read all 7 local frames; `setTimeout` never fired |
| Cookies off, verified at the test server | Partly | Works by profile preference or Chrome's settings page, not by a plain protocol method |

In this page, "at load" means `Network.getResponseBody` called on `Network.loadingFinished`. "Later" is the same call after the page settled. "Content" is `Page.getResourceContent`. "Network" is `Network.loadNetworkResource` read with `IO.read`.

## The runs used Chrome 158 and Node 24 on one Mac

| Item | Value |
|---|---|
| Browser | Google Chrome 158.0.8127.89, `--headless=new`, fresh temporary profile for each launch, removed afterwards |
| Runtime | Node v24.19.0 and its built-in `WebSocket`; no dependencies |
| System | macOS 27.0.1, arm64; heavily swapping during the later runs |
| Protocol | Version 1.3, as served by that Chrome |
| Code | Branch `spike/e3-byte-retrieval`, commit `443088f`, folder `spikes/byte-retrieval/` |

```sh
cd spikes/byte-retrieval
node local.mjs                                  # writes local-results.json (OUT overrides)
node large.mjs                                  # CONFIG=durable and ONLY=97x1 narrow it
node public.mjs                                 # loads the ten public pages live
node cookies.mjs                                # CONTEXT=new repeats in a new browser context
node isolated.mjs
node report.mjs local local-results.json
node report.mjs public public-results.json
```

`make check` and `make test` passed in that worktree. The repository has no engine tests, and `check-code` is a stub.

## On the local site, no single method is enough

The site uses three origins over plain HTTP: `127.0.0.1`, `localhost` and `c.localhost`. Chrome gave four frames their own process sessions, including nested and sandboxed ones. Retrieved bytes were compared with the bytes the server sent.

| Run (scripts on, default buffers) | Cases | At load | Later | Content | Network | Any of at load, content, network |
|---|---|---|---|---|---|---|
| Main page | 46 | 43 (93%) | 43 (93%) | 30 (65%) | 38 (83%) | 46 (100%) |
| Service worker page, cookies on | 6 | 6 (100%) | 6 (100%) | 6 (100%) | 3 (50%) | 6 (100%) |
| Second page, same tab | 7 | 6 (86%) | 6 (86%) | 6 (86%) | 7 (100%) | 7 (100%) |
| Second page, new tab | 7 | 7 (100%) | 7 (100%) | 6 (86%) | 7 (100%) | 7 (100%) |
| Reload | 7 | 6 (86%) | 6 (86%) | 6 (86%) | 7 (100%) | 7 (100%) |

A case counts when the bytes match, or when only the text encoding differs. The last column picks whichever method was right, so a real driver needs the checks in the fetch order below.

With cookies off, every share above was the same. The service worker page did not run, because registration failed.

With scripts off, the main page has 38 cases. At load scored 35 (92%), content 27 (71%), network 32 (84%), and any of the three 38 (100%). Chrome never requested the classic script; it still counts as a case. The cached runs scored 5 to 6 of 7 for at load, 5 for content and 7 for network.

### Each case shows where a method fails

`yes` means matching bytes. `text` means the same characters re-encoded. `part` means only a slice. `WRONG` means different bytes. `no` means an error or nothing. This table is the run with scripts on, cookies on and default buffers.

| Case | At load | Later | Content | Network |
|---|---|---|---|---|
| Main document | yes | yes | yes | yes |
| Stylesheet | yes | yes | yes | yes |
| Imported stylesheet | yes | yes | yes | yes |
| Cross-origin stylesheet | yes | yes | yes | yes |
| Latin-1 stylesheet | text | text | text | yes |
| Gzip stylesheet | yes | yes | yes | yes |
| Classic script | yes | yes | yes | yes |
| Image referenced twice | yes | yes | yes | yes |
| Cross-origin image without CORS | yes | yes | yes | yes |
| CSS background image | yes | yes | yes | yes |
| Inline style background | yes | yes | yes | yes |
| CSS image never applied | no | no | no | yes |
| Preloaded image | yes | yes | yes | yes |
| Web font | yes | yes | no | yes |
| Cross-origin web font | yes | yes | no | yes |
| External SVG sprite | yes | yes | yes | yes |
| Image negotiated on `Accept` (`Vary`) | yes | yes | yes | WRONG |
| `no-store` image that requires a `Referer` | yes | yes | yes | no |
| `no-store` image that changes per request | yes | yes | yes | WRONG |
| The same, cross-origin | yes | yes | yes | WRONG |
| 404 response with a body (not in shares) | yes | yes | yes | no |
| Redirect, asked by first URL | yes | yes | yes | yes |
| Redirect, asked by final URL | yes | yes | no | yes |
| Two-hop redirect, first URL | yes | yes | yes | yes |
| Cross-origin redirect, first URL | yes | yes | yes | yes |
| Cross-origin redirect, final URL | yes | yes | no | yes |
| Audio answered 206 in one piece | yes | yes | no | yes |
| Audio answered 206 in 64 KiB pieces | part | part | no | yes |
| `fetch()` response | yes | yes | no | yes |
| `fetch()` with `Range`, 206 slice | part | part | no | yes |
| Worker script | yes | yes | no | yes |
| Worker `importScripts` | yes | yes | no | yes |
| Worker `fetch()` | yes | yes | no | yes |
| Worker cross-origin `fetch()` | yes | yes | no | yes |
| `blob:` URL made by script | yes | yes | yes | no |
| `blob:` URL of a fetched image | yes | yes | yes | no |
| Same-origin frame document | yes | yes | no | yes |
| Same-origin frame image | yes | yes | yes | yes |
| Cross-origin frame document | yes | yes | no | yes |
| Cross-origin frame image | yes | yes | yes | yes |
| Cross-origin frame stylesheet | yes | yes | yes | yes |
| Cross-origin frame `no-store` image | yes | yes | yes | WRONG |
| Nested frame document (A in B in A) | yes | yes | no | yes |
| Nested frame image (A in B in A) | yes | yes | yes | yes |
| Nested frame image (C in B in A) | yes | yes | yes | yes |
| Sandboxed frame image | yes | yes | yes | yes |
| Image in a frame with a strict CSP | yes | yes | yes | no |
| The same, asked through the top frame (not in shares) | yes | yes | yes | yes |
| Service worker: page document | yes | yes | yes | yes |
| Service worker: synthesized image | yes | yes | yes | WRONG |
| Service worker: synthesized stylesheet | yes | yes | yes | WRONG |
| Service worker: image from Cache API | yes | yes | yes | WRONG |
| Service worker: passed-through image | yes | yes | yes | yes |
| Service worker: image it ignores | yes | yes | yes | yes |

CSP is a content security policy. CORS is cross-origin resource sharing.

Each cached cell below reads: how Chrome served it, then at load / content / network.

| Cached resource | Second page, same tab | Second page, new tab | Reload |
|---|---|---|---|
| Stylesheet | memory: yes/yes/yes | disk: yes/yes/yes | memory: yes/yes/yes |
| CSS background image | memory: yes/yes/yes | disk: yes/yes/yes | memory: yes/yes/yes |
| Web font | memory: **no/no**/yes | disk: yes/**no**/yes | memory: **no/no**/yes |
| Image | memory: yes/yes/yes | disk: yes/yes/yes | memory: yes/yes/yes |
| `ETag` image, revalidated | 304: yes/yes/yes | 200: yes/yes/yes | 304: yes/yes/yes |
| Classic script | memory: yes/yes/yes | disk: yes/yes/yes | memory: yes/yes/yes |
| Cross-origin image | memory: yes/yes/yes | disk: yes/yes/yes | memory: yes/yes/yes |

### Network loads can silently return different bytes

`Network.loadNetworkResource` sent no `Accept` and no `Referer` header to the test server. `Network.setExtraHTTPHeaders` added neither in an extra check. It also went around the service worker.

It refused `blob:` URLs. It obeyed a frame's CSP, and the same URL succeeded through the same-origin top frame. On a dedicated worker's session it answered "Target not supported"; the page's frame worked.

With `includeCredentials: false`, a same-origin load still sent and stored cookies. A cross-origin load did not.

### Content served no fonts, and no local subframe documents

`Page.getResourceContent` returned no subframe document. It returned the main document. It found no fonts, worker resources, `fetch()` responses or final redirect URLs. On public pages it did return some subframe documents.

### Durable messages help across navigation but not on revalidation

`Network.configureDurableMessages` (1 GiB total, 512 MiB for each resource) kept 7 of 7 earlier bodies readable after navigating. The default kept 0 of 7. It also returned the Latin-1 stylesheet as raw bytes.

In the same-tab and reload runs, it returned an **empty** body for the 304-revalidated image, both at load and later. Content still returned the right bytes.

## Large bodies must be read as a stream

Each single body was tested one method per browser. Images and `fetch()` bodies behaved differently under default buffers. "Raised" means `Network.enable` with 1 GiB total and 512 MiB for each resource.

| Body size | At load, later: image | At load, later: `fetch()`, default | At load, later: `fetch()`, raised or durable | Content (images) | Network |
|---|---|---|---|---|---|
| 5, 9, 11 MiB | yes | yes | yes | yes | yes |
| 19, 21, 50, 95 MiB | yes | no, evicted | yes | yes | yes |
| 97, 150, 201 MiB | connection lost | no, evicted | connection lost | connection lost | yes |

| Many 9 MiB bodies | Images, any setting | `fetch()`, default | `fetch()`, raised | `fetch()`, durable |
|---|---|---|---|---|
| 15 | 15 | 15 | 15 | 15 |
| 30 | 30 | 15 | 30 | 30 |
| 60 | 60 | 15 | 60 | 41 at load, 38 later |

Network loads returned every body in these two tables. Chrome fetched the 150 and 201 MiB bodies from the server again. The cause of the durable shortfall at 60 bodies is unknown.

The lost connection closed with WebSocket code 1006. A separate check showed Node's built-in `WebSocket` receiving a 127 MiB message and dropping the connection at 129 MiB. Base64 turns 96 MiB into 128 MiB. `IO.read` in 4 MiB chunks avoids the limit.

## On ten public pages, at load did most of the work

Pages, loaded live without scrolling:

- `https://example.com/`
- `https://en.wikipedia.org/wiki/Web_archiving`
- `https://developer.mozilla.org/en-US/docs/Web/HTTP`
- `https://www.w3.org/TR/png-3/`
- `https://news.ycombinator.com/`
- `https://github.com/about`
- `https://www.bbc.com/news`
- `https://www.theguardian.com/international`
- `https://www.nasa.gov/`
- `https://web.dev/`

Only documents, stylesheets, images, fonts and media requested with GET were measured. Bodies stayed in memory or in the temporary profile, which was removed. Durable messages were on, with 512 MiB total and 128 MiB for each resource.

Public pages have no known server bytes. "Got" means non-empty bytes. "Same" means equal to the at-load bytes. Of 1,506 listed requests, the shares leave out 197 with no body and 20 that failed; 17 of those 20 yielded nothing by any method.

Network loads here sent credentials where the profile allowed, so these shares do not measure step 5 of the recommendation. "Any method" means non-empty bytes at load, from content, or from network with a status below 400. Network bytes may differ from those displayed.

| Run | Resources | At load: got | Later: same | Content: same | Network: same | Network: different | Any method: got |
|---|---|---|---|---|---|---|---|
| Scripts on, cookies on | 616 | 608 (99%) | 608 (99%) | 238 (39%) | 532 (86%) | 77 | 614 (100%) |
| Scripts on, cookies off | 275 | 261 (95%) | 261 (95%) | 183 (67%) | 212 (77%) | 49 | 275 (100%) |
| Scripts off, cookies off | 398 | 389 (98%) | 389 (98%) | 309 (78%) | 236 (59%) | 153 | 398 (100%) |

| Type, all runs | Resources | At load: got | Content: same | Network: same | Network: different | Any method: got |
|---|---|---|---|---|---|---|
| Document | 268 | 266 | 31 | 223 | 41 | 267 |
| Stylesheet | 161 | 161 | 152 | 159 | 2 | 161 |
| Image | 701 | 696 | 547 | 463 | 236 | 700 |
| Font | 157 | 133 | 0 | 133 | 0 | 157 |
| Media | 2 | 2 | 0 | 2 | 0 | 2 |

Trying at load, then content, then network, at load supplied 1,258 resources. Content supplied none. Network supplied 29, of which 24 were fonts. Two were still loading and got nothing.

Out-of-process frames held 394 resources, and 392 were retrieved. Network loads differed for 279 resources, mostly images. My inference is that missing `Accept` and `Referer` headers and changing responses explain much of this. That was not checked for each resource.

An earlier public run did not separate empty responses from lost bodies, and two of its loads did not settle. The tables report only the second run. In total the pages were loaded 60 times, plus the network loads.

### Cookie blocking changed how much two news pages loaded

Cells show resources retrieved out of resources measured.

| Page | Scripts on, cookies on | Scripts on, cookies off | Scripts off, cookies off |
|---|---|---|---|
| example.com | 1/1 | 1/1 | 1/1 |
| en.wikipedia.org | 19/19 | 19/19 | 22/22 |
| developer.mozilla.org | 35/35 | 35/35 | 32/32 |
| www.w3.org | 45/45 | 45/45 | 45/45 |
| news.ycombinator.com | 5/5 | 5/5 | 5/5 |
| github.com | 30/30 | 30/30 | 29/29 |
| www.bbc.com | 180/180 | 16/16 | 29/29 |
| www.theguardian.com | 222/224 | 47/47 | 122/122 |
| www.nasa.gov | 47/47 | 47/47 | 86/86 |
| web.dev | 30/30 | 30/30 | 27/27 |

An isolated-world script read every frame of every page in the second run. With cookies off, Chrome's events showed no request with a `Cookie` header, and the cookie store ended empty. Public servers cannot confirm that, so the proof is the local test below.

## Cookies off needs a launch preference, not a protocol method

Six cookies were seeded for the three local origins. The page then exercised subresources, redirects, frames, workers, a service worker, a beacon, a WebSocket, server-sent events and script-written cookies. Every server response also tried to set cookies.

| Candidate (scripts on) | Requests that carried a cookie | New cookies stored | Verdict |
|---|---|---|---|
| None (control) | 26 of 26 | 44 | Baseline |
| `Emulation.setDocumentCookieDisabled` | 26 of 26 | 42 | Fails |
| `Network.setCookieControls`, third-party restriction | 16 of 26 | 33 | Third-party only |
| `Network.setExtraHTTPHeaders` with empty `Cookie` | 26 of 26 | 44 | Fails |
| `Fetch` interception removing `Cookie` and `Set-Cookie` | 26 of 26 | 44 | Fails |
| `Browser.setPermission`, storage access denied | 26 of 26 | 44 | Fails |
| Every request fulfilled by the host through `Fetch` | 2 of 25 | 7 | Fails |
| Chrome's settings page driven through `Runtime.evaluate` | 0 of 24 | 0 | Works |
| Profile preference written before launch | 0 of 24 | 0 | Works |

With scripts off, the two working candidates also gave 0 of 15 and 0 stored. Both gave the same result inside `Target.createBrowserContext`. The search covered these candidates and the method names and cookie descriptions in Chrome's protocol listing.

`Fetch` fulfilment missed network loads and script-written cookies, and the WebSocket never reached the server. `Fetch.enable` is also missing on worker sessions.

The preference is `profile.default_content_setting_values.cookies = 2` in `Default/Preferences` of the fresh profile. The settings-page route calls the private function `chrome.send('setDefaultValueForContentType', ['cookies', 'block'])` on `chrome://settings`. It could break in any Chrome release.

### Blocking cookies also blocks page storage

Under both working candidates, `localStorage`, `sessionStorage` and Cache API calls threw `SecurityError`. IndexedDB failed with `UnknownError`. The service worker did not register.

BBC News with scripts on showed 129 characters of main text with cookies off, in both public runs. It showed about 7,500 with cookies on, and 7,450 with scripts and cookies both off. The cause was not isolated. The Guardian kept its main text but requested far fewer resources.

## With page scripts off, the isolated world reads but has no timers

`Emulation.setScriptExecutionDisabled` was applied to every page and frame session before navigation. `Page.createIsolatedWorld` then worked in all 7 frames: top, same-origin, `srcdoc`, cross-origin, sandboxed and two nested.

- **Read:** text, computed style, style rules, open shadow roots, input values, checkbox state, image size, layout boxes and export of a blank canvas the script created. Page canvas contents were not tested. The `srcdoc` frame held only a paragraph.
- **Page code:** inline scripts and inline handlers did not run. `noscript` content rendered.
- **Callbacks that fired:** promises, events, image load, mutation and intersection observers, `fetch`, fonts ready, image decode, `Blob` and `FileReader` reads, idle callbacks and message channels.
- **Never fired:** `setTimeout` in any frame, within 3 s. `requestAnimationFrame` did not fire in the deepest cross-origin frame, with scripts on or off.
- **Early listeners:** a script added with `Page.addScriptToEvaluateOnNewDocument` ran, but its `DOMContentLoaded` and `load` listeners never fired. The reason is unknown.

## Recommendation: take bytes at load, then fall back with checks

These are proposals.

1. Attach every target before it runs. Set `Network.configureDurableMessages` with explicit limits.
2. **At load:** call `Network.getResponseBody` on each finished request, only when received data is at most 64 MiB. Keep following a request whose events move to a worker session.
3. Treat these as misses: an error, a 206 status, or an empty body for any status but 204.
4. **Content:** call `Page.getResourceContent` under the same size limit. Locally it rescued the revalidated image. Its text may be re-encoded.
5. **Network:** call `Network.loadNetworkResource` from the owning frame with `includeCredentials: false` and `disableCache: false`. Read with `IO.read` in chunks of 8 MiB or less. Go straight here for large bodies.
6. On a CSP refusal, retry from a same-origin ancestor frame. Do not send `blob:` URLs here.
7. Report every network result as possibly different from what was displayed, above all for service-worker responses.
8. For a `blob:` URL that steps 2 and 4 miss, run `fetch` in an isolated world. It matched in both local `blob:` cases.
9. An external fetch stays last and flagged. It was not measured.

Do not rely on timers or early load listeners in the injected walker when page scripts are off. Drive waiting from the host.

## Recommendation: define cookies off by what the server sees

Proposed definition: **with `cookies: 'off'`, Chrome sends no `Cookie` header and stores no cookie, for any request or script.**

- For a Chrome that packmein launches, write the profile preference before launch.
- Report the loss of page storage and service workers, and say that pages may render differently.
- For a supplied endpoint, including Browser Run, raise `UNSUPPORTED_OPTION` until a route is verified there.
- Keep `isolated` (a fresh profile or context, cookies allowed) as the default. Do not call it cookies off.
- `includeCredentials: false` alone is not cookies off.

## These points were not tested

- HTTPS, HTTP/2, HTTP/3, HTTP authentication and partitioned cookies.
- Browser Run, Workers, supplied endpoints, Bun, headed Chrome, other Chrome versions, Linux and Windows.
- Shared workers, worklets, streaming media (HLS, MSE), WebRTC and WebTransport.
- Scrolling, lazy loading, settle strategies and logged-in pages.
- `Fetch.getResponseBody`, `Fetch.takeResponseBodyAsStream`, `Network.streamResourceContent` and external fetches.
- `disableCache: true` for retrieval shares.
- A service worker installed earlier and then captured with scripts off.
- Strict-CSP retries for cross-origin frames.
- The settings-page route outside a local headless Chrome, and its effect on public pages.
- Memory use of the driver.
