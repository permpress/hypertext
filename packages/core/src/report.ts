export type ResourceOutcome = 'embedded' | 'failed' | 'blocked' | 'oversized'

export interface ReportResource {
  url: string
  outcome: ResourceOutcome
  bytes?: number
  sha256?: string
  via?: string
}

export interface Loss {
  code: string
  detail: string
}

/** A timeout with a usable page gives `status: 'partial'`. */
export interface Report {
  status: 'complete' | 'partial'
  route: string
  stopReason: string
  url?: string
  finalUrl?: string
  capturedAt: string
  version: string
  resources: ReportResource[]
  losses: Loss[]
}

/**
 * The loss codes that fixtures already use. A todo that creates a loss code appends it here;
 * `Loss.code` stays `string`.
 */
export const LOSS_CODES = ['frame-unreadable', 'resource-unreadable'] as const
