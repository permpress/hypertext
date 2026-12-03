# Saved files render offline in three engines, but the meta policy alone does not stop every network attempt

As of December 2026. **Verdict: partly passed.** The output form renders from `file://` in Chromium, Firefox and WebKit. The hand-written correct file made no connection to a local sinkhole. The proposed policy does not stop all network activity, so the packer and harness need the rules below.

## Each engine passes rendering and only partly passes the network condition

| Question | Chromium | Firefox | WebKit |
|---|---|---|---|
| Fonts, `srcdoc` frames and declarative shadow roots render | Pass, with fonts hoisted | Pass, with fonts hoisted | Pass, with fonts hoisted |
| Correct file without links: zero connections to the sinkhole | Pass | Pass | Pass |
| Zero network activity once ordinary links are present | Pass for lookups | **Fail** without an extra tag | Not tested |
| Proposed policy blocks remote loads | Partly | Partly | Partly |
| Policy-blocked remote image counted as an attempt | Pass | Pass | Pass |
| Remote reference in a sandboxed frame detected | Pass | Pass | Pass |
| `preconnect` and `dns-prefetch` visible to some detector | Pass | Pass | Partly: `dns-prefetch` by static scan only |

## The correct file passed 25 of 26 render probes in every engine

Probes sampled one pixel each at fixed positions. DOM reads showed font load status, text widths, image sizes, shadow root modes and audio readiness. Screenshots from the three engines were viewed and match the probes.

| Check | Chromium | Firefox | WebKit |
|---|---|---|---|
| `data:` fonts: TTF, WOFF, WOFF2, and one from a `data:` stylesheet | Pass | Pass | Pass |
| Inline style, `data:` stylesheet link, `data:` `@import` | Pass | Pass | Pass |
| `data:` images, SVG image, background, video poster, audio; local SVG `<use>` | Pass | Pass | Pass |
| Declarative shadow roots: open, closed, nested, slotted child | Pass | Pass | Pass |
| `srcdoc` frame with `sandbox=""` and own policy: font, image, shadow root, nested frame | Pass | Pass | Pass |
| `srcdoc` frame with `sandbox=""` and no own policy | Pass | Pass | Pass |
| `@font-face` declared only inside a shadow root | **Fail** | **Fail** | **Fail** |
| Document-level `@font-face` used inside a shadow root | Pass | Pass | Pass |
| Sinkhole connections after load, hover, scroll, resize, print and dark mode | 0 | 0 | 0 |
| Same probes with the browser's offline switch on | 25 of 26 | 25 of 26 | 25 of 26 |

The shadow-only font also failed with no policy at all. The static scan found no remote reference in the correct file. That file contained no outbound links, which matters for Firefox (see the lookup table).

## The meta policy blocks scripts and most loads, with gaps

The tested policy was:

```
default-src 'none'; img-src data:; media-src data:; font-src data:;
style-src 'unsafe-inline' data:; frame-src 'self' data:; base-uri 'none'; form-action 'none'
```

| Behaviour on `file://` | Chromium | Firefox | WebKit |
|---|---|---|---|
| Inline script, event handler, `data:` script, `javascript:` link blocked | Yes | Yes | Yes |
| Removing `font-src`, `img-src` or `'unsafe-inline'` blocks that content | Yes | Yes | Yes |
| Permissive child policy cannot load a remote image the parent forbids | Yes | Yes | Yes |
| Stricter child policy blocks a `data:` image the parent allows | Yes | Yes | Yes |
| `srcdoc` frame renders with `frame-src` removed or `'none'` | Yes | Yes | Yes |
| Remote `<img srcset>` and `<picture><source srcset>` blocked | Yes | **No: HTTP GET sent** | Yes |
| Sibling local image blocked | Yes | **No, even with `img-src 'none'`** | Yes |
| Sibling local frame blocked with `frame-src 'self' data:` | **No** | **No** | **No** |
| Sibling local frame blocked with `frame-src data:` | Yes | **No** | Yes |
| Blocked remote iframe opens no connection | **No: TCP opened** | Yes | Yes |
| Blocked form submit (clicked) opens no connection | **No: TCP opened** | Yes | Yes |
| `preconnect` blocked | **No** | **No** (see lookups) | **No** |
| Top-level meta refresh blocked | **No** | **No** | **No** |
| Clicked link blocked | No | No | No |
| Reference placed before the policy tag blocked | **No** | **No** | **No** |

A meta refresh inside a `sandbox=""` frame did nothing in any engine, with or without a policy. Scripts in a `sandbox=""` frame also did not run without a policy.

A one-off probe, not in the committed code, also saw Firefox send the `srcset` request from a shadow template. It saw no request from a `srcset` inside a sandboxed `srcdoc` frame. The cause was not investigated.

### Bare fragment links break inside `srcdoc` frames

| Link inside a sandboxed `srcdoc` frame | Chromium | Firefox | WebKit |
|---|---|---|---|
| `href="#t"` | No scroll | No scroll | **Loads the parent file into the frame** |
| `href="about:srcdoc#t"` | Scrolls | Scrolls | Scrolls |

A bare `#t` link in the top document scrolled in all three.

## Name lookups escape the policy, and Firefox looks up plain links

These runs used no proxy and read each browser's own network log. "Lookup" means the resolver log named the planted host. Results were the same with and without the policy, in the top document and in a sandboxed frame.

| Markup, never clicked | Chromium | Firefox, Playwright defaults | Firefox, prefetch settings forced on |
|---|---|---|---|
| `rel=dns-prefetch` | Lookup | Lookup | Lookup |
| `rel=preconnect` | Lookup | None | Lookup |
| Plain `<a href>`, http or https | None | **Lookup** | **Lookup** |
| Plain link with `x-dns-prefetch-control: off` | None | None | None |
| `dns-prefetch` with that tag | Lookup | None | None |
| `preconnect` with that tag | Lookup | None | Lookup |

The tag is `<meta http-equiv="x-dns-prefetch-control" content="off">`. In the frame runs it was in both the parent and the child. A remote image behind the policy caused no lookup in either engine; without the policy it did. WebKit lookups were not observed.

Behind the SOCKS sinkhole, `preconnect` opened a TCP connection in Chromium and WebKit, with no request event. Firefox opened none there. `dns-prefetch` never reached the sinkhole in any engine.

## A static scan caught every planted resource reference; no runtime signal did

The leak run used 39 cases and 90 page variants per browser configuration, with and without the policy. Frame cases added parent-only and child-only policies. The static scan flagged every planted reference except the clicked plain link, which it ignores by design.

| Runtime signal | Chromium | Firefox | WebKit |
|---|---|---|---|
| Console message for a policy-blocked reference | Most cases | Most cases | Most cases |
| `securitypolicyviolation` listener, top document | Yes, most cases | Yes, most cases | Yes, most cases |
| Same listener, sandboxed frame | None | Yes | None |
| Playwright request event for a blocked reference | Most top-document cases; one frame variant | None, except `srcset` that leaked | None |
| Playwright request event for a leaked sandboxed-frame load | **Missed** | Seen | Seen, except `preconnect` |

Behind the policy, these planted references gave no runtime signal in the proxy runs:

- **Chromium:** `dns-prefetch` (the network log sees it) and the refresh in a sandboxed frame (never performed).
- **Firefox:** `preload`, `modulepreload`, `prefetch`, manifest, link `ping`, `preconnect`, `dns-prefetch`, and the sandboxed-frame refresh.
- **WebKit:** `dns-prefetch`, icon, `prefetch`, and the sandboxed-frame refresh.

Without a policy, Firefox `prefetch`, manifest, `ping` and `preconnect` also never reached the sinkhole. WebKit icon and `prefetch` did not either. Firefox `preload` and `modulepreload` did connect without a policy, but were blocked silently with it.

A Playwright route handler ran on eight of the cases. It saw no `preconnect` in any engine and missed the sandboxed-frame image in Chromium. It also missed images that Firefox had upgraded to HTTPS.

### Both required edge cases are detected, with the right detectors

- **A remote reference blocked by the policy counts as an attempt:** console messages and the static scan caught a blocked remote image in all three engines. Request events alone would miss it in Firefox and WebKit.
- **A sandboxed frame with its own remote reference is detected:** the static scan caught it everywhere. Blocked loads logged to the console. Unblocked image loads reached the sinkhole.

## Attaching to every Chromium frame target was not enough

This run drove Chromium over raw DevTools protocol, with frame cases in all four policy variants.

| Mode | Blocked frame references | Network events for frame loads |
|---|---|---|
| Page target only | No policy issues reported | None |
| Auto-attach, flat, wait for debugger on start | Policy issues reported | **Incomplete:** none for frame images |
| `--disable-features=IsolateSandboxedIframes` | Policy issues reported | Seen in the page session |

In the second mode, no frame target arrived paused. We infer that its loads started before network events were enabled. A CSS background request was seen in some variants, and an earlier run also saw one without a policy. Treat that as timing-dependent.

## The harness has to allow for browser settings

- Playwright's Firefox sets the speculative connection limit to 0, turns HTTPS-first off and relaxes file-origin checks. A second configuration set the speculative connection limit to 6, turned HTTPS-first and strict file-origin checks on, and enabled prefetch. The proxy-run results showed the same pattern in both.
- Firefox upgraded remote images, media and CSS images to HTTPS. A sinkhole must record TLS connections; the first version of ours waited for plain HTTP and page loads timed out.
- Chromium launched directly, without Playwright, still contacted `clients2.google.com` and `www.google.com` through the sinkhole. The harness must separate browser traffic from page traffic.

## Keep the output form and tighten the rules (opinion)

Keep the output form: one HTML file, `data:` resources, declarative shadow roots and sandboxed `srcdoc` frames. Change these rules:

1. Add the `x-dns-prefetch-control: off` tag to every document and frame.
2. Remove every resource hint, meta refresh, `base`, `ping`, and every non-`data:` `srcset` or `imagesrcset`. The policy cannot be relied on for these.
3. Make the verifier reject any reference that is not `data:`, a fragment or `about:srcdoc#id`, relative and `file:` ones included. Allow ordinary link addresses.
4. Hoist every `@font-face` out of shadow roots to its document.
5. Rewrite fragment links inside frames to `about:srcdoc#id`.
6. Consider `frame-src 'none'`. A single `srcdoc` frame rendered under it; nested frames and fragment links under it need a test. Firefox still loaded a sibling file in a one-off probe.
7. In the harness, treat the static scan as the main gate. Add a sinkhole that sees bare TCP and TLS, console policy messages, and browser resolver logs.
8. In the plan's harness rule, replace "attaches to every frame target" with a tested method. Disabling sandboxed-frame isolation worked here; with auto-attach, no frame arrived paused and network events were incomplete.
9. Run Firefox with speculative connections restored.

## These versions and commands produced the results

| Item | Version |
|---|---|
| Machine | macOS 27.0.1, arm64 |
| Node, pnpm | 24.19.0, 11.20.0 |
| Playwright (Apache-2.0) | 1.65.2 |
| Chromium (Chrome for Testing, new headless) | 159.0.8154.6 |
| Firefox (Playwright build) | 159.0 |
| WebKit (Playwright build 2388) | 27.2 |
| `parse5`, `css-tree`, `pngjs` (MIT) | 8.0.1, 3.2.1, 7.0.0 |

The code is on branch `spike/e1-offline-output`, commit `fdcc004`, never to be merged. The test font is generated by that code, so no third-party font is involved. Each browser launch used a new temporary profile directory. No user profile was used.

```sh
cd spikes/offline-output
pnpm install --ignore-workspace
export PLAYWRIGHT_BROWSERS_PATH=<throwaway directory>
npx playwright install --no-shell chromium firefox webkit
node run-render.mjs
node run-leaks.mjs
E1_CASES=img,srcset,iframe,preconnect,prefetch,link-ping,frame-img,frame-preconnect node run-leaks.mjs --route
node run-csp.mjs
node run-cdp.mjs
node run-dns.mjs
```

Proxy runs sent browser traffic to the local sinkhole. The lookup runs used the system resolver, so random `*.sinkhole.test` names were queried for real.

## Several things were not tested

- Release builds of Safari, Chrome, Firefox or Edge; headed windows; Windows, Linux and mobile.
- A container with no network, a DNS sinkhole or packet capture. The Docker daemon was not running.
- WebKit name lookups.
- Network events under the offline switch; only rendering was checked there.
- Video playback bytes, large files, real saved pages, canvas, form state, dialogs and adopted stylesheets.
- The static scan against hostile or malformed markup. It was exercised only on the planted cases.
- The prefetch-control tag in only the parent or only the child.
- The recommended changes combined in one file.
