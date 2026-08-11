import { normalizeText } from '../core/common.js'
import type { DiffOptions, EqualityFn } from '../types.js'

const UNSUPPORTED_WORKER_MESSAGE =
  'useWorker is not supported by synchronous diff APIs'

export function assertSynchronousDiff(options?: DiffOptions): void {
  if (options?.useWorker === true) {
    throw new Error(UNSUPPORTED_WORKER_MESSAGE)
  }
}

export function createTextEquality(
  options?: DiffOptions
): EqualityFn<string> | undefined {
  if (!options?.ignoreWhitespace && !options?.ignoreCase) return undefined

  return (a, b) =>
    normalizeForComparison(a, options) === normalizeForComparison(b, options)
}

export function normalizeForComparison(
  value: string,
  options?: DiffOptions
): string {
  return normalizeText(
    value,
    options?.ignoreWhitespace === true,
    options?.ignoreCase === true
  )
}
