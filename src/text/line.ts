/**
 * Line-based diff implementation
 *
 * Most common diff operation - comparing text line by line
 */

import { myersDiff } from '../core/myers.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { tokenizeLines } from './tokenize.js'
import {
  assertSynchronousDiff,
  createTextEquality,
  normalizeForComparison,
} from './options.js'

/**
 * Diff two texts line by line
 *
 * This is the most commonly used diff function, comparing text line-by-line.
 * Used by Git, testing frameworks, and most diff tools.
 *
 * @param oldText - Original text
 * @param newText - New text
 * @param options - Diff options
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffLines('line 1\nline 2', 'line 1\nline 3')
 * // => [
 * //   { value: 'line 1\n', count: 1 },
 * //   { value: 'line 2', removed: true, count: 1 },
 * //   { value: 'line 3', added: true, count: 1 }
 * // ]
 * ```
 */
export function diffLines(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  assertSynchronousDiff(options)

  // Normalize line endings if requested (\r\n and \r → \n)
  let oldProcessed = oldText
  let newProcessed = newText
  if (options?.normalizeLineEndings !== false) {
    oldProcessed = oldProcessed.replace(/\r\n?/g, '\n')
    newProcessed = newProcessed.replace(/\r\n?/g, '\n')
  }

  // Tokenize into lines
  const oldLines = tokenizeLines(oldProcessed)
  const newLines = tokenizeLines(newProcessed)

  // Create equality function based on options
  const equals = createTextEquality(options)

  // Dispatch to selected algorithm
  const algorithm = options?.algorithm ?? 'myers'
  if (algorithm === 'patience') {
    return patienceDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
    })
  }
  if (algorithm === 'histogram') {
    return histogramDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
      key: (line) => normalizeForComparison(line, options),
    })
  }
  if (algorithm === 'lcs') {
    return lcsDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
    })
  }
  return myersDiff(oldLines, newLines, equals, { timeout: options?.timeout })
}

/**
 * Diff two texts line by line using Patience algorithm
 *
 * Produces more readable diffs, especially for code with moved sections
 *
 * @param oldText - Original text
 * @param newText - New text
 * @param options - Diff options
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffLinesPatiently('line 1\nline 2', 'line 1\nline 3')
 * // More readable output for code with moved blocks
 * ```
 */
export function diffLinesPatiently(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  return diffLines(oldText, newText, { ...options, algorithm: 'patience' })
}

/**
 * Diff two texts line by line using Histogram algorithm
 *
 * Selects the histogram algorithm as a convenience shorthand.
 */
export function diffLinesHistogram(
  oldText: string,
  newText: string,
  options?: DiffOptions
): DiffResult {
  return diffLines(oldText, newText, { ...options, algorithm: 'histogram' })
}
