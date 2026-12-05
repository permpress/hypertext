/** The part of `AbortSignal` that core uses; core's language library does not declare `AbortSignal`. */
export interface AbortSignalLike {
  readonly aborted: boolean
  readonly reason?: unknown
  addEventListener(type: 'abort', listener: () => void, options?: { once?: boolean }): void
  removeEventListener(type: 'abort', listener: () => void): void
}

/** A route raises `UNSUPPORTED_OPTION` rather than ignoring an option it cannot honour. */
export interface CaptureOptions {
  /** true: run page scripts while capturing. */
  javascript?: boolean
  cookies?: 'isolated' | 'off' | { file: string } | { profile: string }
  viewport?: { width: number; height: number; scale?: number }
  /** true when driving Chrome, false in a page. */
  scroll?: boolean
  timeouts?: { totalMs?: number; loadMs?: number; settleMs?: number; scrollMs?: number }
  formText?: boolean
  media?: 'poster' | 'embed'
  fonts?: 'embed' | 'local' | 'omit'
  limits?: { resourceBytes?: number; totalBytes?: number; nodes?: number; frameDepth?: number }
  allowPrivateNetwork?: boolean
  signal?: AbortSignalLike
}

/**
 * Only the defaults that plan section 5.3 states. `scroll` depends on the route; `timeouts` and
 * `limits` have no stated values yet.
 */
export const OPTION_DEFAULTS: Readonly<
  Pick<
    CaptureOptions,
    'javascript' | 'cookies' | 'viewport' | 'formText' | 'media' | 'fonts' | 'allowPrivateNetwork'
  >
> = {
  javascript: true,
  cookies: 'isolated',
  viewport: { width: 1280, height: 800 },
  formText: false,
  media: 'poster',
  fonts: 'embed',
  allowPrivateNetwork: false,
}
