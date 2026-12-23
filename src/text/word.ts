/**
 * Word-based diff implementation
 *
 * Compares text word by word
 */

import { defaultEquals, runMyersDiff } from '../core/myers-internal.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { tokenizeWords } from './tokenize.js'
import {
  assertSynchronousDiff,
  createTextComparison,
} from './options.js'

/**
 * Diff two texts word by word
 *
 * Useful for comparing sentences or paragraphs where you want
 * to see which words changed, not which characters.
 *
 * @param oldText - Original text
 * @param newText - New text
 * @param options - Diff options
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffWords('Hello world', 'Hello there')
 * // => [
 * //   { value: 'Hello', count: 1 },
 * //   { value: ' ', count: 1 },
 * //   { value: 'world', removed: true, count: 1 },
 * //   { value: 'there', added: true, count: 1 }
 * // ]
 * ```
 */
export function diffWords(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  assertSynchronousDiff(options)

  // Tokenize into words
  const oldWords = tokenizeWords(oldText)
  const newWords = tokenizeWords(newText)

  // Create equality function based on options
  const { equals, key } = createTextComparison(options)

  // Dispatch to selected algorithm
  const algorithm = options?.algorithm ?? 'myers'
  if (algorithm === 'patience') {
    return patienceDiff(oldWords, newWords, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'histogram') {
    return histogramDiff(oldWords, newWords, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'lcs') {
    return lcsDiff(oldWords, newWords, equals, {
      timeout: options?.timeout,
    })
  }
  return runMyersDiff(
    oldWords,
    newWords,
    equals ?? defaultEquals,
    { timeout: options?.timeout },
    true,
    equals === undefined
  )
}
