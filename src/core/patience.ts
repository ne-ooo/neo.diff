/**
 * Patience diff algorithm implementation
 *
 * The Patience algorithm is a preprocessing step that finds unique matching
 * lines first, then recursively applies Myers to the remaining regions.
 *
 * Benefits:
 * - Produces more intuitive/readable diffs
 * - Better for code with moved sections
 * - Handles common "gotchas" better than pure Myers
 *
 * Trade-offs:
 * - Slightly slower than Myers (but still fast)
 * - More complex implementation
 *
 * @see https://blog.jcoglan.com/2017/09/19/the-patience-diff-algorithm/
 */

import {
  DiffTimeoutError,
  myersDiff,
  type MyersDiffOptions,
} from './myers.js'
import type { DiffResult, EqualityFn } from '../types.js'

interface PatienceMatch<T> {
  oldIndex: number
  newIndex: number
  value: T
}

function defaultEquals<T>(a: T, b: T): boolean {
  return a === b
}

/**
 * Patience diff algorithm for sequences
 *
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param equals - Equality comparison function
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = patienceDiff(['a', 'b', 'c'], ['a', 'd', 'c'])
 * // Produces more readable output for code
 * ```
 */
export function patienceDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals,
  options?: MyersDiffOptions
): DiffResult {
  const timing = createPatienceTiming(options?.timeout)
  checkPatienceDeadline(timing, true)

  // Handle edge cases
  if (oldSeq.length === 0 && newSeq.length === 0) return []
  if (oldSeq.length === 0) {
    return [
      {
        value: newSeq.map(String).join(''),
        added: true,
        count: newSeq.length,
      },
    ]
  }
  if (newSeq.length === 0) {
    return [
      {
        value: oldSeq.map(String).join(''),
        removed: true,
        count: oldSeq.length,
      },
    ]
  }

  // Step 1: Find unique matching elements
  const uniqueMatches = findUniqueMatches(
    oldSeq,
    newSeq,
    equals,
    timing
  )

  if (uniqueMatches.length === 0) {
    // No unique matches, fall back to Myers
    return myersDiff(oldSeq, newSeq, equals, {
      timeout: remainingPatienceTime(timing),
    })
  }

  // Step 2: Find the longest increasing sequence of unique matches.
  const lcsMatches = findLCSOfMatches(uniqueMatches, timing)

  // Step 3: Recursively diff regions between matches
  const changes: DiffResult = []
  let oldPos = 0
  let newPos = 0

  for (const match of lcsMatches) {
    checkPatienceDeadline(timing)
    // Diff the region before this match
    if (oldPos < match.oldIndex || newPos < match.newIndex) {
      const oldRegion = oldSeq.slice(oldPos, match.oldIndex)
      const newRegion = newSeq.slice(newPos, match.newIndex)

      // Recursively apply Myers to this region
      const regionDiff = myersDiff(oldRegion, newRegion, equals, {
        timeout: remainingPatienceTime(timing),
      })
      changes.push(...regionDiff)
    }

    // Add the match itself (unchanged)
    changes.push({
      value: String(oldSeq[match.oldIndex]),
      count: 1,
    })

    oldPos = match.oldIndex + 1
    newPos = match.newIndex + 1
  }

  // Diff remaining region after last match
  if (oldPos < oldSeq.length || newPos < newSeq.length) {
    const oldRegion = oldSeq.slice(oldPos)
    const newRegion = newSeq.slice(newPos)
    const regionDiff = myersDiff(oldRegion, newRegion, equals, {
      timeout: remainingPatienceTime(timing),
    })
    changes.push(...regionDiff)
  }

  return changes
}

/**
 * Find unique matching elements between two sequences
 *
 * An element is "unique" if it appears exactly once in each sequence.
 * These are the anchors for patience diff.
 *
 * @param oldSeq - Old sequence
 * @param newSeq - New sequence
 * @param equals - Equality comparison function
 * @returns Array of matching indices
 */
function findUniqueMatches<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T>,
  timing: PatienceTiming
): Array<{ oldIndex: number; newIndex: number; value: T }> {
  if (equals === defaultEquals) {
    return findUniqueMatchesWithDefaultEquality(
      oldSeq,
      newSeq,
      timing
    )
  }

  return findUniqueMatchesWithCustomEquality(
    oldSeq,
    newSeq,
    equals,
    timing
  )
}

function findUniqueMatchesWithDefaultEquality<T>(
  oldSeq: T[],
  newSeq: T[],
  timing: PatienceTiming
): PatienceMatch<T>[] {
  const oldCounts = countUniquePositions(oldSeq, timing)
  const newCounts = countUniquePositions(newSeq, timing)
  const matches: PatienceMatch<T>[] = []

  for (const [value, oldPosition] of oldCounts) {
    checkPatienceDeadline(timing)
    const newPosition = newCounts.get(value)
    if (oldPosition > 0 && newPosition !== undefined && newPosition > 0) {
      matches.push({
        oldIndex: oldPosition - 1,
        newIndex: newPosition - 1,
        value,
      })
    }
  }

  return matches
}

function countUniquePositions<T>(
  sequence: T[],
  timing: PatienceTiming
): Map<T, number> {
  // A positive value stores the unique index + 1. Zero marks a duplicate,
  // avoiding one occurrence-object allocation per distinct token.
  const positions = new Map<T, number>()

  for (let index = 0; index < sequence.length; index++) {
    checkPatienceDeadline(timing)
    const value = sequence[index]!

    // Map uses SameValueZero, while the public default comparator uses ===.
    // NaN must therefore never become a matching Patience anchor.
    if (typeof value === 'number' && Number.isNaN(value)) continue

    const position = positions.get(value)
    if (position === undefined) positions.set(value, index + 1)
    else if (position !== 0) positions.set(value, 0)
  }

  return positions
}

function findUniqueMatchesWithCustomEquality<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T>,
  timing: PatienceTiming
): PatienceMatch<T>[] {
  // A custom comparator cannot be represented safely as a Map key, so this
  // compatibility path intentionally retains comparator-based scans.
  const oldCounts: Array<{ value: T; count: number; index: number }> = []
  const newCounts: Array<{ value: T; count: number; index: number }> = []

  // Count in old sequence
  for (let index = 0; index < oldSeq.length; index++) {
    checkPatienceDeadline(timing)
    const item = oldSeq[index]!
    const existing = oldCounts.find(c => equals(c.value, item))
    if (existing) {
      existing.count++
    } else {
      oldCounts.push({ value: item, count: 1, index })
    }
  }

  // Count in new sequence
  for (let index = 0; index < newSeq.length; index++) {
    checkPatienceDeadline(timing)
    const item = newSeq[index]!
    const existing = newCounts.find(c => equals(c.value, item))
    if (existing) {
      existing.count++
    } else {
      newCounts.push({ value: item, count: 1, index })
    }
  }

  // Find unique matches (appears exactly once in each)
  const matches: PatienceMatch<T>[] = []

  for (const oldCount of oldCounts) {
    checkPatienceDeadline(timing)
    const newCount = newCounts.find(c => equals(c.value, oldCount.value))

    if (oldCount.count === 1 && newCount?.count === 1) {
      matches.push({
        oldIndex: oldCount.index,
        newIndex: newCount.index,
        value: oldCount.value,
      })
    }
  }

  return matches
}

/**
 * Find LCS of matching indices
 *
 * Given unique matches, find the longest common subsequence of these matches
 * that maintains order in both sequences.
 *
 * @param matches - Array of unique matches
 * @returns LCS of matches
 */
function findLCSOfMatches(
  matches: PatienceMatch<unknown>[],
  timing: PatienceTiming
): Array<{ oldIndex: number; newIndex: number }> {
  if (matches.length === 0) return []
  if (matches.length === 1) {
    return [{ oldIndex: matches[0]!.oldIndex, newIndex: matches[0]!.newIndex }]
  }

  // Matches are already ordered by oldIndex, so their LCS is the longest
  // increasing subsequence of newIndex values. Binary-searching the tails
  // makes this O(n log n) instead of O(n²).
  const parents = new Int32Array(matches.length)
  parents.fill(-1)
  const tails: number[] = []

  for (let index = 0; index < matches.length; index++) {
    checkPatienceDeadline(timing)
    const newIndex = matches[index]!.newIndex
    let low = 0
    let high = tails.length

    while (low < high) {
      const middle = (low + high) >>> 1
      if (matches[tails[middle]!]!.newIndex < newIndex) {
        low = middle + 1
      } else {
        high = middle
      }
    }

    if (low > 0) parents[index] = tails[low - 1]!
    tails[low] = index
  }

  const lcs: Array<{ oldIndex: number; newIndex: number }> = []
  let current = tails[tails.length - 1] ?? -1
  while (current !== -1) {
    checkPatienceDeadline(timing)
    lcs.push({
      oldIndex: matches[current]!.oldIndex,
      newIndex: matches[current]!.newIndex,
    })
    current = parents[current]!
  }

  return lcs.reverse()
}

/**
 * Patience diff for strings
 *
 * Convenience function that operates on strings instead of arrays
 *
 * @param oldStr - Old string
 * @param newStr - New string
 * @returns Array of diff changes
 */
export function patienceDiffString(
  oldStr: string,
  newStr: string,
  options?: MyersDiffOptions
): DiffResult {
  return patienceDiff([...oldStr], [...newStr], undefined, options)
}

interface PatienceTiming {
  deadline: number
  timeout: number
  checks: number
}

function createPatienceTiming(timeout: number | undefined): PatienceTiming {
  const resolvedTimeout = timeout ?? 5000
  if (
    resolvedTimeout !== Infinity &&
    (!Number.isFinite(resolvedTimeout) || resolvedTimeout < 0)
  ) {
    throw new RangeError('Diff timeout must be a non-negative number or Infinity')
  }
  return {
    deadline:
      resolvedTimeout === Infinity ? Infinity : Date.now() + resolvedTimeout,
    timeout: resolvedTimeout,
    checks: 0,
  }
}

function checkPatienceDeadline(
  timing: PatienceTiming,
  force: boolean = false
): void {
  timing.checks++
  if (
    timing.deadline !== Infinity &&
    (force || (timing.checks & 1023) === 0) &&
    Date.now() >= timing.deadline
  ) {
    throw new DiffTimeoutError(timing.timeout)
  }
}

function remainingPatienceTime(timing: PatienceTiming): number {
  return timing.deadline === Infinity
    ? Infinity
    : Math.max(0, timing.deadline - Date.now())
}
