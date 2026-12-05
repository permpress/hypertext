# The walker can trust getters saved before page code runs, and must report possible tampering where it cannot

> Decided by the owner on 2026-12-05: see D22 in the [plan](../../plans/packmein-v1.md).

**As of December 2026.** Experiment E10 asked what the in-page walker may trust when a hostile page replaced prototype getters, built-ins or iterators before the bundle ran (the open question in [B10](../../todos/ready/B10-page-walker-and-bundle.md)). Code is in `spikes/clean-getters/` on branch [`spike/e10-clean-getters`](https://github.com/permpress/packmein/tree/spike/e10-clean-getters/spikes/clean-getters) (commit `42a6e43`), which is never merged. Raw results were written to its git-ignored `out/` folder and are not committed.

## The verdict is "partly": only getters saved before page code ran, or an isolated world, were fully safe

The pass condition was stated before the runs: an option passes if the walker reads the true tree for every attack, or fails loudly or flags the tampering when it cannot. Silent wrong data is the failure that matters. The true tree is the one that Chrome's DevTools Protocol (CDP) reads with `DOM.getDocument` and `pierce`, which runs no page script.

| Option | True tree | Silent wrong tree | Flagged wrong tree | Threw | Evidence |
|---|---|---|---|---|---|
| Naive reads (`el.firstChild`, `for…of`, `push`) | 39 of 66 | 25 | 0 | 2 | Control, not an option |
| (a) Saved getters, early hook | 66 of 66 | 0 | 0 | 0 | Same result in Chrome, Firefox and WebKit |
| (a) Saved getters, late injection (with the native-code and name checks) | 26 of 66 | 4 | 28 | 8 | Flags come from the checks below |
| (b) Pristine frame, late | 50 of 66 | 2 | 3 | 11 | The frame can be poisoned or refused |
| (b) Pristine frame, methods saved early | 63 of 66 | 1 | 2 | 0 | A `load` listener poisons the new frame |
| (c) Late walk with checks | 26 of 66 | 2 | 30 | 8 | The frame comparison catches 2 attacks that late (a) misses |
| Extra: CDP isolated world (Chrome only) | 66 of 66 | 0 | 0 | 0 | Not available to a page script |

The 66 attacks are listed in the spike's `src/corpus.mjs`. Counts for Firefox 159.0 and WebKit 27.2 equal Chrome's in every row except the isolated world, which only CDP offers.

Two cautions apply to the early row. Every attack is a page script that runs after the hook, so the saved functions are out of its reach by construction. The row shows that the call and storage rules hold, not that the hook is unreachable. The hook itself was attackable. With its API object left writable, a page that finds the hook's property and replaces its methods made `A-early`, `A-early-call` and `B-early` silently wrong in Chrome (one run, not repeated in the other engines). The hook object is now frozen, and the row above is the frozen version. Recommendation (opinion, awaiting the owner): save the getters at the early hook behind a frozen object, use the isolated world where CDP drives the page, and report possible tampering for late injection. Option (b) is not worth building as a source of truth.

## The setup used the repository's Chrome driver, a sinkhole and two cached engines

Versions: macOS 27.0.1, Node 24.19.0, Google Chrome 158.0.8127.108 headless through `packages/harness/src/chrome.ts`, and Playwright 1.65.1's cached Firefox 159.0 and WebKit 27.2. Nothing was downloaded. Chrome ran behind the harness sinkhole, and every request except the page itself was refused. Firefox and WebKit ran behind the same sinkhole and aborted every other request. The machine was loaded by other sessions, so timings are noisy.

```sh
cd spikes/clean-getters
node run-matrix.mjs chrome && node run-matrix.mjs firefox && node run-matrix.mjs webkit
node run-extra.mjs polyfills chrome   # also: policies, effects, style, perf; firefox, webkit
node analyse.mjs chrome detail
```

Each page was served by request interception, so it could carry response headers without a socket. One page body (47 light-tree nodes: 30 elements and 17 text nodes, with attributes, SVG, a template, an open shadow root and a comment) was used for every attack; only the hostile script changed. The walkers emit one flat token list per light tree. Chrome's list comes from CDP. For Firefox and WebKit the list is Chrome's for the same page, because neither engine offers a call that reads the tree without running page script.

The walkers follow B10's saved-getter design and a few rules the spike found necessary:

- Descriptors are read once, with `Object.getOwnPropertyDescriptor`, from `Node`, `Element`, `NamedNodeMap`, `Attr`, `CharacterData` and `Document`, and called only through the saved `Reflect.apply`.
- The result is a null-prototype object with numeric keys, because a setter on `Object.prototype` or `Array.prototype` swallows `out.push(x)` and `out[0] = x`.
- The walk uses `firstChild` and `nextSibling` with an explicit stack, so no iterator, `Map`, `JSON` or recursion is involved.
- The early hook is an `addScriptToEvaluateOnNewDocument` script (Chrome) or an init script (Playwright) that keeps the saved functions in a closure and exposes one non-writable window property holding a frozen object.
- Descriptors are read from own properties only, because an inherited `get` on `Object.prototype` can stand in for a data property such as `NamedNodeMap.prototype.item`.

The walker's checks changed after the first review round (a name check, own-property reads, the frozen hook, four more attacks), and the full matrix and the polyfill runs were repeated in all three engines. The policy, side-effect, style and cost runs came from the first pass, and the Chrome ones ran on spike code that is in neither commit (the walker was unchanged). The later changes add a few comparisons per capture and are expected not to change those results; they were not rerun. The unfrozen-hook result can be reproduced with `E10_NOFREEZE=1 node run-matrix.mjs chrome hook-api`; its output was not kept. Firefox and WebKit report through `console.log` and a timer saved by the init script at document start, so their "late" runs used an early-saved reporting channel.

## Naive reads were wrong on 25 of 66 attacks, and early saved getters read all 66 true

Naive reads were silently wrong on 25 of 66 attacks. They failed on replaced accessors (`nodeType`, `localName`, `attributes`, `data`, `shadowRoot` and others) and on iterator and `Array.from` replacement. They also failed on setters on `Object.prototype` and `Array.prototype`, on own accessors and swapped prototypes of single nodes, and on a getter that returned an object whose `toString` appended a node. Two attacks made the naive walk throw. The naive walker reads `childNodes`, so attacks on `firstChild` and `nextSibling` never fired on it; its true counts understate what a `firstChild` walker would suffer. Option (a) with the early hook read the true tree on every page.

| Attack group | Naive | (a) early | (a) late |
|---|---|---|---|
| Replaced prototype accessors (a selection of the 66, not a sum) | wrong, or true when the walker never reads that accessor (`childNodes` attacks hit it, `firstChild` attacks did not) | true | wrong, flagged or threw |
| Iterators, `Array.from`, `Object.prototype` and `Array.prototype` setters, `push` | wrong | true | true |
| Own accessors and swapped prototypes on nodes | wrong | true | true |
| Getter that answers differently on a second read, mutates the tree, or returns `document.all` | 4 of 5 true, because the naive walker never reads `firstChild` | true | wrong, flagged |
| Getters that throw | throws or true | true | throws |
| Frozen or sealed prototypes, nothing replaced (2) | true | true | true |
| `JSON`, `Map`, `Set`, `MutationObserver`, `Symbol`, `defineProperty` traps | true | true | true |

Three points follow. First, the early saved walk runs no page code, so a getter that changes the tree during the walk (time of check against time of use) cannot fire. The late walk fired it and changed the page mid-walk. Second, the page's tampering of `Map`, `Set`, `JSON` and `MutationObserver` did not matter because the walker uses none of them, and a later design that adds one inherits the hole. Third, the same saved getters called as `getter.call(node)` and stored in an ordinary array (`A-early-call`) read wrong, with no flag, on 4 attacks: setters on `Object.prototype` and `Array.prototype`, `Array.prototype.push`, and `Function.prototype.call`. Saving the getters is not enough, because the way they are called and the way results are stored also matter.

A frozen `Node.prototype` after a replacement cannot be repaired, so the late walker reads the attacker's getter. Freezing without replacement changed nothing.

A style read behaves the same way. With `getComputedStyle` and `getPropertyValue` replaced, the naive read and the late saved read both returned `none` for a `p` whose true `display` is `block`; the early saved read and a frame read returned `block`. The B10 walker reads no styles, so this was one probe, in Chrome only.

## Late injection is wrong in the same cases, and detection catches most but not the adaptive ones

With late injection, "saved" getters are whatever the page installed. Of 66 attacks, 26 were read true (mostly attacks that touch nothing the walker uses), 28 were wrong and flagged, 8 threw, and 4 were wrong with no flag. The silent four were a `Proxy` around the native `nextSibling` getter (`proxy-getter`) and a JavaScript getter with `[native code]` in a comment and a spoofed name (`native-text-getter`). The other two were the `adaptive-proxy` pages, which also put Proxy getters into the frame the walker makes.

The checks in option (c) are cheap and detect most JavaScript replacements:

- **Native-code test.** `Function.prototype.toString` on each saved function must contain `[native code]`. A substring test is weak: `native-text-getter` passes it.
- **Name test.** A getter's `name` must equal `get` plus the property name, and a method's must equal its own name. This flagged a bound getter, a native getter of another property placed under `firstChild` (`swapped-native-getter`) and a `Function.prototype.toString` spoof. It also gave one false positive (below). A page can still rename a function, as `native-text-getter` did.
- **Double read.** Reading each value twice flagged the getter that answers differently on a second read and the `toString` side-effect object. Both were already flagged by the first two tests, so the double read added no detection of its own here.
- **Comparison with a frame.** A full second walk through a frame's getters, compared token by token, caught the two attacks that the other tests miss (`proxy-getter` and `native-text-getter`). It is the only check that did.

What the checks cannot see is a Proxy around a native getter on the page's realm plus the same Proxy kind in the new frame. A fully spoofed name defeats the name test in the same way. `Function.prototype.toString` on a callable Proxy returns native text, and a Proxy keeps the target's `name`. On `adaptive-proxy-load` and `adaptive-proxy-append`, every late route and every check read the same wrong tree and raised no flag. A page that is willing to do this defeats late detection. Detection is evidence of tampering, never proof of its absence. One cause of an unavailable frame is a bug of the spike: its final frame code calls `Object.prototype.hasOwnProperty.call`, so a replaced `Function.prototype.call` broke the late frame and one of the 11 late (b) failures. In four runs the frame was unavailable (`createElement` hooks, a deleted `HTMLIFrameElement`, a replaced `Function.prototype.call`), the tree was true, and (c) still raised `frame-unavailable`.

## A frame helps only when its creation is not hooked, and it changes the page

Option (b) took the getters from a new `about:blank` iframe, removed it before the walk, and read the page's nodes through the frame's functions (cross-realm calls worked in all three engines).

| Attack on the frame | Late (b) | Early-saved (b) |
|---|---|---|
| `createElement("iframe")` throws or returns a `div`; `HTMLIFrameElement` deleted | threw | true |
| `contentWindow` returns the page `window` | threw | true |
| `contentWindow` returns `Proxy(window)` with a replaced getter | wrong, flagged | true |
| `appendChild` hook poisons the new realm | wrong, flagged | true |
| Capturing `load` listener on `document` poisons the new realm | wrong, flagged | wrong, flagged |
| Replaced `Document.documentElement`, `Reflect.apply`, `Object`, or descriptors | threw | true |
| Proxy getters in the page and in the new realm, by `load` listener | silently wrong | silently wrong |
| Proxy getters, by `appendChild` hook | silently wrong | true |

Finding the realm by `window[i]` instead of `contentWindow` fixed two failures (`contentWindow` returning the page window or a `Proxy` of it) and added one. With setters on `Object.prototype`, the scan of `window[i]` read page values, a bug of that lookup and not of the engines. The `frame-createElement-poison` row reads true for late (b) only because the page's accessor sits on the new element, and the walker reads the prototype getter, so the attack never fired. The poisoning `load` listener worked in all three engines: the `load` event of an inserted `about:blank` frame reaches capturing listeners on `document` before `appendChild` returns. Page code therefore runs before the walker reads a getter. The new realm is pristine only until the page gets a turn, and for an iframe it gets one at once.

Policy tests used the control page with six response headers. `require-trusted-types-for 'script'`, `trusted-types 'none'`, `frame-src 'none'` with `child-src 'none'`, `default-src 'none'`, and `sandbox allow-scripts allow-same-origin` did not stop the frame in any engine (an empty `about:blank` frame needs no markup and no policy). Only `sandbox` showed that its header took effect; the other policies were not checked with a positive control (a blocked `innerHTML` write, a blocked frame), so those rows may pass by absence. `sandbox allow-scripts` without `allow-same-origin` made the frame's realm unreadable (`SecurityError`) in all three engines, so (b) failed loudly and (c) flagged `frame-unavailable`.

The frame also changes the page. In Chrome, one frame run on a page with a `MutationObserver` and a capturing `load` listener produced 2 mutation records (the insert and the remove), 1 `load` event, and an `IFRAME` among the added nodes. The saved-getter walk produced none of these. B10's own text names this cost ("adds a DOM node and mutates it").

## The saved walk costs 3 to 4 ms on 10,000 nodes, a frame adds 1 to 4 ms, and a full comparison costs 10 to 17 ms

The test page held 10,010 element and text nodes (55,825 tokens). Each figure is the median of 7 runs after one warm-up, from `performance.now()` inside the page, in milliseconds.

| Option | Chrome | Firefox | WebKit |
|---|---|---|---|
| Naive reads | 6.4 | 5 | 3 |
| (a) saved, early | 2.9 | 4 | 4 |
| (a) saved, late | 3.9 | 6 | 4 |
| (a) saved, late, with double read | 4.6 | 9 | 6 |
| (b) frame, late | 5.2 | 8 | 6 |
| (b) frame, early-saved | 5.8 | 8 | 5 |
| (c) late walk with all checks | 9.8 | 17 | 11 |
| CDP isolated world (naive code) | 9.6 | n/a | n/a |

The early hook took 0.4 ms to install in Chrome, 2 ms in Firefox and under 1 ms in WebKit. Firefox and WebKit round to whole milliseconds, so only the order of magnitude counts. Cost does not separate the options; all of them stay under 20 ms in these runs.

## Legitimate patchers flagged only the late checks, never the early hook

Seven stand-ins, small scripts written for this test and not the real libraries, patched prototypes the way those libraries do. They were an unconditional `Element.prototype.matches` polyfill, a core-js-like set and a zone.js-like wrapper of `Object.getOwnPropertyDescriptor`, `addEventListener`, `MutationObserver` and `Promise`. The rest were a Prototype.js-like set, a MooTools-like set, a patcher that hides its own wrapper by replacing `Function.prototype.toString`, and an extension-like pass-through wrapper of `firstChild` and `attributes`.

| Case | Tree read true in every option | Late flags (false positives) |
|---|---|---|
| matches, core-js-like, Prototype.js-like, MooTools-like | yes | none |
| zone.js-like | yes | `nonnative:Object.getOwnPropertyDescriptor` |
| Extension-like wrapper | yes | `nonnative:firstChild`, `nonnative:attributes` |
| `toString`-hiding patcher | yes | `name:firstChild` (its wrapper is named differently) |

The early hook raised no flag on any of them, because it saves the natives before any patcher runs. Late checks flagged three harmless cases, so the false-positive rate on these seven stand-ins is 3 of 7. A flag therefore means "a JavaScript function stands where a native getter was", which a real library can cause. The report must word it that way.

## Recommendation (opinion): save at the early hook, prefer the isolated world, report late tampering, and drop the frame as a source

1. **Build option (a) as the default read path.** Capture at document start and expose only one frozen object. Call only through the saved `Reflect.apply`, store into null-prototype objects, and use no iterator, `Map`, `JSON` or recursion in the walk. It read the true tree on 66 of 66 attacks in three engines for 3 ms (Chrome) to 4 ms (Firefox, WebKit) on 10,000 nodes.
2. **Where CDP drives the page (the Chrome route), run the walk in an isolated world** (`Page.createIsolatedWorld`), still with the saved getters. The isolated world read the true tree on 66 of 66 attacks and needs no hook. The walker run there was the naive one. The corpus has no page with a named control such as `<input name="attributes">`, which clobbers properties in every world, so the isolated world alone is not shown to be enough. Closed shadow roots need a hook that runs before page code in any case.
3. **Where only late injection is possible (a script tag, a bookmarklet), accept the limit and report it.** Use option (c): the native-code and name tests, and a frame comparison where a frame can be made. The double read is cheap but added no detection here. Flag the capture, do not trust an unflagged one as proof, and let the host refuse a flagged capture.
4. **Do not build (b) as the source of truth.** Early, it adds nothing over (a). Late, it fails when the page is hostile (11 threw, 2 silent), and a `load` listener defeats it even when its methods were saved. Keep a frame only as the comparison step of (c), where it caught two stealth attacks that the other checks missed.

### What B10 must change under each option

| Option | Change to B10 |
|---|---|
| (a) | Split `inject.ts` into an `install` script that runs at document start and a `run` call that uses it; the Chrome route registers `install` with `Page.addScriptToEvaluateOnNewDocument`. Save `Reflect.apply`, `Object.create`, `Object.getOwnPropertyDescriptor`, `Function.prototype.toString` and `String.prototype.indexOf` as well, and add `NamedNodeMap.length` and `item`, `Element.shadowRoot` and `Document.documentElement` to the saved list. Call with `Reflect.apply` (not `.call`), keep `walk`'s state in null-prototype objects, and drop `for…of`, spread and `push` from the read path. Keep the saved functions in a closure. Expose one non-writable `window` property, under a name the install picks, that holds a frozen object (an unfrozen object let a page replace the methods), and set no other global before the walk. Save `Object.prototype.hasOwnProperty` too, and read descriptors from own properties only. |
| (b) | The above for the early part, and a frame helper that creates, reads and removes the frame, with saved `createElement`, `appendChild`, `remove` and `contentWindow`. Needs a loss for a refused or unreadable frame, and accepts one inserted node, two mutation records and one `load` event on the page. Not recommended. |
| (c) | Keep today's late `saveGetters`, add the native-code and name tests, read descriptors from own properties only, add the frame comparison (the only check that caught `proxy-getter` and `native-text-getter`) and an optional double read, and add a report field. The frame comparison brings the frame's side effects (one inserted node, two mutation records, one `load` event the page can see), measured for (c) as for (b). Everything the report says rests on the flag, so the host decides what to do with a flagged capture. |
| Isolated world | The Chrome route evaluates the bundle with the `contextId` of an isolated world instead of the page's; the in-page route cannot. |

### What the report must say

Proposed wording, ours. Add a loss code `getters-replaced`, whose detail lists the flagged names; it says a JavaScript function stands where a native getter was, which a harmless library can cause. Add a report field `getters` with one of four values: `early` (saved before page code), `isolated` (read in an isolated world), `late-unflagged` (no replacement seen, which is not a guarantee) and `late-flagged`. Add a separate flag `frame-unavailable` that can accompany a late value without changing the status. A report with `late-unflagged` must say that a page built to hide its tampering passes the checks. A capture with `getters-replaced` is `partial`, never `complete`. Whether `late-unflagged` may be `complete` is the owner's decision; we lean to yes, with the field present.

## The result stops short of real pages, other injection routes and several attack classes

- **Real libraries and real pages.** The seven patchers are stand-ins; no real core-js, zone.js, Prototype.js or MooTools ran, and no real page was walked. How often a real page tampers is unknown.
- **The serializer, packer and verifier in a poisoned realm.** Only the read phase was tested. B10 runs `pack` in the same page after `walk`, and `pack` uses arrays, `Map`, `JSON` and `TextEncoder`. Whether the packer needs the same discipline, or the records should leave the page before packing, is open.
- **DOM clobbering.** Controls named `firstChild` or `attributes` (the E2 case) were not repeated here; saved getters are immune by design, but no run showed it.
- **The hook's remaining exposure.** Freezing the hook's object stopped the one attack tried. A page can still list `window`'s properties and call the hook. That matters once the walker reads closed shadow roots or form values. A page can also pass hostile arguments, and the hook's name was fixed, not random. Other hand-off attacks were not tried: `toJSON` or getters on the result's prototype chain, a replaced `console.log`, and `postMessage`.
- **Frames the hook does not cover.** Init scripts may not run in synchronously created `about:blank` and `srcdoc` frames, frames filled by `document.write`, or popups. B10 must read child documents with the getters saved in the top realm (cross-realm calls worked in (b)); this was not tested.
- **Weaker checks.** A comment defeats the native-code substring test, and renaming defeats the name test. Renaming a bound function and swapping a getter into both realms were not tried beyond `native-text-getter`.
- **Policy enforcement.** Apart from `sandbox`, no positive control showed that a response header took effect.
- **Injection under CSP and from an extension.** CDP and Playwright are exempt from `script-src`; a script tag or bookmarklet under a strict policy was not tried. Extension content-script worlds and Manifest V3 were not tested.
- **Frame creation at document start.** `documentElement` does not exist yet, so an early frame was not tried. The early (b) here saved the methods and made the frame at walk time.
- **Other engines.** Firefox and WebKit ran with Playwright init scripts as the early hook, not a native equivalent; their truth tree is Chrome's. Safari, Edge and mobile were not run.
- **Closed shadow roots and `attachShadow` hooks.** An early hook that wraps `attachShadow` was not combined with a page that replaced it; the `shadowRoot` getter was tested, closed roots were not.
- **Transport in Firefox and WebKit.** Seen while debugging, with no archived output: Playwright's `evaluate` returned nothing on a page whose `Array.prototype[Symbol.iterator]` was replaced, so those runs report through `console.log`. A host that drives Firefox or WebKit through such a library inherits the problem.
- **Attack coverage.** The corpus is 66 attacks written by one author; passing it is not a proof. Not covered: timing channels, realm-crossing tricks through other frames the page owns, page code inside `srcdoc` frames, and a page that detects the walker and then changes behavior.
- **Timings.** The machine was loaded by other sessions, and Firefox and WebKit round to whole milliseconds.
