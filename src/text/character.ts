/**
 * Character-based diff implementation
 *
 * Finest-grained diff - compares character by character
 */

import {
  defaultEquals,
  myersDiffCodeUnits,
  runMyersDiff,
} from '../core/myers-internal.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import { normalizeText } from '../core/common.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { tokenizeChars } from './tokenize.js'
import { assertSynchronousDiff } from './options.js'

/**
 * Diff two texts character by character
 *
 * Finest-grained diff showing exactly which characters changed.
 * Most useful for short strings or when you need precise differences.
 *
 * @param oldText - Original text
 * @param newText - New text
 * @param options - Diff options
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffChars('abc', 'adc')
 * // => [
 * //   { value: 'a', count: 1 },
 * //   { value: 'b', removed: true, count: 1 },
 * //   { value: 'd', added: true, count: 1 },
 * //   { value: 'c', count: 1 }
 * // ]
 * ```
 */
export function diffChars(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  assertSynchronousDiff(options)

  // Apply options to text before diffing
  let oldProcessed = oldText
  let newProcessed = newText

  if (options?.ignoreWhitespace) {
    oldProcessed = normalizeText(oldProcessed, true, false)
    newProcessed = normalizeText(newProcessed, true, false)
  }

  if (options?.ignoreCase) {
    oldProcessed = normalizeText(oldProcessed, false, true)
    newProcessed = normalizeText(newProcessed, false, true)
  }

  // Dispatch to selected algorithm
  const algorithm = options?.algorithm ?? 'myers'
  if (algorithm === 'myers') {
    const asciiResult = tryDiffAsciiChars(oldProcessed, newProcessed, options?.timeout)
    if (asciiResult !== null) return asciiResult
  }

  // Every algorithm operates on the same grapheme clusters.
  const oldChars = tokenizeChars(oldProcessed)
  const newChars = tokenizeChars(newProcessed)

  if (algorithm === 'patience') {
    return patienceDiff(oldChars, newChars, undefined, {
      timeout: options?.timeout,
    })
  }
  if (algorithm === 'histogram') {
    return histogramDiff(oldChars, newChars, undefined, {
      timeout: options?.timeout,
    })
  }
  if (algorithm === 'lcs') {
    return lcsDiff(oldChars, newChars, undefined, {
      timeout: options?.timeout,
    })
  }
  return runMyersDiff(
    oldChars,
    newChars,
    defaultEquals,
    { timeout: options?.timeout },
    true,
    true
  )
}

/**
 * Single-pass ASCII validation combined with prefix/suffix stripping.
 * Returns null if either string contains any non-ASCII code unit (> 127),
 * falling back cleanly to grapheme-cluster tokenization.
 */
function tryDiffAsciiChars(
  oldText: string,
  newText: string,
  timeout: number | undefined
): DiffResult | null {
  const oldLen = oldText.length
  const newLen = newText.length
  const sharedLen = oldLen < newLen ? oldLen : newLen

  let prefix = 0
  while (prefix < sharedLen) {
    const c = oldText.charCodeAt(prefix)
    if (c > 127) return null
    if (c !== newText.charCodeAt(prefix)) break
    prefix++
  }

  let suffix = 0
  const maxSuffix = sharedLen - prefix
  while (suffix < maxSuffix) {
    const c = oldText.charCodeAt(oldLen - suffix - 1)
    if (c > 127) return null
    if (c !== newText.charCodeAt(newLen - suffix - 1)) break
    suffix++
  }

  const oldMidEnd = oldLen - suffix
  for (let i = prefix; i < oldMidEnd; i++) {
    if (oldText.charCodeAt(i) > 127) return null
  }
  const newMidEnd = newLen - suffix
  for (let i = prefix; i < newMidEnd; i++) {
    if (newText.charCodeAt(i) > 127) return null
  }

  return myersDiffCodeUnits(
    oldText,
    newText,
    timeout === undefined ? undefined : { timeout },
    prefix,
    suffix
  )
}
