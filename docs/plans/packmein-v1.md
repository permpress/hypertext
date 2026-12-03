# packmein v1: one packer fed by separate capture routes

- **Status:** Draft
- **Date:** 2026-12-03
- **Baseline:** `main` at `51d5963`, inspected 2026-12-03
- **Asked for by:** the owner: "We'll only build once we have a thorough plan layed out of how we'll achieve this, tech stack defined"
- **Builds on:** [capture engine research](../research/capture-engine/README.md) (unreviewed draft), [MIT decision](../decisions/0002-mit-clean-implementation.md), [source-reading decision](../decisions/0003-read-copyleft-source-for-ideas.md)
- **Todos:** none until this plan is approved

## 1. Goal

Save a web page, as rendered, into one HTML file that reads offline. It must run inside a web page, in Node and Bun, and on Cloudflare Workers, and later power a browser extension and a multi-user reader app. We know it works when the gates in section 5 pass.

## 2. What the system does today

As of 2026-12-03 the repository holds docs and tooling. There is no engine code, and nothing in the research was tested in a real browser.

## 3. What others do

SingleFile is the mature tool, under AGPL. Permissive projects such as `@percy/dom`, Monolith and freeze-dry cover parts of the problem. Web archives mostly record network traffic and replay it. The research compares them and lists licenses.

## 4. Decisions

### Settled by the owner

- **D1.** MIT license; our own implementation; copyleft source may be read for ideas and never copied.
- **D2.** Targets: web page, Node, Bun, Workers.
- **D3.** Build order: in-page core, Chrome capture and command line, Workers, capture without a browser, extension, reader app.
- **D4.** No engine code before this plan is approved.

### Proposed, awaiting approval

- **D5. Architecture.** Capture routes produce a plain-data page model plus a resource table. One packer turns it into a script-free HTML stream and a report of everything lost. The host supplies hooks to fetch a resource, open a shadow root, capture a frame and rasterize an element.
- **D6. Package.** One package with entry points `.`, `./browser`, `./node` and `./workers`, plus a command-line binary. Publish under the `@packmein` scope the owner is reserving, or unscoped if that name is free (not checked).
- **D7. Chrome control.** Our own small Chrome DevTools Protocol client behind a send-and-subscribe interface. Chromium only. No bundled browser.
- **D8. Dependencies.** Only a CSS tokenizer (`css-tree`) through phase 3; `parse5` from phase 4. How to include the tokenizer (dependency, bundle or vendor) is open.
- **D9. Output defaults.** One faithful preset. No scripts. No pruning of unused styles or hidden elements. Typed form text only on request; never passwords or hidden fields.
- **D10. Safety.** A restrictive content security policy in every file. Server capture validates addresses on every redirect. Hosted copies are served from a separate site.
- **D11. Legal posture.** No paywall bypass, CAPTCHA solving or crawler impersonation. Captures are private by default.
- **D12. Licenses allowed.** MIT, ISC, BSD, Apache-2.0, 0BSD, CC0 and BlueOak. Unlicense and any MPL package need the owner's yes. Reimplement rather than copy by default.
- **D13. Archive formats.** WARC and WACZ (web archive formats) are deferred.

### Tech stack (proposed)

Versions are those the research read in December 2026; recheck them when work starts.

| Concern | Choice |
|---|---|
| Language | TypeScript 7.0, erasable syntax, run directly in development, compiled with `tsc` to publish |
| Runtimes | Node 24 or later, Bun, Cloudflare's Workers runtime |
| Script injected into pages | Bundled by esbuild into a string module |
| Lint and format | Biome |
| Tests | `node:test` under Node and Bun; `playwright-core` for browsers; Cloudflare's Vitest plugin for Workers |
| Command-line arguments | `util.parseArgs` |
| Hygiene | knip, jscpd, a license allow-list check |
| Release | npm trusted and staged publishing, Changesets; the owner does the first publish |

## 5. Order of work and exit gates

Thresholds are proposals to calibrate against measured noise. Text, safety and network isolation are hard gates.

| Step | Work | Depends on | Done when |
|---|---|---|---|
| 0 | Experiments in section 6 marked "before approval" | none | Results recorded, plan updated |
| 1 | Stack setup, test fixtures, offline verification harness | 0 | Each deliberately damaged output fails a gate |
| 2 | In-page core and packer | 1 | All fixtures pass isolation, safety and text gates in Chromium; Firefox and WebKit results recorded |
| 3 | Chrome driver for Node and Bun, command line | 2 | Fixtures pass on Node 24, 26 and Bun, with nested cross-origin frames; at least 60% of real test pages pass |
| 4 | Workers with Browser Run | 3 | Fixtures pass; a 50 MB page fits in memory; cost per capture measured |
| 5 | Capture without a browser | 2 | Isolation, safety and private-network tests pass; losses reported |
| 6 | Extension | 3 | Logged-in pages, closed shadow roots and permissions work on each shipped browser |
| 7 | Reader app (needs its own plan) | 5, 6 | Isolation attack tests, offline recovery on phones, deletion paths; at least 90% of real test pages pass |

### How we measure

Each saved file is opened from disk with the network off and compared with the live page at the moment of capture.

| Measure | Test fixtures | Real pages |
|---|---|---|
| Capture succeeds within 60 s | All | At least 99% |
| Network requests when opened; scripts or secrets in output | 0 | 0 |
| Visible text kept | All | At least 99.5% |
| Missing visual resources, weighted by area | None | At most 1% |
| Pixel difference | Near zero | At most 1%, else human review |

The full metric table, test page tiers and CI schedule are in the research. SingleFile runs only as a separate program for comparison.

## 6. Risks and open questions

### Experiments

| When | Experiment |
|---|---|
| Before approval | Which protocol methods work on Cloudflare's Browser Run |
| Before approval | Its message size limit and a safe chunk size |
| Before approval | Whether saved files behave offline in Chromium, Firefox and WebKit |
| Before approval | Whether saving and re-reading hostile page structures stays safe |
| Before approval | How often the browser can hand over each file's bytes |

The first two need the owner's Cloudflare account and may cost money, so they need the owner's typed yes. Experiment code is throwaway and is not engine code.

### Main risks

| Risk | Mitigation |
|---|---|
| Browser Run lacks a needed method | Experiment first |
| Large pages exceed Workers memory | Stream output, cap sizes, spool to storage |
| Lower fidelity than SingleFile for a long time | Publish scores; compete on license, embedding and loss reports |
| Copyleft reading weakens the license claim | Safeguards in the source-reading decision; legal advice |
| Security flaw in saved output or server fetching | Fail-closed checks and hostile test pages |

### Questions for the owner

1. Approve D5 to D13, or change any?
2. May we run the Cloudflare experiments, and with what spending limit?
3. Should the raw research notes be published in this repository?
4. Who gives legal advice on source reading, stored test pages and sharing captures?
