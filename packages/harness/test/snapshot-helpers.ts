// What the tests of the page route share: how a host wraps the two scripts, and how records are
// read back as a tree to compare with the tree that Chrome reports.
import { randomUUID } from 'node:crypto'
import { INJECTED_SCRIPT, INSTALL_SCRIPT, type InstallMode, type WalkResult } from '@packmein/browser'
import type { CaptureRecord, NodeOp, Report } from '@packmein/core'
import type { TrueElement, TrueNode } from '../src/in-chrome.ts'

/** A name that a page cannot know before it runs. */
export const randomHookName = (): string => `pm_${randomUUID().replaceAll('-', '')}`

/** INSTALL_SCRIPT with the two values that a host gives it, as parameters, so that no global holds them. */
export const installScript = (mode: InstallMode, hook: string): string =>
  `((PACKMEIN_MODE, PACKMEIN_HOOK) => {\n${INSTALL_SCRIPT}\n})(${JSON.stringify(mode)}, ${JSON.stringify(hook)})`

/** An expression whose value is the object that `INJECTED_SCRIPT` makes. */
export const injectedExpression = (hook: string): string =>
  `((PACKMEIN_HOOK) => (${INJECTED_SCRIPT}))(${JSON.stringify(hook)})`

export const walkExpression = (hook: string, options = '{}'): string =>
  `JSON.stringify((${injectedExpression(hook)}).walk(${JSON.stringify(options)}))`

export const runExpression = (hook: string, options = '{}'): string =>
  `(${injectedExpression(hook)}).run(${JSON.stringify(options)})`

export interface RunResult {
  chunks: string[]
  report: Report
}

export const bytesOf = ({ chunks }: RunResult): Buffer => Buffer.from(chunks.join(''), 'base64')

export const parseWalk = (json: unknown): WalkResult => JSON.parse(String(json)) as WalkResult

const isOp = (record: CaptureRecord): record is Extract<CaptureRecord, { kind: 'nodes' }> =>
  record.kind === 'nodes'

/** The light tree that records describe, in the shape of `readTrueTree`. */
export function treeOfRecords(records: readonly CaptureRecord[]): TrueElement {
  const ops: NodeOp[] = records.filter(isOp).flatMap(({ ops: batch }) => batch)
  const nodes = new Map<number, TrueNode>()
  let root: TrueElement | undefined
  for (const op of ops) {
    if (op.op === 'shadow') continue
    const node: TrueNode =
      op.op === 'text'
        ? op.text
        : {
            name: op.name,
            attributes: op.attributes.map(({ name, value }) => [name, String(value)]),
            children: [],
          }
    nodes.set(op.id, node)
    const parent = nodes.get(op.parent)
    if (typeof parent === 'object') parent.children.push(node)
    else if (typeof node === 'object') root = node
  }
  if (root === undefined) throw new Error('the records hold no element')
  return root
}
