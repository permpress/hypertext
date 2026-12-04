import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { compareResources } from '../src/compare.ts'
import { declarationsOf, fontFacesOf } from '../src/css.ts'
import { FIXTURES_ROOT } from '../src/manifest.ts'
import { checkOffline } from '../src/open-offline.ts'
import { type PageResources, readLiveResources, readSavedResources } from '../src/resources.ts'
import { startFixtureServer } from '../src/server.ts'
import {
  FIXTURE_RESOURCE_THRESHOLDS,
  failedScores,
  REAL_PAGE_RESOURCE_THRESHOLDS,
} from '../src/thresholds.ts'
import { BROWSER_TEST, scratchPages, serving } from './offline-helpers.ts'

const NAMES = ['image', 'font', 'stylesheet']
const savedPath = (name: string) => join(FIXTURES_ROOT, name, 'saved.html')
const savedHtml = (name: string) => readFile(savedPath(name), 'utf8')
const pngData = async (file: string) =>
  `data:image/png;base64,${(await readFile(join(FIXTURES_ROOT, 'image', file))).toString('base64')}`

const use = (hash: string, weight: number, kind: 'image' | 'font' = 'image') => ({
  kind,
  hash,
  weight,
})
const page = (uses: PageResources['uses'], declarations: string[] = []): PageResources => ({
  uses,
  declarations,
  uniqueBytes: 0,
})

test('declarations are normalized and leave out what a saved file rewrites', () => {
  const css = `/* c */ @import url("a.css");
    @font-face { font-family: F; src: url(f.ttf) }
    .A  h1 { Color : red ; background: url("x.png") no-repeat }`
  assert.deepEqual(declarationsOf(css), ['.A h1{color:red}', '.A h1{background:url() no-repeat}'])
})

test('declarations are read whole around semicolons and braces in values', () => {
  const css = `.a{background:url(data:image/png;base64,AAA) no-repeat; color:red}
    .b{content:";}"; margin:0 ! important}
    @import url("data:text/css;base64,AAAA"); .c{--Foo:1}`
  assert.deepEqual(declarationsOf(css), [
    '.a{background:url() no-repeat}',
    '.a{color:red}',
    '.b{content:";}"}',
    '.b{margin:0 !important}',
    '.c{--Foo:1}',
  ])
})

test('declarations keep the condition of an at-rule, and leave out nested rules', () => {
  const css = '@media (max-width:1px){.a{b:c}} .d{e:f; .g{h:i}} @keyframes k{from{a:b}}'
  assert.deepEqual(declarationsOf(css), [
    '@media (max-width:1px) .a{b:c}',
    '.d{e:f}',
    '@keyframes k from{a:b}',
  ])
})

test('font faces are read with their family and addresses, and not from comments', () => {
  const css = `/* @font-face{font-family:Gone;src:url(g.ttf)} */
    @media print { @font-face { font-family: "Two Words"; src: url(a.woff2) format("woff2"), url('b.ttf') } }`
  assert.deepEqual(fontFacesOf(css), [{ family: 'Two Words', addresses: ['a.woff2', 'b.ttf'] }])
})

test('lost weight lowers resources, and what the saved page adds does not', () => {
  const reference = page([use('a', 300), use('b', 100)])
  assert.equal(compareResources(reference, page([use('a', 1)])).resources, 0.75)
  assert.equal(compareResources(reference, page([use('b', 1)])).resources, 0.25)
  assert.equal(
    compareResources(reference, page([use('a', 1), use('b', 1), use('c', 9)])).resources,
    1,
  )
})

test('an image shown twice must be kept twice, and a font is not an image', () => {
  const reference = page([use('a', 100), use('a', 100)])
  assert.equal(compareResources(reference, page([use('a', 100)])).resources, 0.5)
  const font = compareResources(page([use('a', 100, 'font')]), page([use('a', 100)]))
  assert.equal(font.resources, 0)
})

test('the heaviest copy is the one kept, and resources of no weight are counted', () => {
  const reference = page([use('a', 100), use('a', 300)])
  assert.equal(compareResources(reference, page([use('a', 1)])).resources, 0.75)
  assert.equal(
    compareResources(page([use('a', 0), use('b', 0)]), page([use('a', 0)])).resources,
    0.5,
  )
})

test('a page with nothing to keep scores 1, and style declarations are counted by share', () => {
  assert.deepEqual(compareResources(page([]), page([])), { resources: 1, styles: 1 })
  assert.equal(compareResources(page([], ['a{b:c}', 'd{e:f}']), page([], ['a{b:c}'])).styles, 0.5)
})

test('fixture thresholds fail any loss, real page thresholds allow a little', () => {
  const scores = { resources: 0.995, styles: 0.995 }
  assert.equal(failedScores(scores, FIXTURE_RESOURCE_THRESHOLDS).length, 2)
  assert.deepEqual(failedScores(scores, REAL_PAGE_RESOURCE_THRESHOLDS), [])
  const lossy = failedScores({ resources: 0.9, styles: 1 }, REAL_PAGE_RESOURCE_THRESHOLDS)
  assert.match(lossy[0] ?? '', /resources/)
})

for (const name of NAMES) {
  test(
    `the saved file of "${name}" passes the offline check and every resource score`,
    BROWSER_TEST,
    async () => {
      assert.deepEqual(await checkOffline(savedPath(name)), [])
      const server = await startFixtureServer()
      try {
        const live = await readLiveResources(
          `${server.origins[0]}/${name}/page.html`,
          server.origins,
        )
        assert.ok(live.uses.length + live.declarations.length > 0, `${name} reads as empty`)
        const scores = compareResources(live, await readSavedResources(savedPath(name)))
        assert.deepEqual(failedScores(scores, FIXTURE_RESOURCE_THRESHOLDS), [])
        // Two reads of one page must not differ, or a threshold below 1 would be needed.
        const again = await readLiveResources(
          `${server.origins[0]}/${name}/page.html`,
          server.origins,
        )
        assert.deepEqual(again, live)
      } finally {
        await server.close()
      }
    },
  )
}

const { write } = scratchPages()

/** Scores the saved HTML against the live page of the fixture `name`. */
async function scoresOfChanged(name: string, html: string) {
  const server = await startFixtureServer()
  try {
    const live = await readLiveResources(`${server.origins[0]}/${name}/page.html`, server.origins)
    return compareResources(live, await readSavedResources(await write(html)))
  } finally {
    await server.close()
  }
}

/** The pieces of each saved file that can be taken out, each as the text to cut. */
const CUTS: Record<string, (html: string) => string[]> = {
  image: (html) => html.match(/<img [^>]*>\n/g) ?? [],
  font: (html) => html.match(/@font-face \{[^}]*\}\n/g) ?? [],
  stylesheet: (html) => html.match(/^[:.\w][^\n]*\{[^}\n]*\}\n/gm) ?? [],
}

for (const name of NAMES) {
  test(`deleting each image, font and rule of "${name}" fails a score`, BROWSER_TEST, async () => {
    const html = await savedHtml(name)
    const cuts = CUTS[name]?.(html) ?? []
    assert.ok(cuts.length > 0, `nothing to cut from "${name}"`)
    for (const cut of cuts) {
      const scores = await scoresOfChanged(name, html.replace(cut, ''))
      assert.ok(
        failedScores(scores, FIXTURE_RESOURCE_THRESHOLDS).length > 0,
        `cutting ${cut.slice(0, 40)} went unnoticed`,
      )
    }
  })
}

test('an image of another size fails and does not crash', BROWSER_TEST, async () => {
  const html = await savedHtml('image')
  const stripes = await pngData('stripes.png')
  const swapped = html.replace(stripes, await pngData('quarters.png'))
  assert.notEqual(swapped, html)
  const scores = await scoresOfChanged('image', swapped)
  assert.ok(scores.resources < 1)
})

test('a font that fails to load fails', BROWSER_TEST, async () => {
  const html = await savedHtml('font')
  const broken = html.replace(
    /url\(data:font\/ttf;base64,[^)]*\)/,
    'url(data:font/ttf;base64,AAAA)',
  )
  assert.notEqual(broken, html)
  assert.ok((await scoresOfChanged('font', broken)).resources < 1)
})

test('an image used only in a shadow tree or a frame is measured', BROWSER_TEST, async () => {
  const image = `<img src="${await pngData('quarters.png')}" width="40" height="40" alt="">`
  const files = { 'inside.html': `<!doctype html><html><body>${image}</body></html>` }
  const cases = [
    {
      where: 'a shadow tree',
      body: `<div><template shadowrootmode="open">${image}</template></div>`,
    },
    { where: 'a frame', body: '<iframe src="{{ORIGIN_B}}/scratch/inside.html"></iframe>' },
  ]
  for (const { where, body } of cases)
    await serving({ body, files }, async (server, url) => {
      const live = await readLiveResources(url, server.origins)
      const [shown] = live.uses
      assert.equal(shown?.kind, 'image', where)
      assert.equal(shown?.weight, 1600, where)
      const without = await readSavedResources(
        await write('<!doctype html><html><body></body></html>'),
      )
      assert.equal(compareResources(live, without).resources, 0, where)
    })
})
