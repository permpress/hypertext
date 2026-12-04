import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { loadFixtures } from '../src/manifest.ts'
import { htmlDocument } from '../src/planted.ts'
import { readLiveText, readSavedText, visibleText } from '../src/reference.ts'
import { startFixtureServer } from '../src/server.ts'
import { BROWSER_TEST, serving } from './offline-helpers.ts'

/** Serves one page made of this body and head, and reads its text live and from a saved copy. */
async function readBoth(body: string, head = ''): Promise<{ live: string[]; saved: string[] }> {
  const root = await mkdtemp(join(tmpdir(), 'packmein-reference-test-'))
  try {
    await mkdir(join(root, 'scratch'))
    const file = join(root, 'scratch', 'page.html')
    await writeFile(file, htmlDocument(body, head))
    const server = await startFixtureServer(root)
    try {
      const live = await readLiveText(`${server.origins[0]}/scratch/page.html`, server.origins)
      return { live, saved: await readSavedText(file) }
    } finally {
      await server.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

async function textOf(body: string, head?: string): Promise<string[]> {
  const { live, saved } = await readBoth(body, head)
  assert.deepEqual(saved, live)
  return live
}

test('each fixture reads as its manifest says', BROWSER_TEST, async () => {
  const server = await startFixtureServer()
  try {
    for (const { name, entry, routes } of await loadFixtures()) {
      const live = await readLiveText(`${server.origins[0]}/${name}/${entry}`, server.origins)
      assert.deepEqual(live, routes.chrome.text, name)
    }
  } finally {
    await server.close()
  }
})

test('text hidden by an attribute or a style is left out', BROWSER_TEST, async () => {
  const shown = await textOf(`
    <p>Shown</p>
    <p hidden>Hidden by attribute</p>
    <p style="display:none">Hidden by display</p>
    <p style="visibility:hidden">Hidden by visibility <span style="visibility:visible">Back</span></p>
    <div style="opacity:0"><p>Hidden by opacity</p></div>
    <p style="content-visibility:hidden">Hidden by content-visibility</p>`)
  assert.deepEqual(shown, ['Shown', 'Back'])
})

test('text folded in a closed details or under until-found is left out', BROWSER_TEST, async () => {
  const shown = await textOf(`
    <details><summary>Closed</summary>Folded text</details>
    <details open><summary>Open</summary>Unfolded text</details>
    <div hidden="until-found">Found when searched</div>`)
  assert.deepEqual(shown, ['Closed', 'Open', 'Unfolded text'])
})

test(
  'white space is collapsed and markers and field values are no text',
  BROWSER_TEST,
  async () => {
    const shown = await textOf(`
    <ul><li>  Spaced
      out  </li></ul>
    <input value="Typed"><textarea>Written</textarea>`)
    assert.deepEqual(shown, ['Spaced out'])
  },
)

test(
  'open and nested shadow trees are read in the order the slots give',
  BROWSER_TEST,
  async () => {
    const shown = await textOf(`
    <div><template shadowrootmode="open">
      <p>Before</p><slot></slot>
      <div><template shadowrootmode="open"><p>Nested</p></template></div>
      <p>After</p>
    </template><p>Slotted</p></div>`)
    assert.deepEqual(shown, ['Before', 'Slotted', 'Nested', 'After'])
  },
)

test('the text of a frame stands where its element does', BROWSER_TEST, async () => {
  const shown = await textOf(`<p>Before</p><iframe srcdoc="<p>Inside</p>"></iframe><p>After</p>`)
  assert.deepEqual(shown, ['Before', 'Inside', 'After'])
})

test('a frame that is hidden shows no text', BROWSER_TEST, async () => {
  const shown = await textOf(`<p>Shown</p>
    <iframe srcdoc="<p>Display none</p>" style="display:none"></iframe>
    <iframe srcdoc="<p>Visibility hidden</p>" style="visibility:hidden"></iframe>
    <iframe srcdoc="<p>Opacity zero</p>" style="opacity:0"></iframe>`)
  assert.deepEqual(shown, ['Shown'])
})

const OTHER_ORIGIN_FRAME = '<p>Outer</p><iframe src="{{ORIGIN_B}}/scratch/inside.html"></iframe>'

test('a frame that goes to another page is read as it ends', BROWSER_TEST, async () => {
  const files = {
    'inside.html': htmlDocument(
      `<p>First</p><script>setTimeout(() => location.href = '{{ORIGIN_A}}/scratch/second.html', 300)</script>`,
    ),
    'second.html': htmlDocument('<p>Second</p>'),
  }
  await serving({ body: OTHER_ORIGIN_FRAME, files }, async (server, url) => {
    assert.deepEqual(await readLiveText(url, server.origins), ['Outer', 'Second'])
  })
})

test('a frame that the page removes is left out', BROWSER_TEST, async () => {
  const body = `${OTHER_ORIGIN_FRAME}<script>onload = () => setTimeout(() => document.querySelector('iframe').remove(), 300)</script>`
  const files = { 'inside.html': htmlDocument('<p>Inside</p>') }
  await serving({ body, files }, async (server, url) => {
    assert.deepEqual(await readLiveText(url, server.origins), ['Outer'])
  })
})

test('a frame that is shown and has no page read fails', () => {
  const snapshot = {
    strings: ['IFRAME', 'visible', '1', 'visible'],
    documents: [
      {
        nodes: {
          nodeType: [1],
          nodeName: [0],
          nodeValue: [-1],
          backendNodeId: [7],
          currentSourceURL: { index: [], value: [] },
          inputValue: { index: [], value: [] },
          textValue: { index: [], value: [] },
          inputChecked: { index: [] },
          optionSelected: { index: [] },
          contentDocumentIndex: { index: [], value: [] },
          parentIndex: [-1],
          attributes: [[]],
        },
        layout: { nodeIndex: [0], bounds: [[0, 0, 1, 1]], styles: [[1, 2, 3, 3]], text: [-1] },
      },
    ],
  }
  assert.throws(() => visibleText({ snapshot, frames: new Map() }), /iframe that was not read/)
})

test(
  'a finished fade shows its text and an endless one reads the same twice',
  BROWSER_TEST,
  async () => {
    const head = `<style>
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    .forwards { animation: fade 0.3s forwards }
    .plain { animation: fade 0.3s }
    .endless { animation: fade 1s infinite alternate }</style>`
    const body = `<p class="forwards">Forwards</p><p class="plain">Plain</p><p class="endless">Endless</p>`
    const first = await textOf(body, head)
    assert.deepEqual(first, ['Forwards', 'Plain'])
    assert.deepEqual(await textOf(body, head), first)
  },
)

test('a negative delay and a cancelled animation do not break the read', BROWSER_TEST, async () => {
  const head = `<style>
    @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
    .early { animation: fade 1s -2s forwards }
    .fading { transition: opacity 5s }</style>`
  const body = `<p class="early">Early</p><p class="fading" id="gone">Cancelled</p><p>Plain</p>
    <script>
      const gone = document.getElementById('gone')
      requestAnimationFrame(() => { gone.style.opacity = '0'; requestAnimationFrame(() => gone.remove()) })
    </script>`
  assert.deepEqual(await textOf(body, head), ['Early', 'Plain'])
})

test('a path that is no file fails', BROWSER_TEST, async () => {
  await assert.rejects(readSavedText(tmpdir()), /not a regular file/)
})
