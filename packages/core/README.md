# @packmein/core

`@packmein/core` holds only error types. Installing it will not let you save a web page, and no other packmein package can do that yet.

[packmein](https://github.com/permpress/packmein) is meant to save a web page, as rendered, into a single HTML file you can read offline. As of December 2026, its engine is at an early start, and anything here may change.

## The package exports an error class and its codes

```ts
import { ERROR_CODES, type ErrorCode, PackmeinError } from '@packmein/core'

const error = new PackmeinError('ABORTED', 'the capture was cancelled')
const code: ErrorCode = error.code // 'ABORTED'
console.log(ERROR_CODES.includes(code)) // true
```

## Only Node and Bun have been tested

The package requires Node 24 or later. Its source is tested on Node and Bun, and the built package is import-checked on Node. Web pages and Cloudflare Workers are untested.

## License

MIT. The package includes the license text.
