# packmein

Save a web page, as rendered, into a single HTML file you can read offline.

**Status: early design. There is no working code yet.**

## Goals

- Capture a full page as one self-contained `.html` file
- Control how the page is loaded: JavaScript on or off, cookie handling, viewport and more
- Use it as a library in web pages, Node, Bun and Cloudflare Workers, from the command line, and later as a browser extension

## Install: nothing is published yet

No packmein package is on npm, so the commands below do not work yet. Once the first release is out, `@packmein/core` will install with your package manager:

```sh
npm install @packmein/core
pnpm add @packmein/core
bun add @packmein/core
```

`@packmein/core` holds only the error types. Installing it will not let you save a page.

## Runtime support: no runtime can save a page yet

Browsers, Node, Bun and Cloudflare Workers are all targets. As of December 2026, tests cover only the error types, on Node and Bun.

| Runtime | `@packmein/core` today | Planned for saving pages |
|---|---|---|
| Node 24 or later | Tested | `@packmein/node` and a command line, `@packmein/cli` |
| Bun | Tested with Bun 1.4.4 | The same two packages |
| Browser (inside a web page) | Not tested in a browser | `@packmein/browser`; an extension later |
| Cloudflare Workers | Not tested | `@packmein/workers` |

`core` is written without Node or browser interfaces, so we expect it to run in all four. The [v1 plan](docs/plans/packmein-v1.md) describes each planned package.

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Everything written down lives in [docs/](docs/README.md).

packmein's code will be written from web standards, browser documentation and plain-language research notes. Please don't copy or port code from AGPL or GPL projects, including SingleFile, and don't add them as dependencies. The [license decision](docs/decisions/0002-mit-clean-implementation.md) and [source-reading decision](docs/decisions/0003-read-copyleft-source-for-ideas.md) explain why.

## License

[MIT](LICENSE)
