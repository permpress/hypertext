// Reads the parts of a style sheet that two pages are compared by: its declarations and its fonts.
// It knows strings, parentheses and braces, which is enough to read `url(data:...;base64,...)` and
// `content: ";"` whole, and not the rest of the grammar.

const squeeze = (text: string): string => text.replace(/\s+/g, ' ').trim()

/** Drops each comment that is not inside a string. */
function withoutComments(css: string): string {
  let quote = ''
  let kept = ''
  for (let at = 0; at < css.length; at += 1) {
    const char = css[at] ?? ''
    if (quote) {
      kept += char
      if (char === '\\') kept += css[++at] ?? ''
      else if (char === quote) quote = ''
    } else if (char === '/' && css[at + 1] === '*') {
      const end = css.indexOf('*/', at + 2)
      at = end < 0 ? css.length : end + 1
      kept += ' '
    } else {
      if (char === '"' || char === "'") quote = char
      kept += char
    }
  }
  return kept
}

/** What stands before a `;` or a `{...}`, and the text between the braces if there are any. */
interface Item {
  prelude: string
  block: string | undefined
}

/** The items at the top level of `css`: statements that end in `;` and rules that hold a block. */
function itemsOf(css: string): Item[] {
  const items: Item[] = []
  let start = 0
  let quote = ''
  let parens = 0
  let braces = 0
  let blockStart = -1
  for (let at = 0; at < css.length; at += 1) {
    const char = css[at] ?? ''
    if (quote) {
      if (char === '\\') at += 1
      else if (char === quote) quote = ''
    } else if (char === '"' || char === "'") quote = char
    else if (char === '(') parens += 1
    else if (char === ')') parens = Math.max(0, parens - 1)
    else if (char === '{' && parens === 0) {
      if (braces === 0) blockStart = at
      braces += 1
    } else if (char === '}' && parens === 0 && braces > 0) {
      braces -= 1
      if (braces === 0) {
        items.push({ prelude: css.slice(start, blockStart), block: css.slice(blockStart + 1, at) })
        start = at + 1
      }
    } else if (char === ';' && parens === 0 && braces === 0) {
      items.push({ prelude: css.slice(start, at), block: undefined })
      start = at + 1
    }
  }
  if (squeeze(css.slice(start)) !== '') items.push({ prelude: css.slice(start), block: undefined })
  return items
}

/** A declaration as `property:value`, in one spelling: what a saved file rewrites is left out. */
function normalized(declaration: string): string | undefined {
  const colon = declaration.indexOf(':')
  if (colon < 0) return undefined
  const property = squeeze(declaration.slice(0, colon))
  // A custom property keeps its case, as two that differ in it are two properties.
  const name = property.startsWith('--') ? property : property.toLowerCase()
  const value = squeeze(declaration.slice(colon + 1))
    .replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, 'url()')
    .replace(/\s*!\s*important$/i, ' !important')
  return name === '' ? undefined : `${name}:${value}`
}

function collectDeclarations(css: string, prefix: string, found: string[]): void {
  for (const { prelude, block } of itemsOf(css)) {
    const head = squeeze(prelude)
    if (block === undefined) continue
    if (head.startsWith('@')) {
      // A condition, a layer or a name of animation is part of what a declaration is under.
      if (!/^@font-face/i.test(head)) collectDeclarations(block, `${prefix}${head} `, found)
      continue
    }
    // A rule inside this rule is not read: only the statements of its own.
    for (const statement of itemsOf(block)) {
      const declaration = statement.block === undefined ? normalized(statement.prelude) : undefined
      if (declaration) found.push(`${prefix}${head}{${declaration}}`)
    }
  }
}

/**
 * The declarations of the rules of a style sheet, each as `selector{property:value}`, with the
 * condition of an at-rule that holds the rule before it. Addresses in values are dropped, `@import`
 * and `@font-face` are not read, and a rule nested in a rule is left out.
 */
export function declarationsOf(css: string): string[] {
  const found: string[] = []
  collectDeclarations(withoutComments(css), '', found)
  return found
}

const unquote = (text: string): string => text.trim().replace(/^(["'])(.*)\1$/, '$2')

export interface FontFace {
  /** The family, as written, without quotes. */
  family: string
  /** Each address that the rule's `src` names, as written. */
  addresses: string[]
}

function collectFontFaces(css: string, found: FontFace[]): void {
  for (const { prelude, block } of itemsOf(css)) {
    const head = squeeze(prelude)
    if (block === undefined || !head.startsWith('@')) continue
    if (!/^@font-face/i.test(head)) {
      collectFontFaces(block, found)
      continue
    }
    const properties = new Map(
      itemsOf(block).map(({ prelude: text }) => [
        squeeze(text.slice(0, Math.max(text.indexOf(':'), 0))).toLowerCase(),
        text.slice(text.indexOf(':') + 1),
      ]),
    )
    const family = unquote(properties.get('font-family') ?? '')
    const addresses = [...(properties.get('src') ?? '').matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g)]
    if (family !== '')
      found.push({ family, addresses: addresses.map(([, , address = '']) => address) })
  }
}

/** The `@font-face` rules of a style sheet, those inside a condition included. */
export function fontFacesOf(css: string): FontFace[] {
  const found: FontFace[] = []
  collectFontFaces(withoutComments(css), found)
  return found
}
