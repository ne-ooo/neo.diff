/**
 * Myers diff algorithm implementation
 *
 * Based on "An O(ND) Difference Algorithm and Its Variations" (Eugene W. Myers, 1986)
 *
 * This is the most widely used diff algorithm, implemented in Git and many other tools.
 * It finds the shortest edit script (SES) to transform one sequence into another.
 *
 * Time complexity: O((N+M)D) where N and M are input lengths, D is edit distance
 * Space complexity: O(N+M)
 *
 * @see http://www.xmailserver.org/diff2.pdf
 */

import type { DiffResult, EqualityFn } from '../types.js'
import {
  DiffTimeoutError,
  defaultEquals,
  hasSurrogate,
  myersDiffCodeUnits,
  runMyersDiff,
  type MyersDiffOptions,
} from './myers-internal.js'

export { DiffTimeoutError }
export type { MyersDiffOptions }

/**
 * Myers diff algorithm for sequences
 *
 * Finds the shortest edit script to transform oldSeq into newSeq.
 *
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param equals - Equality comparison function
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = myersDiff(['a', 'b', 'c'], ['a', 'd', 'c'])
 * // => [
 * //   { value: 'a', count: 1 },
 * //   { value: 'b', removed: true, count: 1 },
 * //   { value: 'd', added: true, count: 1 },
 * //   { value: 'c', count: 1 }
 * // ]
 * ```
 */
export function myersDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals,
  options?: MyersDiffOptions
): DiffResult {
  return runMyersDiff(oldSeq, newSeq, equals, options, true)
}

/** Internal count-only edit script used by structured array diffing. */
export function myersDiffEdits<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals,
  options?: MyersDiffOptions
): DiffResult {
  return runMyersDiff(oldSeq, newSeq, equals, options, false)
}

/**
 * Myers diff for strings
 *
 * Convenience function that operates on strings instead of arrays.
 *
 * @param oldStr - Old string
 * @param newStr - New string
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = myersDiffString('abc', 'adc')
 * // => [
 * //   { value: 'a', count: 1 },
 * //   { value: 'b', removed: true, count: 1 },
 * //   { value: 'd', added: true, count: 1 },
 * //   { value: 'c', count: 1 }
 * // ]
 * ```
 */
export function myersDiffString(
  oldStr: string,
  newStr: string,
  options?: MyersDiffOptions
): DiffResult {
  // Without UTF-16 surrogates, each code unit is one code point, matching `[...str]`.
  if (!hasSurrogate(oldStr) && !hasSurrogate(newStr)) {
    return myersDiffCodeUnits(oldStr, newStr, options)
  }
  return runMyersDiff([...oldStr], [...newStr], defaultEquals, options, true)
}
