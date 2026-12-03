// Builds the pages that tests plant faults in, and reads the list of faults to plant.
import { readFile } from 'node:fs/promises'
import type { FindingKind } from './scan.ts'

const FAULT_LIST = new URL('../files/faulty/planted.json', import.meta.url)

export const htmlDocument = (body: string, head = ''): string =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`

const attributeValue = (text: string): string =>
  text.replaceAll('&', '&amp;').replaceAll('"', '&quot;')

export const frame = (document: string): string =>
  `<iframe sandbox="" srcdoc="${attributeValue(document)}"></iframe>`

// Not a real credential: tests plant it, and the fault list holds it, for the checks to find.
export const PLANTED_SECRET = 'FAKE-SECRET-not-a-password'

export const shadowTemplate = (content: string, mode: 'open' | 'closed' = 'open'): string =>
  `<div><template shadowrootmode="${mode}">${content}</template></div>`

/** The places a fault is planted in; each wraps the HTML of a fault in a whole document. */
export const POSITIONS = {
  'at the top': (fault: string) => htmlDocument(fault),
  'in a frame': (fault: string) => htmlDocument(frame(htmlDocument(fault))),
  'in a shadow template': (fault: string) => htmlDocument(shadowTemplate(fault)),
}

export type Position = keyof typeof POSITIONS

export interface PlantedFault {
  name: string
  /** The kind of finding the fault must cause. */
  kind: FindingKind
  /** A part of that finding's detail. */
  detail: string
  html: string
}

export async function loadPlantedFaults(): Promise<PlantedFault[]> {
  // Each entry maps a fault's name to its kind, its detail and its HTML.
  const listed: Record<string, [FindingKind, string, string]> = JSON.parse(
    await readFile(FAULT_LIST, 'utf8'),
  )
  return Object.entries(listed).map(([name, [kind, detail, html]]) => ({
    name,
    kind,
    detail,
    // {A} stands for a long run of base64 letters.
    html: html.replaceAll('{A}', 'A'.repeat(300)),
  }))
}
