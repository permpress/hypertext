# Large resources fit in the packer, and the cheap way tried to verify them is unsafe

As of December 2026. Experiment E4, run on 2026-12-03. Code and raw results are in `spikes/large-page-memory/` on branch `spike/e4-large-page-memory` (commit `2ddff3b`), which is never merged.

## The answer is partly: change the record format and the verification step

The pass condition, peak memory recorded for stated page, resource and asset sizes, is met. The question gets a "partly".

| Part | Result | Evidence |
|---|---|---|
| Record stream and spooling packer | Pass | Up to 200 MiB of output and about 1 million nodes; Node finished under a 16 MiB heap cap in every case |
| parse5 tree over the final file | Fail for large pages | 50 MiB single asset needed a 384 MiB heap cap; 200 MiB needed 1,024 MiB |
| parse5 stream or SAX (event-style) parser over the final file | Fail | A 200 MiB asset took 3,101 to 3,686 MiB and 101 to 276 s |
| parse5 tree after eliding base64 | Fail: unsafe as built | Memory was low (heap cap 64 MiB at 100,000 nodes, RSS 187 MiB), but review found two bypasses; fit under 128 MB not shown |
| Memory on deployed Workers | Not shown | Local `wrangler dev` did not enforce 128 MB |

## Verification can stream its input, but a faithful one holds the whole tree

`parse5-parser-stream` accepts chunks and still builds the full tree. `parse5-sax-parser` builds no tree, and its memory stayed flat as node count grew. It does not match the tree parser, and it holds each large token whole.

Recommendation: keep the parse5 tree parser, feed it a skeleton with the base64 removed, and cap the node count. Do not release on a SAX verdict. A SAX verifier would need a proof that the serializer's output grammar parses the same both ways, which this experiment did not attempt.

## The setup was one laptop that was heavily loaded

| Item | Version |
|---|---|
| Machine | Apple M1 Pro, 8 cores, 16 GB, macOS 27.0.1 |
| Node | 24.19.0 |
| Bun | 1.4.4 |
| parse5, parse5-parser-stream, parse5-sax-parser | 8.1.1, 8.1.1, 8.0.1 (MIT) |
| wrangler, workerd | 4.170.0, 1.20261129.1 (local only) |

Load averages ran from 10 to over 100 because other work shared the machine. Treat times as rough. Under memory pressure, macOS can also lower resident set size (RSS, memory held in RAM).

```sh
cd spikes/large-page-memory && npm install
node src/bench.mjs resources    # then: dom, chunks, heap
node src/tokens.mjs             # one large token
node src/faults.mjs             # planted faults and differential; also run with bun
node src/workers-bench.mjs      # wrangler dev --local, fresh runtime per step
E4_ONLY=single-10,dom-10k,dom-50k,dom-100k,dom-250k,dom-500k,many-200 node src/workers-bench.mjs
node src/table.mjs
```

The second Workers command reran cases after the first run crashed in the 200 MiB many-asset pack. The benchmark script had a 150 s limit that was too short, and its helper server did not handle the aborted upload.

### Test pages were synthetic

A record stream carried batched node operations, then resources by handle in chunks of at most 256 KiB. The packer spooled everything, then wrote HTML once, encoding base64 chunk by chunk. "Single" pages hold one large image. "Many" pages hold 100 KiB images. Resource pages also hold about 10,000 nodes.

Peak memory is the maximum RSS from `/usr/bin/time -l`, in MiB, for one fresh process per step. Idle was 53 for Node and 25 for Bun. Small cases are medians of three runs; slow ones ran once.

## Resource bytes cost little in the packer and a lot in an unmodified parser

"Pack in memory" is the shape to avoid. "No re-parse" only reads the output. "Elided" means base64 was replaced before parsing.

| Node 24, peak RSS | Pack | Pack in memory | No re-parse | Tree | Tree stream | SAX | Elided tree | Elided SAX |
|---|---|---|---|---|---|---|---|---|
| Single 10 | 79 | 124 | 63 | 144 | 207 | 296 | 88 | 78 |
| Many 10 | 84 | 134 | 63 | 141 | 115 | 81 | 88 | 77 |
| Single 50 | 95 | 344 | 84 | 401 | 1,054 | 1,051 | 108 | 98 |
| Many 50 | 98 | 352 | 85 | 324 | 227 | 94 | 99 | 78 |
| Single 200 | 136 | 1,170 | 98 | 1,023 | 3,101 | 3,194 | 118 | 107 |
| Many 200 | 114 | 1,055 | 99 | 851 | 252 | 123 | 112 | 93 |
| Font in CSS, 50 | 107 | 344 | 84 | 324 | 1,007 | 263 | 101 | 99 |

| Bun 1.4.4, peak RSS | Pack | Pack in memory | No re-parse | Tree | Tree stream | SAX | Elided tree | Elided SAX |
|---|---|---|---|---|---|---|---|---|
| Single 10 | 65 | 104 | 38 | 97 | 217 | 220 | 65 | 62 |
| Many 10 | 66 | 111 | 38 | 97 | 106 | 78 | 67 | 63 |
| Single 50 | 79 | 325 | 43 | 240 | 1,252 | 1,052 | 71 | 63 |
| Many 50 | 73 | 317 | 45 | 240 | 220 | 85 | 75 | 72 |
| Single 200 | 88 | 1,151 | 47 | 731 | 3,447 | 3,686 | 73 | 71 |
| Many 200 | 81 | 935 | 48 | 646 | 218 | 89 | 68 | 84 |
| Font in CSS, 50 | 76 | 326 | 42 | 260 | 1,113 | 248 | 69 | 66 |

Sizes are MiB of output. The elided tree fed in chunks stayed within 11 MiB of the elided tree on Node. On Bun it reached 175 against 68 on "many 200". macOS "peak memory footprint" was higher than RSS in some large cases, for example 1,244 against 1,023 for the Node tree at 200.

### Large assets make the streaming parsers slow as well as large

| 200 MiB single asset, time | Node | Bun |
|---|---|---|
| Pack | 0.34 s | 0.44 s |
| Tree | 6.9 s | 2.5 s |
| Tree stream | 276 s | 101 s |
| SAX | 233 s | 140 s |
| Elided tree | 0.47 s | 1.0 s |

With a 50 MiB asset on Node, 64 KiB chunks took 16.8 s and about 1.0 GB. Chunks of 1 MiB took 2.3 to 2.6 s and 634 to 793 MiB. One 64 MiB chunk, the whole file, took 4.2 to 4.7 s and 261 to 336 MiB. The earlier resource run took 8.6 to 9.5 s at 64 KiB, so load moved times widely. My reading of the parse5 source is that its input buffer grows until the long token ends.

### One non-Latin-1 character roughly doubled the held tree

On the 50 MiB single asset, the Node heap held after tree parsing was 110 MiB with one curly quote per row and 60 MiB in pure ASCII. The heap caps needed were 384 and 192 MiB. All other record-built pages here included the curly quote.

## Node count sets the memory floor for tree verification

Node counts are elements plus text nodes. Output grew from 0.25 MiB at 10,000 nodes to 25 MiB at 1 million.

| Nodes | Node pack RSS | Node tree RSS | Heap held by tree (Node) | Smallest heap cap: tree / elided tree / SAX | Bun tree RSS | Node SAX RSS |
|---|---|---|---|---|---|---|
| 10,000 | 67 | 79 | 10 | 16 / 16 / 16 | 58 | 68 |
| 50,000 | 87 | 121 | 27 | 32 / 32 / 16 | 99 | 73 |
| 100,000 | 106 | 179 | 47 | 64 / 64 / 16 | 138 | 82 |
| 250,000 | 127 | 311 | 108 | 128 / 128 / 16 | 252 | 86 |
| 500,000 | 138 | 435 | 210 | 384 / 384 / 16 | 449 | 93 |
| 1,000,000 | 187 | 663 | 414 | 768 / 768 / 16 | 728 | 107 |

Heap caps come from `--max-old-space-size`, searched over 16, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1,024 and up. The cap excludes buffers and some externally stored strings, so it understates total memory. Pack in memory shows this: it passed under 16 MiB while using 1.1 GB. At 1 million nodes, both chunked tree variants needed 512 against 768. At 500,000, only the elided chunked tree needed less: 256 against 384.

## One large text node or stylesheet is expensive even without resources

Each file held one token of whitespace-dense filler. Values are the smallest Node heap cap in MiB.

| Token | 1 MiB: tree / SAX | 4 MiB: tree / SAX | 10 MiB: tree / SAX |
|---|---|---|---|
| Text node | 48 / 32 | 192 / 16 | 384 / 16 |
| Stylesheet | 48 / 48 | 128 / 192 | 384 / 384 |
| Plain attribute value | 16 / 16 | 32 / 16 | 32 / 32 |

The throwaway SAX verifier collected each stylesheet whole before checking it. Bun's tree used 706 to 956 MiB (RSS or footprint) on the 10 MiB text node and stylesheet. Elision does not shorten any of these.

A 10 MiB attribute through Node SAX took 10.2 s in 4 KiB chunks and 0.7 s in 64 KiB chunks. The tree parser took 0.4 to 0.8 s.

## Local workerd runs the code but cannot enforce or reliably report memory

A request that held 1,024 MiB of ArrayBuffers succeeded, and so did one holding 1,024 MiB of strings. **Local `wrangler dev` did not enforce the 128 MB limit.** `process.memoryUsage()` returned zeros.

I sampled the `workerd` process RSS from outside every 15 ms or slower. Each step got a fresh runtime, and the spool was a Node server reached over `fetch`, so the store's memory was outside. The starting RSS was 125 to 199 MiB. Holding 1,024 MiB of ArrayBuffers raised RSS by only 183 MiB, so these deltas can badly understate use.

| Rise in `workerd` RSS, MiB | Pack | Tree | Tree stream | SAX | Elided tree | Elided SAX |
|---|---|---|---|---|---|---|
| Single 10 (two runs) | 51, 30 | 75, 0 | 1,276, 1,095 | 1,205, 860 | 25, 13 | 27, 18 |
| Many 10 | 31 | 61 | 71 | 7 | 24 | 18 |
| Single 50 | 65 | 186 | over 1,278, timed out | over 1,261, timed out | 72 | 23 |
| Many 50 | 9 | 217 | 91 | 44 | 12 | 30 |
| Single 200 | 41 | 909 | over 1,227, timed out | over 1,263, timed out | 1 | 0 |
| Many 200 | 9 | 286 | 219 | 72 | 0 | 0 |
| 100,000 nodes | 10 | 58 | 50 | 0 | 53 | 0 |
| 250,000 nodes | 12 | 79 | 96 | 0 | 143 | 2 |
| 500,000 nodes | 5 | 147 | 112 | 14 | 167 | 25 |

A zero means RSS never rose above its starting value. Timeouts were 150 s. Packed outputs for "single 10" and "many 200" had the same byte counts as on Node.

The fetched body arrived in 4 KiB chunks (2,638 for the 10 MiB page), which explains the streaming parsers' blow-up there. Chunk sizes from R2 (Cloudflare object storage) were not measured.

Packing "many 200" took 352 s in local workerd against 3.4 s on Node, under load. The spike makes at least three store requests per resource, 4,608 or more for 1,536 resources. Request limits and CPU time on Workers need a deployed test.

## Elision, event-style parsing and the tree parser all have gaps

The pre-filter replaces each base64 run of 256 characters or more after `;base64,` with a random placeholder. It fails closed unless each placeholder returns in an attribute value, text or comment. The verification rules were a small throwaway set. Node and Bun gave identical results.

| Planted case | Tree and tree stream | SAX | Elided tree | Elided SAX |
|---|---|---|---|---|
| Correct file | accept | accept | accept | accept |
| Script, handler or remote image after a large asset | reject | reject | reject | reject |
| Remote CSS address after a font; handler inside `srcdoc` | reject | reject | reject | reject |
| Elided run that would hide a handler inside a tag name | reject | reject | reject | reject |
| `<select><style><script>` | reject | **accept** | reject | **accept** |
| Remote image or handler inside `<noscript>` | **accept** | **accept** | **accept** | **accept** |

A random test built 100,000 short hostile documents. The tree parser rejected 11,925.

- SAX accepted 58 documents that the tree rejected, and rejected 529 that the tree accepted.
- In this random set the elided tree accepted none that the tree rejected. Hand-built cases in review did, as the next section shows. It rejected 1,366 that the tree accepted; I did not classify all of them.

parse5 treats `noscript` content as text by default. A reader with scripts off should parse it as markup (my reading of the HTML standard; not tried in a browser). The `select` result is parse5 8.1.1 behaviour; browsers were not compared.

### Review found two ways to slip a live handler past the elided check

Both were reproduced on the spike's code on 2026-12-03. In each, `A` stands for 300 letters A.

| Input | Full tree check | Elided tree check |
|---|---|---|
| `<iframe srcdoc="<a=;base64,A/onmouseover=x()>hi">` | Rejects: handler inside `srcdoc` | **Accepts** |
| `<a=;base64,A/onclick=x()>hi</a=><p><b title=";base64,A">1</p>2` | Rejects: handler | **Accepts** |

The removed run swallows `/onclick`, because `/` is a base64 character. In the first case the placeholder counts as found in the outer value while hiding the handler from the inner parse. In the second, the check compares only totals, so a cloned element offsets the lost placeholder.

A possible repair, **proposed and untested:** do not search finished output for base64. Let the packer write its own random placeholders, verify that smaller document, and insert encoded bytes afterwards. Each distinct placeholder must be found in a final value, including inside every parsed `srcdoc`.

## Proposed Workers limits still need a deployed test

These are recommendations from local evidence, to confirm on deployed Workers. The 128 MB is per isolate and shared by concurrent requests.

| Limit | Recommended value | Reason |
|---|---|---|
| Nodes (elements plus text) | 100,000 | Needed a 64 MiB cap; 250,000 needed 128 |
| One text node or stylesheet | 1 MiB | Needed 48 MiB; 4 MiB needed up to 192 |
| One non-base64 attribute value, including `srcdoc` skeleton | 4 MiB | A plain 4 MiB attribute needed 32 MiB; `srcdoc` itself was not measured |
| Resource bytes, single or total | 200 MiB of output was workable for memory | CPU, time and request limits are unmeasured |
| Resource chunk | 256 KiB raw (tried) | Matches the bounded-chunk design |
| Verifications per isolate | One | The limit is shared |

The node and text limits were measured separately. A page at both limits was not tested and may not fit. A page over a limit should fail with a named reason and release nothing. Node and Bun can allow more, but should use the same verification path.

## The record format and verifier should change before the core fixes them

1. Carry every binary as a resource handle with separate bounded chunks. Never put its bytes or base64 in a node record, including `data:` addresses already in the page.
2. Spool raw bytes and encode base64 while writing the output, keeping the 0 to 2 leftover bytes between chunks (done here).
3. Serialize every embedded binary as `;base64,`. Percent-encoded data, such as inline SVG addresses, escapes elision.
4. Give node batches, text, CSS and attribute records a maximum size, and enforce the token limits above during capture. The spike batched nodes but did not cap value size.
5. Send CSS as text segments and resource handles (done here for one font).
6. Proposed, not yet safe: verify a document without the encoded bytes using the parse5 tree parser, with each distinct placeholder required in a final value, including inside `srcdoc`. The elision built here fails this.
7. Never use `SAXParser`, `ParserStream` or a whole-string packer on the unmodified file.
8. Ban `noscript` in output, or unwrap it at capture.
9. Verify anything that can hold markup or script before it becomes base64, such as SVG or document data. Elision hides those bytes from the parser, and the tree parser would not have inspected them either.

## Much remains untested

- Deployed Workers: real memory limit, CPU time, request limits, R2 multipart spooling and cost.
- Concurrent captures in one isolate or process.
- Real pages, real CSS parsing with `css-tree`, and resource fetching or hashing.
- Large `srcdoc` frames, many frames, deep nesting and large prose-like single text nodes.
- The 1 million node case in workerd.
- Re-parsing the verdict cases in any browser.
- Node 26, Linux and any Bun heap cap.
- A complete verification rule set; this one covers only the planted cases.
