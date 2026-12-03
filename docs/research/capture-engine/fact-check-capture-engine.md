# Fact-check: capture-engine

Date: 2026-12-03 · Scope: load-bearing claims in docs/research/capture-engine/README.md and docs/plans/packmein-v1.md; pages fetched and read as text on this date; nothing was run in a browser; claims not listed here were not checked · Legend: ✅ confirmed · ✏️ corrected · ⚠️ unverified · n/a not a factual claim

- **Totals:** 109 rows: 95 ✅ confirmed, 9 ✏️ corrected, 5 ⚠️ unverified, 0 not factual claims.

| # | Claim | Verdict | Source and reason |
|---|---|---|---|
| R1-1 | "raw CDP over the Browser Run binding is officially documented" | ✅ | https://developers.cloudflare.com/browser-run/reference/browser-binding-api/ (updated 2026-11-20): acquire, connectSession, WebSocket upgrade, CDP commands. The example sends only Page.navigate and Browser.getVersion, so method coverage stays unproven, read 2026-12-03 |
| R1-2 | "acquire a browser, upgrade a fetch to WebSocket and exchange raw CDP messages, with no API token" | ✅ | same page: the Worker example uses no token. The page does not say 'no token' in words; the snapshot page says so for bindings, about Quick Actions, read 2026-12-03 |
| R1-3 | "External clients use a wss endpoint with a bearer token" | ✅ | https://developers.cloudflare.com/browser-run/cdp/: every WebSocket endpoint requires an Authorization: Bearer API token, read 2026-12-03 |
| R1-4 | "the snapshot endpoint returns rendered content and images, not subresource bytes" | ✅ | https://developers.cloudflare.com/browser-run/quick-actions/snapshot/: returns HTML content, screenshot and optional other renderings; no subresource bodies listed, read 2026-12-03 |
| R1-5 | "Kitesurf, is beta with no video or WebGL" | ✅ | https://developers.cloudflare.com/browser-run/kitesurf/: 'in beta'; cannot yet 'Play video or render WebGL', read 2026-12-03 |
| R1-6 | "Incoming WebSocket messages are capped at 32 MiB" | ✅ | https://developers.cloudflare.com/workers/runtime-apis/websockets/: messages received by a Worker are limited to 32 MiB; larger closes with 1009. 24 MiB base64 figure is arithmetic, read 2026-12-03 |
| R1-7 | "if that cap covers the binding socket, one base64 body above roughly 24 MiB breaks the connection" | ⚠️ | neither the WebSocket page nor the binding page says whether the cap applies to the Browser Run binding socket; needs the planned experiment, read 2026-12-03 |
| R1-8 | "a Worker gets 128 MB of memory per isolate, shared by concurrent requests" | ✅ | https://developers.cloudflare.com/workers/platform/limits/, Memory, read 2026-12-03 |
| R1-9 | "the free one allows 10 ms of CPU and 50 subrequests" | ✅ | same page, Account plan limits, read 2026-12-03 |
| R1-10 | "Workers also allow only six connections awaiting headers at once" | ✅ | same page, Simultaneous open connections (six per invocation), read 2026-12-03 |
| R1-11 | "and 10 browser minutes a day" (free plan) | ✅ | https://developers.cloudflare.com/browser-run/limits/ (updated 2026-11-28), read 2026-12-03 |
| R1-12 | "Paid browser time costs $0.09 per hour beyond 10 hours a month, plus charges for more than 10 concurrent browsers" | ✅ | https://developers.cloudflare.com/browser-run/pricing/: extra browsers are $2.00 each beyond 10, averaged monthly; hours are rounded to the nearest whole hour, read 2026-12-03 |
| R1-13 | "on top of the $5 Workers plan" | ✅ | https://developers.cloudflare.com/workers/platform/pricing/: minimum charge of $5 USD per month, read 2026-12-03 |
| R1-14 | "At an assumed 10 s per capture, 100,000 captures cost about $24 in browser time" | ✅ | arithmetic on the pricing page: 278 h minus 10, times $0.09, is $24.12; excludes concurrency charges, read 2026-12-03 |
| R1-15 | "Browser Run traffic is always identified as bot traffic" | ✅ | https://developers.cloudflare.com/browser-run/faq/: identified as bot traffic by Cloudflare; blocking is the site owner's choice, read 2026-12-03 |
| R1-16 | "Browser Run has no fixed maximum lifetime for an active session" | ✅ | https://developers.cloudflare.com/browser-run/limits/: also closes after 1 minute idle (up to 20 with keep_alive) and on new releases, read 2026-12-03 |
| R1-17 | "Browser Run guardrails are an optional hostname allow-list that says nothing about private addresses" | ✅ | https://developers.cloudflare.com/browser-run/features/guardrails/: hostname allow-list; no mention of IP ranges; not available for Quick Actions, read 2026-12-03 |
| R1-18 | "a compatibility flag routes global fetch as public traffic" | ✅ | https://developers.cloudflare.com/workers/configuration/compatibility-flags/, global_fetch_strictly_public. The text discusses requests to the Worker's own zone and promises no SSRF protection, read 2026-12-03 |
| R1-19 | "VPC bindings reopen private reach (search summary)" | ✅ | https://developers.cloudflare.com/workers-vpc/configuration/vpc-networks/ read at source: VPC Networks let a Worker reach any service in the bound private network. The '(search summary)' label can be dropped, read 2026-12-03 |
| R1-20 | "Workers offer no resolve-then-pin step" | ⚠️ | a negative with no link; no source read that states it, read 2026-12-03 |
| R1-21 | "No documentation found promises protection against rebinding" | ⚠️ | a statement about an absence; not checkable from one source, read 2026-12-03 |
| R1-22 | "spool resources to R2 multipart uploads" | ✅ | https://developers.cloudflare.com/r2/objects/upload-objects/: createMultipartUpload from Workers; parts at least 5 MiB except the last, read 2026-12-03 |
| R1-23 | "The older pool package is deprecated" and the plan's "Cloudflare's Vitest plugin" | ✅ | https://registry.npmjs.org/@cloudflare/vitest-pool-workers/latest (0.23.0, renamed, no future updates) and https://developers.cloudflare.com/workers/testing/vitest-integration/migration-guides/migrate-to-vitest-plugin/, read 2026-12-03 |
| R1-24 | "From Chrome 136 the debugging port and pipe are ignored for the default profile" | ✅ | https://developer.chrome.com/blog/remote-debugging-port: switches not respected for the default data directory; need --user-data-dir, read 2026-12-03 |
| R1-25 | "auto-attach (which is not recursive across out-of-process frames)" | ✅ | https://developer.chrome.com/docs/extensions/reference/api/debugger: setAutoAttach must be called again on each child, read 2026-12-03 |
| R1-26 | "WebDriver BiDi remains a Working Draft" | ✅ | https://www.w3.org/TR/webdriver-bidi/: Working Draft dated 2026-11-26, read 2026-12-03 |
| R1-27 | "Puppeteer still defaults to CDP for Chrome" | ✅ | https://pptr.dev/webdriver-bidi (26.0.0), read 2026-12-03 |
| R1-28 | "Playwright calls its CDP attach \"significantly lower fidelity\"" | ✅ | https://playwright.dev/docs/api/class-browsertype, connectOverCDP, read 2026-12-03 |
| R1-29 | "Chrome terminates idle service workers after 30 s" | ✅ | https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle, read 2026-12-03 |
| R1-30 | "Content scripts remain bound by page origin rules", and the guidance warns against arbitrary URLs | ✅ | https://developer.chrome.com/docs/extensions/develop/concepts/network-requests, read 2026-12-03 |
| R1-31 | "pageCapture produces MHTML, which reopens only from local files" | ✅ | https://developer.chrome.com/docs/extensions/reference/api/pageCapture, read 2026-12-03 |
| R1-32 | "extensions have openOrClosedShadowRoot" | ✅ | https://developer.chrome.com/docs/extensions/reference/api/dom, read 2026-12-03 |
| R1-33 | "Chrome bans facilitating paywall or login circumvention" | ✅ | https://developer.chrome.com/docs/webstore/program-policies/policies, read 2026-12-03 |
| R1-34 | "Safari lacks the downloads API" | ✅ | mdn/browser-compat-data webextensions/api/downloads.json: safari version_added false, read 2026-12-03 |
| R1-35 | "Service workers cannot create object URLs" | ✅ | https://developer.mozilla.org/en-US/docs/Web/API/URL/createObjectURL_static, read 2026-12-03 |
| R1-36 | "Firefox uses event pages" | ✅ | https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/background, read 2026-12-03 |
| R1-37 | "host permissions are often user-revocable" | ✅ | https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/manifest.json/host_permissions, read 2026-12-03 |
| R1-38 | "cloneNode copies neither listeners nor canvas bitmaps" | ✏️ | https://developer.mozilla.org/en-US/docs/Web/API/Node/cloneNode: listeners declared in attributes are copied; those added by addEventListener or on* properties, and canvas pixels, are not, read 2026-12-03 |
| R1-39 | "the HTML fragment serialiser drops doctype identifiers" | ✅ | https://html.spec.whatwg.org/multipage/parsing.html: a DocumentType is written as name only, read 2026-12-03 |
| R1-40 | "serialising and reparsing can yield a different tree, including injected script" | ✅ | same section, with a </style><script> example, read 2026-12-03 |
| R1-41 | "The declaration must fall within the first 1024 bytes" | ✅ | https://html.spec.whatwg.org/multipage/semantics.html#charset, read 2026-12-03 |
| R1-42 | "getHTML is Baseline since September 2024" | ✅ | https://developer.mozilla.org/en-US/docs/Web/API/Element/getHTML, read 2026-12-03 |
| R1-43 | "Adopted stylesheets cascade after document sheets" | ✅ | https://developer.mozilla.org/en-US/docs/Web/API/Document/adoptedStyleSheets, read 2026-12-03 |
| R1-44 | "and the proposed declarative alternative was dropped" | ✏️ | https://github.com/web-platform-dx/web-features/issues/4148 closed 2026-10-07 because the attribute did not survive spec review; https://github.com/whatwg/html/pull/12339 was closed and its successor, pull/12860 (link module stylesheets), is open, read 2026-12-03 |
| R1-45 | "constructed-sheet parsing silently removes imports" | ✏️ | https://developer.mozilla.org/en-US/docs/Web/API/CSSStyleSheet/replaceSync: import rules are removed and a warning is printed to the console, read 2026-12-03 |
| R1-46 | "Manual assignment needs script" | ✅ | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/template: manual slots are assigned with HTMLSlotElement.assign(), read 2026-12-03 |
| R1-47 | "data: URLs in <use> are gone from Chrome and Firefox" | ✏️ | claim holds but the link does not show it: https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/use says only deprecated. @mdn/browser-compat-data 8.1.11, svg.elements.use.data_uri: removed in Chrome 120 and Firefox 122; never in Safari, read 2026-12-03 |
| R1-48 | "An open dialog is non-modal" | ✅ | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/dialog, read 2026-12-03 |
| R1-49 | "tainted canvases throw" | ✅ | https://html.spec.whatwg.org/multipage/canvas.html#dom-canvas-todataurl: SecurityError, read 2026-12-03 |
| R1-50 | "Cross-origin and sandboxed frames cannot be read from the parent" | ✅ | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe: same-origin policy; without allow-same-origin the frame always fails it, read 2026-12-03 |
| R1-51 | "Hidden input values appear in markup" | ✅ | https://html.spec.whatwg.org/multipage/input.html: hidden value is in mode default, which reflects the value attribute, read 2026-12-03 |
| R1-52 | "url() resolves against its own stylesheet's base, and fragment-only references stay local" | ✅ | https://drafts.csswg.org/css-values-4/#relative-urls (editor's draft; browser behavior not tested), read 2026-12-03 |
| R1-53 | "A FontFace object exposes no source bytes" | ✏️ | claim holds but the compat-data file cannot show a missing member; cite https://drafts.csswg.org/css-font-loading/#fontface-interface, whose IDL has no source attribute, read 2026-12-03 |
| R1-54 | "A no-cors response has no readable body" | ✅ | https://fetch.spec.whatwg.org/, opaque filtered response: body is null, read 2026-12-03 |
| R1-55 | "This policy blocks script and remote loads but not navigation, and only governs content after the tag" | ✏️ | https://w3c.github.io/webappsec-csp/#meta-element supports only the second half. The proposed policy sets form-action 'none', which governs form submission; it has no directive for link navigation, read 2026-12-03 |
| R1-56 | "CSP sandbox does not work from a meta tag" | ✅ | https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox, read 2026-12-03 |
| R1-57 | "never combines allow-scripts with allow-same-origin" | ✅ | https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe: strongly discouraged for same-origin content, read 2026-12-03 |
| R1-58 | "about 60% of disk per origin in recent Safari and Chromium" | ✅ | https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria (WebKit from macOS 14 and iOS 17), read 2026-12-03 |
| R1-59 | "Safari deletes script storage after seven days without interaction" | ✏️ | same page: applies with cross-site tracking prevention on, and counts seven days of browser use without interaction with the origin, read 2026-12-03 |
| R1-60 | "with Home Screen web apps counted separately" | ✅ | https://webkit.org/blog/10218/full-third-party-cookie-blocking-and-more/, read 2026-12-03 |
| R1-61 | "connect only to the addresses that were validated" | ✅ | https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html, read 2026-12-03 |
| R1-62 | "TypeScript 7.0.2" and plan "TypeScript 7.0" | ✅ | https://registry.npmjs.org/typescript: latest 7.0.2, read 2026-12-03 |
| R1-63 | "7.1 is in beta; 7.0 lacks a programmatic API" | ✅ | devblogs.microsoft.com/typescript announcements for 7.1 Beta and 7.0, read 2026-12-03 |
| R1-64 | "typescript-eslint excludes TypeScript 7" | ✅ | https://registry.npmjs.org/typescript-eslint/latest (8.74.0): peer typescript >=4.8.4 <6.1.0, read 2026-12-03 |
| R1-65 | "Node strips types but refuses TypeScript under node_modules" | ✅ | https://nodejs.org/docs/latest-v24.x/api/typescript.html, read 2026-12-03 |
| R1-66 | "Node 26 is LTS, 24 in maintenance" | ✅ | nodejs/Release schedule.json: v26 LTS from 2026-10-28; v24 maintenance from 2026-10-20, read 2026-12-03 |
| R1-67 | "puppeteer-core 26 carries WebSocket and BiDi dependencies and requires Node 22.12" | ✅ | https://registry.npmjs.org/puppeteer-core/latest: ws, chromium-bidi, webdriver-bidi-protocol; node >=22.12.0, read 2026-12-03 |
| R1-68 | "chrome-remote-interface depends on an old ws" | ✅ | registry: 0.34.0 depends on ws ^7.2.0; current ws is 8.23.1, read 2026-12-03 |
| R1-69 | "Biome, enabling its opt-in promise rules" | ✅ | https://biomejs.dev/linter/domains/, Types domain: noFloatingPromises and related rules are nursery rules, read 2026-12-03 |
| R1-70 | "Bun's support is partial" (node:test) | ✅ | https://bun.com/docs/runtime/nodejs-compat: no snapshot testing or mock.module(), read 2026-12-03 |
| R1-71 | "HTMLRewriter ... runs handlers sequentially" | ✅ | https://bun.com/docs/api/html-rewriter: handlers run one at a time in document order (Bun's page), read 2026-12-03 |
| R1-72 | "npm trusted publishing with staged publishing" and "A person approves each release with two-factor authentication" | ✅ | https://docs.npmjs.com/staged-publishing: maintainer approves with 2FA, read 2026-12-03 |
| R1-73 | "css-tree" as the plan's tokenizer dependency; "devtools-protocol (BSD-3-Clause)" | ✅ | registry: css-tree 3.2.1 MIT (depends on mdn-data and source-map-js); parse5 8.1.1 MIT; devtools-protocol BSD-3-Clause, read 2026-12-03 |
| R1-74 | "@percy/dom ... MIT, per package" | ✅ | https://github.com/percy/cli packages/dom/LICENSE and package.json: MIT; no root LICENSE at the path tried, read 2026-12-03 |
| R1-75 | "Monolith CC0 at v2.12.0, 0BSD on master" | ✅ | LICENSE files at tag v2.12.0 and on master, read 2026-12-03 |
| R1-76 | "freeze-dry Unlicense ... dormant since 2022" | ✅ | Licence file; GitHub API last push 2022-09-18, read 2026-12-03 |
| R1-77 | rrweb-snapshot, snapDOM, Scoop, abx-plugins and Defuddle are MIT; Readability is Apache-2.0 | ✅ | GitHub repository license field for each, read 2026-12-03 |
| R1-78 | warcio.js and js-wacz are MIT; zip.js is BSD-3-Clause | ✅ | GitHub repository license field, read 2026-12-03 |
| R1-79 | "DOMPurify MPL-2.0 or Apache-2.0" | ✅ | https://github.com/cure53/DOMPurify README badge: MPL-2.0 OR Apache-2.0, read 2026-12-03 |
| R1-80 | "SingleFile, core, CLI \| AGPL" | ✅ | GitHub license field on all three: AGPL-3.0, read 2026-12-03 |
| R1-81 | "pywb, warcprox, wombat, wabac.js, Browsertrix tools, replayweb.page \| GPL or AGPL" | ✅ | GitHub license field (pywb GPL-3.0; others AGPL-3.0); warcprox pyproject.toml: GPL-2.0-or-later, read 2026-12-03 |
| R1-82 | "Karakeep, Linkwarden, Omnivore, WebScrapBook \| AGPL; WebScrapBook MPL-2.0" | ✅ | GitHub license field for each, read 2026-12-03 |
| R1-83 | lightningcss is MPL-2.0; pixelmatch ISC; odiff MIT; DSSIM AGPL or commercial; web-platform-tests BSD-3-Clause; Heritrix Apache-2.0 | ✅ | GitHub license field, DSSIM README, WPT LICENSE.md, Heritrix README, read 2026-12-03 |
| R1-84 | "Scoop ... audit dependencies, which include AGPL behaviours" | ✅ | Scoop package.json lists browsertrix-behaviors 0.6.0; registry license AGPL-3.0-or-later, read 2026-12-03 |
| R1-85 | "Karakeep and Linkwarden both preserve pages with Monolith" | ✅ | Karakeep README; https://docs.linkwarden.app/self-hosting/environment-variables (MONOLITH_ variables), read 2026-12-03 |
| R1-86 | "Monolith, the most active non-AGPL single-file saver" | ⚠️ | a superlative; no comparison of activity was read, read 2026-12-03 |
| R1-87 | "on its unreleased development branch a library entry that accepts what a host application captured" | ✅ | master src/core.rs create_monolithic_document_from_capture; absent from v2.12.0, the latest release, read 2026-12-03 |
| R1-88 | "as Monolith does on its development branch, capped at 30 screens" with steps just under one viewport | ✅ | master src/browser.rs: DEFAULT_SCROLL_LIMIT 30; step is 0.9 of client height, read 2026-12-03 |
| R1-89 | "Monolith writes state while skipping passwords" | ✅ | master src/browser.rs: skips password (and file) inputs, read 2026-12-03 |
| R1-90 | "Percy ... stamps live elements before cloning" | ✅ | percy/cli packages/dom/src/serialize-dom.js: marks the live page, clones, then cleans up, read 2026-12-03 |
| R1-91 | "Percy re-serialises only when the live sheet gained rules, which would miss edits that keep the count equal" | ✏️ | serialize-cssom.js styleSheetsMatch: re-serialises when the live sheet has more rules OR any compared rule's cssText differs. Equal-count edits are caught; rules deleted from the end are missed. Applies to sheets without href, read 2026-12-03 |
| R1-92 | "Percy publishes a permissive precedent with 300 ms DOM stability and a 10 s timeout" | ✅ | packages/dom/src/readiness.js, balanced preset, read 2026-12-03 |
| R1-93 | "60 s total with about 20 s each for load, settle and scroll, close to Scoop's defaults" | ✅ | harvard-lil/scoop options.js: capture 60 s; load, network idle and behaviors 20 s each, read 2026-12-03 |
| R1-94 | "SingleFile's CLI has had to add a clearer failure for output too large for one JavaScript string" | ✅ | https://github.com/gildas-lormeau/single-file-cli/releases, page 2: message replaces 'RangeError: Invalid string length', read 2026-12-03 |
| R1-95 | "freeze-dry shows ... clone synchronously, then process only the clone asynchronously" | ✅ | freeze-dry docs/how-it-works.md, read 2026-12-03 |
| R1-96 | SingleFile's CLI "injects the same page engine into a headless browser"; defaults "remove scripts"; "professional archivists prefer WARC tools" | ✅ | single-file-cli README; SingleFile faq.md, read 2026-12-03 |
| R1-97 | "reading itself fails from file:// outside Firefox" | ✅ | Polyglot-HTML-ZIP-PNG SUMMARY.md: fetch of the page's own bytes fails from the filesystem except in Firefox, read 2026-12-03 |
| R1-98 | "screenshots flagging 69% of pages against 15% for its layout-and-script method, which cut false positives from around 70% to under 10%" | ✅ | whole paper read as text, https://www.usenix.org/system/files/nsdi26-zhu-jingyuan.pdf; the 70% baseline covers screenshots and browser errors, read 2026-12-03 |
| R1-99 | "no similarity threshold fixed screenshots without losing real errors" | ✅ | same paper, evaluation: no good threshold found, read 2026-12-03 |
| R1-100 | "script execution still possible on every functionality-preserving web archive it tested" | ✅ | https://www.securitee.org/files/kirchner_power_ccs2025.pdf (CCS 2025), Table 4 text, read 2026-12-03 |
| R1-101 | "The Wayback Machine redirects to the nearest capture" | ✅ | same paper, nearest-neighbor timestamp matching, read 2026-12-03 |
| R1-102 | "almost 15,000 CNN captures whose HTML and story data differed by more than two days" | ✅ | https://arxiv.org/pdf/2305.01071 (April 2015 to July 2016, CNN main page), read 2026-12-03 |
| R1-103 | "19 of 252 replies by default and all 252 at 16,000 px" | ✅ | SingleFile wiki, How to save AI chat conversations (thread on X), read 2026-12-03 |
| R1-104 | "one thread shrinking from 394 MB to 21 MB after shadow-root pruning" | ✅ | SingleFile release v1.38.0 notes: Reddit thread with 240 comments, read 2026-12-03 |
| R1-105 | "about 700,000 Chrome users" | ✅ | Chrome Web Store listing, read 2026-12-03 |
| R1-106 | "SingleFile averaged 87.93% pixel similarity and left no remote requests" on eight pages, by a competing vendor | ✅ | https://copyanysite.com/alternatives/singlefile-alternatives/, read 2026-12-03 |
| R1-107 | "shared runners vary enough to make tight gates noisy (a vendor measurement)" | ✅ | https://codspeed.io/blog/benchmarks-in-ci-without-noise: 2.66% coefficient of variation; supports the noise, not the proposed 5% and 20% thresholds, read 2026-12-03 |
| R1-108 | "Memento Damage showed that weighting missing resources by importance matches users better than counting them" | ⚠️ | https://core.ac.uk/display/103431185 returned 403; the paper was not read, and a search summary does not confirm, read 2026-12-03 |
| R1-109 | "The OFL treats web fonts as distribution and subsetting as modification" | ✏️ | https://openfontlicense.org/ofl-faq/ 2.1 and 2.6 support it, but 1.11 and 1.12 also let documents embed OFL fonts, full or subset, without those limits; the FAQ does not say which a saved HTML file is, read 2026-12-03 |
