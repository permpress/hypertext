import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { listFiles } from '../src/files.ts'
import { FIXTURES_ROOT, loadFixtures } from '../src/manifest.ts'

// Reads markup only. What styles hide, and the order across files or through a slot, need a browser.
// The patterns suit these small hand-written pages; they are not an HTML parser, and they refuse a
// hidden element that holds another of its own name.
const HIDDEN = /<([\w-]+)\b[^<>]*\shidden(?=[\s=/>])[^<>]*>([\s\S]*?)<\/\1>/g

// Quoted values go first, so that a class named "hidden" is not read as the attribute.
const withoutValues = (html: string) =>
  html.replace(/<[^<>]*>/g, (tag) => tag.replace(/=\s*("[^"]*"|'[^']*')/g, '=""'))

function bodyText(html: string): string {
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)?.[1] ?? ''
  const read = body
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/g, ' ')
  return (
    withoutValues(read)
      // A template shows nothing unless it declares a shadow tree.
      .replace(/<template(?![^<>]*\sshadowrootmode)[^<>]*>([\s\S]*?)<\/template>/g, (_, inner) => {
        if (inner.includes('<template')) throw new Error('nested <template>')
        return ' '
      })
      .replace(HIDDEN, (_, name: string, inner: string) => {
        if (new RegExp(`<${name}[\\s/>]`).test(inner)) throw new Error(`nested hidden <${name}>`)
        return ' '
      })
      .replace(/<[^<>]*>/g, ' ')
      .replace(/\s+/g, ' ')
  )
}

async function pages(name: string): Promise<string[]> {
  const folder = join(FIXTURES_ROOT, name)
  const files = (await listFiles(folder)).filter((file) => file.endsWith('.html'))
  return Promise.all(files.map((file) => readFile(join(folder, file), 'utf8')))
}

function inOrder(text: string, lines: string[]): boolean {
  let from = 0
  return lines.every((line) => {
    const at = text.indexOf(line, from)
    from = at + line.length
    return at >= 0
  })
}

test('titles, hidden elements, styles and attributes are not body text', () => {
  const html = `<title>Title</title><body><style>p::after { content: "Style" }</style>
    <p hidden>Hidden <b>words</b></p><!-- Comment --><img alt="Alt"><p>Shown</p></body>`
  assert.equal(bodyText(html).trim(), 'Shown')
})

test('hidden custom elements and plain templates are left out, and a class is not hidden', () => {
  const html = `<body><my-el hidden>Custom</my-el><template><p>Inert</p></template>
    <p class="x hidden ">Shown</p></body>`
  assert.equal(bodyText(html).trim(), 'Shown')
})

test('a hidden element nested in its own kind is refused rather than misread', () => {
  assert.throws(() => bodyText('<body><div hidden><div>a</div>Leak</div></body>'), /nested/)
  const templates = '<body><template><template></template>Leak</template></body>'
  assert.throws(() => bodyText(templates), /nested/)
})

test('lines out of order are noticed', () => {
  assert.equal(inOrder('one two', ['one', 'two']), true)
  assert.equal(inOrder('one two', ['two', 'one']), false)
  assert.equal(inOrder('one', ['one', 'one']), false)
})

test('the text each manifest expects is in the body of its pages', async () => {
  for (const { name, routes } of await loadFixtures()) {
    const texts = (await pages(name)).map(bodyText)
    for (const line of Object.values(routes).flatMap((route) => route.text))
      assert.ok(
        texts.some((text) => text.includes(line)),
        `${name}: ${line}`,
      )
  }
})

test('a single-page fixture lists its text in the order of its markup', async () => {
  for (const { name, routes } of await loadFixtures()) {
    const [html = '', ...others] = await pages(name)
    // A slot shows the page's own text between the lines of the shadow tree.
    if (others.length > 0 || html.includes('<slot')) continue
    for (const [route, { text }] of Object.entries(routes))
      assert.ok(inOrder(bodyText(html), text), `${name}, ${route}`)
  }
})
