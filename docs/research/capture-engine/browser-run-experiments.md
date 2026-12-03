# Browser Run answered the protocol calls tried, and 33 MiB messages did not get through

As of 2026-12-03. One temporary Worker with a browser binding, protected by a random token, then deleted. 12 short browser sessions, the longest over 40 s. Browser Run reported Chrome 152.0.7977.64. The throwaway code is on the `spike/browser-run` branch.

## Every protocol call in the method check was answered without error

| Call | Result |
|---|---|
| Version, new context, new target, attach in flat mode, auto-attach | Worked |
| Script on new document in a named world | Accepted; that it ran was not checked |
| Isolated world and evaluate | Worked |
| Response body, resource content, browser-side load read as a stream | All three returned the 577-byte test page |
| Request interception and continue | Worked |
| DOM with pierce, DOM snapshot, MHTML snapshot, screenshot | Answered |
| Device emulation; set and read cookies; disable `document.cookie` | Accepted |
| Page scripts disabled | The page script did not run; our isolated world still read the page |

The test page was small and had no frames. Attaching to cross-origin frames, cookie blocking on the wire and body retention for large pages are untested.

## Messages up to 31 MiB pass, and larger ones fail

| Direction | Sizes tried (MiB of text) | Result |
|---|---|---|
| Browser to Worker | 1, 10, 20, 31 | Passed, within 1.8 s, timed after the connection opened and including page creation |
| Browser to Worker | 33, 40, 64 | Error: "CDP message exceeds 32 MiB limit" |
| Worker to browser | 10, 31 | Passed; 31 MiB took 20 s |
| Worker to browser | 33 | No answer within 40 s |

CDP is the Chrome DevTools Protocol. Recommendation: read in chunks of 8 MiB or less, and never send large payloads into the browser.

## Loopback was blocked, and three other private addresses returned 403

| Address | Result |
|---|---|
| `127.0.0.1`, `localhost`, `[::1]` | `net::ERR_BLOCKED_BY_ADMINISTRATOR` |
| `10.0.0.1`, `192.168.0.1`, `169.254.169.254` | HTTP status 403; no body was read, so what answered is unknown |

This covers only direct navigation. Public names that resolve to private addresses, redirects, name rebinding, subresources, WebSockets and other private ranges are untested. It is not evidence of protection against them.

## Not tested

- The connection from outside Cloudflare, which needs an API token.
- Worker memory and processing time on large pages.
- Cost on the invoice. The use was far below the 10 included browser hours, so no extra charge is expected.
