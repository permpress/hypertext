export const ERROR_CODES = [
  'INVALID_INPUT',
  'UNSUPPORTED_OPTION',
  'NO_BROWSER',
  'NAVIGATION',
  'BLOCKED_ADDRESS',
  'TIMEOUT_NO_SNAPSHOT',
  'UNSAFE_OUTPUT',
  'ABORTED',
] as const

export type ErrorCode = (typeof ERROR_CODES)[number]

/** Every failure a capture reports to its caller carries a stable code. */
export class PackmeinError extends Error {
  readonly code: ErrorCode

  constructor(code: ErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'PackmeinError'
    this.code = code
  }
}
