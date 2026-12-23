/**
 * Common diff utilities
 *
 * Shared functions used across different diff algorithms
 */

import type { EqualityFn, DiffChange } from '../types.js'
import { defaultEquals, sliceToString } from './myers-internal.js'

const MAX_LCS_MATRIX_CELLS = 1_000_000
const MAX_EDIT_DISTANCE_CELLS = 10_000_000

/**
 * Longest Common Subsequence (LCS) using dynamic programming
 *
 * Time complexity: O(n * m)
 * Space complexity: O(n * m)
 *
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param equals - Equality comparison function
 * @returns Length matrix for backtracking
 */
export function computeLCS<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = (a, b) => a === b
): number[][] {
  const n = oldSeq.length
  const m = newSeq.length
  const cells = (n + 1) * (m + 1)

  if (!Number.isSafeInteger(cells) || cells > MAX_LCS_MATRIX_CELLS) {
    throw new RangeError(
      `LCS matrix exceeds safety limit of ${MAX_LCS_MATRIX_CELLS.toLocaleString()} cells`
    )
  }

  // Create DP table
  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array(m + 1).fill(0)
  )

  // Fill DP table
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (equals(oldSeq[i - 1]!, newSeq[j - 1]!)) {
        dp[i]![j] = dp[i - 1]![j - 1]! + 1
      } else {
        dp[i]![j] = Math.max(dp[i - 1]![j]!, dp[i]![j - 1]!)
      }
    }
  }

  return dp
}

/**
 * Backtrack LCS to find actual common subsequence
 *
 * @param dp - DP table from computeLCS
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param equals - Equality comparison function
 * @returns Indices of matching elements in old and new sequences
 */
export function backtrackLCS<T>(
  dp: number[][],
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals
): Array<{ oldIndex: number; newIndex: number }> {
  const matches: Array<{ oldIndex: number; newIndex: number }> = []
  const strictEq = equals === defaultEquals
  let i = oldSeq.length
  let j = newSeq.length

  while (i > 0 && j > 0) {
    if (
      strictEq
        ? oldSeq[i - 1] === newSeq[j - 1]
        : equals(oldSeq[i - 1]!, newSeq[j - 1]!)
    ) {
      matches.push({ oldIndex: i - 1, newIndex: j - 1 })
      i--
      j--
    } else if (dp[i - 1]![j]! > dp[i]![j - 1]!) {
      i--
    } else {
      j--
    }
  }

  return matches.reverse()
}

/**
 * Convert edit operations to DiffChange array
 *
 * Merges consecutive operations of the same type into single changes
 *
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param matches - Matching indices from LCS
 * @returns Array of diff changes
 */
export function buildChangesFromMatches<T>(
  oldSeq: T[],
  newSeq: T[],
  matches: Array<{ oldIndex: number; newIndex: number }>
): DiffChange[] {
  interface ChangeRun {
    added?: boolean
    removed?: boolean
    values: string[]
    count: number
  }

  const runs: ChangeRun[] = []
  let oldPos = 0
  let newPos = 0

  const appendRun = (
    type: 'keep' | 'insert' | 'delete',
    value: string,
    count: number
  ): void => {
    if (count === 0) return
    const added = type === 'insert' ? true : undefined
    const removed = type === 'delete' ? true : undefined
    const previous = runs[runs.length - 1]
    if (previous && previous.added === added && previous.removed === removed) {
      previous.values.push(value)
      previous.count += count
    } else {
      runs.push({ added, removed, values: [value], count })
    }
  }

  for (const match of matches) {
    // Add deletions before this match
    if (oldPos < match.oldIndex) {
      const sliceEnd = Math.min(match.oldIndex, oldSeq.length)
      const count = sliceEnd > oldPos ? sliceEnd - oldPos : 0
      appendRun('delete', sliceToString(oldSeq, oldPos, sliceEnd), count)
    }

    // Add insertions before this match
    if (newPos < match.newIndex) {
      const sliceEnd = Math.min(match.newIndex, newSeq.length)
      const count = sliceEnd > newPos ? sliceEnd - newPos : 0
      appendRun('insert', sliceToString(newSeq, newPos, sliceEnd), count)
    }

    // Add the match (unchanged)
    const val = oldSeq[match.oldIndex]
    appendRun('keep', typeof val === 'string' ? val : String(val), 1)

    oldPos = match.oldIndex + 1
    newPos = match.newIndex + 1
  }

  // Add remaining deletions
  if (oldPos < oldSeq.length) {
    const oldEnd = oldSeq.length
    const count = oldEnd - oldPos
    appendRun('delete', sliceToString(oldSeq, oldPos, oldEnd), count)
  }

  // Add remaining insertions
  if (newPos < newSeq.length) {
    const newEnd = newSeq.length
    const count = newEnd - newPos
    appendRun('insert', sliceToString(newSeq, newPos, newEnd), count)
  }

  return runs.map(({ added, removed, values, count }) => ({
    value: values.join(''),
    added,
    removed,
    count,
  }))
}

/**
 * Merge consecutive changes of the same type
 *
 * Combines adjacent additions or deletions into single changes
 *
 * @param changes - Array of diff changes
 * @returns Merged array of changes
 */
export function mergeConsecutiveChanges(changes: DiffChange[]): DiffChange[] {
  if (changes.length === 0) return []

  const merged: DiffChange[] = []
  let current = changes[0]!

  for (let i = 1; i < changes.length; i++) {
    const next = changes[i]!

    // Check if we can merge (same type)
    const canMerge =
      (current.added && next.added && !next.removed) ||
      (current.removed && next.removed && !next.added) ||
      (!current.added && !current.removed && !next.added && !next.removed)

    if (canMerge) {
      // Merge
      current = {
        value: current.value + next.value,
        added: current.added,
        removed: current.removed,
        count: (current.count || 0) + (next.count || 0),
      }
    } else {
      // Push current and start new
      merged.push(current)
      current = next
    }
  }

  // Don't forget the last one
  merged.push(current)

  return merged
}

/**
 * Calculate edit distance (Levenshtein distance)
 *
 * Number of single-character edits needed to transform one string into another
 *
 * @param oldStr - Old string
 * @param newStr - New string
 * @returns Edit distance
 */
export function editDistance(oldStr: string, newStr: string): number {
  if (oldStr === newStr) return 0

  let oldStart = 0
  let newStart = 0
  const sharedLength = Math.min(oldStr.length, newStr.length)
  while (
    oldStart < sharedLength &&
    oldStr.charCodeAt(oldStart) === newStr.charCodeAt(newStart)
  ) {
    oldStart++
    newStart++
  }

  let oldEnd = oldStr.length
  let newEnd = newStr.length
  while (
    oldEnd > oldStart &&
    newEnd > newStart &&
    oldStr.charCodeAt(oldEnd - 1) === newStr.charCodeAt(newEnd - 1)
  ) {
    oldEnd--
    newEnd--
  }

  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  if (oldLength === 0) return newLength
  if (newLength === 0) return oldLength

  const cells = oldLength * newLength
  if (!Number.isSafeInteger(cells) || cells > MAX_EDIT_DISTANCE_CELLS) {
    throw new RangeError(
      `Edit-distance matrix exceeds safety limit of ${MAX_EDIT_DISTANCE_CELLS.toLocaleString()} cells`
    )
  }

  // Only the previous row is needed. Put the shorter input on the columns to
  // keep memory proportional to the smaller changed region.
  const rows = oldLength >= newLength ? oldStr : newStr
  const columns = oldLength >= newLength ? newStr : oldStr
  const rowStart = oldLength >= newLength ? oldStart : newStart
  const columnStart = oldLength >= newLength ? newStart : oldStart
  const rowLength = Math.max(oldLength, newLength)
  const columnLength = Math.min(oldLength, newLength)
  let previous = new Uint32Array(columnLength + 1)
  let current = new Uint32Array(columnLength + 1)

  for (let column = 0; column <= columnLength; column++) {
    previous[column] = column
  }

  for (let row = 1; row <= rowLength; row++) {
    current[0] = row
    const rowCode = rows.charCodeAt(rowStart + row - 1)

    for (let column = 1; column <= columnLength; column++) {
      const substitutionCost =
        rowCode === columns.charCodeAt(columnStart + column - 1) ? 0 : 1
      current[column] = Math.min(
        previous[column]! + 1,
        current[column - 1]! + 1,
        previous[column - 1]! + substitutionCost
      )
    }

    const swap = previous
    previous = current
    current = swap
  }

  return previous[columnLength]!
}

/**
 * Calculate similarity score between two strings
 *
 * Returns value between 0 (completely different) and 1 (identical)
 *
 * @param str1 - First string
 * @param str2 - Second string
 * @returns Similarity score (0-1)
 */
export function similarity(str1: string, str2: string): number {
  const maxLen = Math.max(str1.length, str2.length)
  if (maxLen === 0) return 1 // Both empty strings are identical

  const distance = editDistance(str1, str2)
  return 1 - distance / maxLen
}

/**
 * Normalize text for comparison
 *
 * @param text - Text to normalize
 * @param ignoreWhitespace - Remove all whitespace
 * @param ignoreCase - Convert to lowercase
 * @returns Normalized text
 */
export function normalizeText(
  text: string,
  ignoreWhitespace: boolean = false,
  ignoreCase: boolean = false
): string {
  let normalized = text

  if (ignoreWhitespace) {
    normalized = normalized.replace(/\s+/g, '')
  }

  if (ignoreCase) {
    normalized = normalized.toLowerCase()
  }

  return normalized
}
