# @packmein/core

`@packmein/core` holds the types, error codes and first engine step that packmein builds on: capture records, options, the report, hooks, size limits and a serializer for one frame. Installing it will not let you save a web page, and no other packmein package can do that yet.

[packmein](https://github.com/permpress/packmein) is meant to save a web page, as rendered, into a single HTML file you can read offline. As of December 2026, its engine is at an early start, and anything here may change.

## The package exports types, limits and an error class

The types describe the records a capture route emits (nodes, styles, element state, frames and resources, with bytes only in chunks), the `CaptureOptions` a caller passes, the `Report` a capture returns and the hooks a host supplies. `RECORD_LIMITS` holds the size limits, `boundsViolation(item)` says why an item breaks them, `OPTION_DEFAULTS` holds the option defaults that the plan states, and `LOSS_CODES` lists the loss codes in use. The limits are provisional. `AbortSignalLike` stands in for `AbortSignal`, which core's compiler settings do not declare, so core imports no browser or Node interface.

```ts
import { boundsViolation, RECORD_LIMITS } from '@packmein/core'

const chunk = {
  kind: 'chunk',
  handle: 'r1',
  index: 0,
  data: new Uint8Array(RECORD_LIMITS.chunkBytes + 1),
  last: true,
} as const
console.log(boundsViolation(chunk)) // 'chunk 0 of resource "r1" holds 262145 bytes, over 262144'
```

The error class and its codes:

```ts
import { ERROR_CODES, type ErrorCode, PackmeinError } from '@packmein/core'

const error = new PackmeinError('ABORTED', 'the capture was cancelled')
const code: ErrorCode = error.code // 'ABORTED'
console.log(ERROR_CODES.includes(code)) // true
```

## The serializer turns one frame of records into a document skeleton

`serializeFrame(frame, ops, context)` writes the HTML of one frame and the tree a correct parser must read from it. It drops scripts, event handlers, remote addresses, styles and form state, and reports each loss. A resource it keeps becomes a `data:` address that holds a random token, which a later step replaces with the resource's base64. It writes nesting that HTML cannot express as recorded, so a verifier rejects it. `chooseTokenPrefix` draws the random prefix of the tokens, and `createTokenCounter` numbers them. Shadow roots and frames are not written yet.

## Only Node and Bun have been tested

The package requires Node 24 or later. Its source is tested on Node and Bun, and the built package is import-checked on Node. Web pages and Cloudflare Workers are untested.

## License

MIT. The package includes the license text.
