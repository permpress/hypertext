/** `embedded` is a `loaded` resource written into the file; the others match `ResourceRecord.status`. */
export type ResourceOutcome = 'embedded' | 'failed' | 'blocked' | 'oversized'

export interface ReportResource {
  url: string
  outcome: ResourceOutcome
  /** Size of the raw resource. */
  bytes?: number
  /** Hex SHA-256 digest of the raw resource. */
  sha256?: string
  /** The route or hook that fetched the bytes. */
  via?: string
}

export interface Loss {
  code: string
  detail: string
}

/**
 * `status` is `partial` when a resource is not embedded or a loss drops content (`LOSS_DROPS_CONTENT`);
 * losses that drop no content keep it `complete`.
 *
 * A timeout with a usable page gives `status: 'partial'`.
 */
export interface Report {
  status: 'complete' | 'partial'
  /** Which route captured the page; free-form. */
  route: string
  /** Why the capture stopped; free-form. */
  stopReason: string
  url?: string
  finalUrl?: string
  capturedAt: string
  version: string
  resources: ReportResource[]
  losses: Loss[]
}

/**
 * The loss codes in use. `Loss.code` stays `string` so that a later step can add its own code
 * here without changing the type of a report.
 */
export const LOSS_CODES = [
  'frame-unreadable',
  'resource-unreadable',
  'element-dropped',
  'element-dropped-by-policy',
  'attribute-dropped',
  'attribute-dropped-by-policy',
  'reference-dropped',
  'style-dropped',
  'state-dropped',
  'foreign-content-dropped',
  'media-type-refused',
  'invalid-nesting-dropped',
  'nesting-repaired',
  'quirks-mode-changed',
] as const
