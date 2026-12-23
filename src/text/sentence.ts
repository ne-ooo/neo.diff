/**
 * Sentence-based diff implementation
 *
 * Compares text sentence by sentence
 */

import { defaultEquals, runMyersDiff } from '../core/myers-internal.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { tokenizeSentences } from './tokenize.js'
import {
  assertSynchronousDiff,
  createTextComparison,
} from './options.js'

/**
 * Diff two texts sentence by sentence
 *
 * Useful for comparing paragraphs or documents where you want
 * to see which sentences changed.
 *
 * @param oldText - Original text
 * @param newText - New text
 * @param options - Diff options
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffSentences(
 *   'First sentence. Second sentence.',
 *   'First sentence. New sentence.'
 * )
 * // => [
 * //   { value: 'First sentence.', count: 1 },
 * //   { value: ' Second sentence.', removed: true, count: 1 },
 * //   { value: ' New sentence.', added: true, count: 1 }
 * // ]
 * ```
 */
export function diffSentences(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  assertSynchronousDiff(options)

  // Tokenize into sentences
  const oldSentences = tokenizeSentences(oldText)
  const newSentences = tokenizeSentences(newText)

  // Create equality function based on options
  const { equals, key } = createTextComparison(options)

  // Dispatch to selected algorithm
  const algorithm = options?.algorithm ?? 'myers'
  if (algorithm === 'patience') {
    return patienceDiff(oldSentences, newSentences, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'histogram') {
    return histogramDiff(oldSentences, newSentences, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'lcs') {
    return lcsDiff(oldSentences, newSentences, equals, {
      timeout: options?.timeout,
    })
  }
  return runMyersDiff(
    oldSentences,
    newSentences,
    equals ?? defaultEquals,
    { timeout: options?.timeout },
    true,
    equals === undefined
  )
}
