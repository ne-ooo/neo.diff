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
  return createTextComparison(options).equals
}

export interface TextComparison {
  equals?: EqualityFn<string>
  key?: (value: string) => string
}

export function createTextComparison(options?: DiffOptions): TextComparison {
  if (!options?.ignoreWhitespace && !options?.ignoreCase) return {}

  const cache = new Map<string, string>()
  const key = (value: string): string => {
    const cached = cache.get(value)
    if (cached !== undefined || cache.has(value)) return cached!
    const normalized = normalizeForComparison(value, options)
    cache.set(value, normalized)
    return normalized
  }

  return { equals: (a, b) => key(a) === key(b), key }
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
