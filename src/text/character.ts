/**
 * Character-based diff implementation
 *
 * Finest-grained diff - compares character by character
 */

import { myersDiff, myersDiffString } from '../core/myers.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import { normalizeText } from '../core/common.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { isAsciiText, tokenizeChars } from './tokenize.js'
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
  if (
    algorithm === 'myers' &&
    isAsciiText(oldProcessed) &&
    isAsciiText(newProcessed)
  ) {
    return diffAsciiChars(oldProcessed, newProcessed, options?.timeout)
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
  return myersDiff(oldChars, newChars, undefined, {
    timeout: options?.timeout,
  })
}

function diffAsciiChars(
  oldText: string,
  newText: string,
  timeout: number | undefined
): DiffResult {
  let prefixLength = 0
  const sharedLength = Math.min(oldText.length, newText.length)
  while (
    prefixLength < sharedLength &&
    oldText.charCodeAt(prefixLength) === newText.charCodeAt(prefixLength)
  ) {
    prefixLength++
  }

  let suffixLength = 0
  while (
    suffixLength < sharedLength - prefixLength &&
    oldText.charCodeAt(oldText.length - suffixLength - 1) ===
      newText.charCodeAt(newText.length - suffixLength - 1)
  ) {
    suffixLength++
  }

  const changes = myersDiffString(
    oldText.slice(prefixLength, oldText.length - suffixLength),
    newText.slice(prefixLength, newText.length - suffixLength),
    { timeout }
  )

  if (prefixLength > 0) {
    changes.unshift({
      value: oldText.slice(0, prefixLength),
      count: prefixLength,
    })
  }
  if (suffixLength > 0) {
    changes.push({
      value: oldText.slice(oldText.length - suffixLength),
      count: suffixLength,
    })
  }
  return changes
}
