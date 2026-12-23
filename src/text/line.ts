/**
 * Line-based diff implementation
 *
 * Most common diff operation - comparing text line by line
 */

import { defaultEquals, runMyersDiff } from '../core/myers-internal.js'
import { patienceDiff } from '../core/patience.js'
import { histogramDiff } from '../core/histogram.js'
import { lcsDiff } from '../core/lcs.js'
import type { DiffResult, DiffOptions } from '../types.js'
import { tokenizeLines } from './tokenize.js'
import {
  assertSynchronousDiff,
  createTextComparison,
} from './options.js'

function countLinesInText(text: string): number {
  const len = text.length
  if (len === 0) return 0
  let count = 0
  let pos = 0
  let nextCr = text.indexOf('\r', 0)
  if (nextCr === -1) {
    let nextLf = text.indexOf('\n', 0)
    while (nextLf !== -1) {
      count++
      pos = nextLf + 1
      nextLf = text.indexOf('\n', pos)
    }
  } else {
    let nextLf = text.indexOf('\n', 0)
    while (pos < len) {
      if (nextLf === -1 && nextCr === -1) break
      if (nextLf !== -1 && (nextCr === -1 || nextLf < nextCr)) {
        count++
        pos = nextLf + 1
        nextLf = text.indexOf('\n', pos)
      } else {
        count++
        pos =
          nextCr + 1 < len && text.charCodeAt(nextCr + 1) === 10
            ? nextCr + 2
            : nextCr + 1
        if (nextLf !== -1 && nextLf < pos) nextLf = text.indexOf('\n', pos)
        nextCr = text.indexOf('\r', pos)
      }
    }
  }
  if (pos < len) count++
  return count
}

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
    if (oldProcessed.indexOf('\r') !== -1) {
      oldProcessed = oldProcessed.replace(/\r\n?/g, '\n')
    }
    if (newProcessed.indexOf('\r') !== -1) {
      newProcessed = newProcessed.replace(/\r\n?/g, '\n')
    }
  }

  const algorithm = options?.algorithm ?? 'myers'

  // Fast path for identical text without explicit timeout or LCS size-limit check.
  if (
    oldProcessed === newProcessed &&
    options?.timeout === undefined &&
    algorithm !== 'lcs'
  ) {
    if (!oldProcessed) return []
    return [{ value: oldProcessed, count: countLinesInText(oldProcessed) }]
  }

  // Tokenize into lines
  const oldLines = tokenizeLines(oldProcessed)
  const newLines = tokenizeLines(newProcessed)

  // Create equality function based on options
  const { equals, key } = createTextComparison(options)

  // Dispatch to selected algorithm
  if (algorithm === 'patience') {
    return patienceDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'histogram') {
    return histogramDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
      key,
    })
  }
  if (algorithm === 'lcs') {
    return lcsDiff(oldLines, newLines, equals, {
      timeout: options?.timeout,
    })
  }
  return runMyersDiff(
    oldLines,
    newLines,
    equals ?? defaultEquals,
    { timeout: options?.timeout },
    true,
    equals === undefined
  )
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
