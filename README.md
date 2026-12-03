# packmein

Save a web page, as rendered, into a single HTML file you can read offline.

**Status: early design. There is no working code yet.**

## Goals

- Capture a full page as one self-contained `.html` file
- Control how the page is loaded: JavaScript on or off, cookie handling, viewport and more
- Use it as a library in Node and Bun, from the command line, and later in the browser as an extension

## Contributing

Start with [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md). Everything written down lives in [docs/](docs/README.md).

packmein's code will be written from web standards, browser documentation and plain-language research notes. Please don't copy or port code from AGPL or GPL projects, including SingleFile, and don't add them as dependencies. The [license decision](docs/decisions/0002-mit-clean-implementation.md) and [source-reading decision](docs/decisions/0003-read-copyleft-source-for-ideas.md) explain why.

## License

[MIT](LICENSE)
