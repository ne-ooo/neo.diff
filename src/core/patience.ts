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
  appendIndexedChange,
  appendMyersChange,
  checkMyersDeadline,
  createMyersExecution,
  defaultEquals,
  myersDiffRange,
  releaseMyersExecution,
  type DiffExecution,
  type MyersDiffOptions,
} from './myers-internal.js'
import type { DiffResult, EqualityFn } from '../types.js'

export interface PatienceDiffOptions<T> extends MyersDiffOptions {
  /** Stable comparison key used to accelerate custom equality */
  key?: (value: T) => unknown
}

interface MatchPairs {
  oldIndices: Int32Array
  newIndices: Int32Array
  count: number
}

function mapToString<T>(sequence: T[]): string {
  const len = sequence.length
  let out = ''
  for (let i = 0; i < len; i++) {
    if (i in sequence) {
      const v = sequence[i]
      out += typeof v === 'string' ? v : String(v)
    }
  }
  return out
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
  options?: PatienceDiffOptions<T>
): DiffResult {
  const execution = createMyersExecution(options?.timeout)
  try {
    checkMyersDeadline(execution, true)

    // Handle edge cases
    const oldLen = oldSeq.length
    const newLen = newSeq.length
    if (oldLen === 0 && newLen === 0) return []
    if (oldLen === 0) {
      return [
        {
          value: mapToString(newSeq),
          added: true,
          count: newSeq.length,
        },
      ]
    }
    if (newLen === 0) {
      return [
        {
          value: mapToString(oldSeq),
          removed: true,
          count: oldSeq.length,
        },
      ]
    }

    // Arbitrary equality cannot be grouped safely in a Map. Falling back to
    // Myers avoids a quadratic uniqueness pre-pass; callers that want Patience
    // anchors with custom equality can provide a stable key.
    if (equals !== defaultEquals && !options?.key) {
      checkMyersDeadline(execution, true)
      const changes: DiffResult = []
      myersDiffRange(
        oldSeq,
        0,
        oldSeq.length,
        newSeq,
        0,
        newSeq.length,
        equals,
        execution,
        changes,
        true
      )
      return changes
    }

    // Step 1: Find unique matching elements
    const uniqueMatches = options?.key
      ? findUniqueMatchesWithKey(oldSeq, newSeq, equals, options.key, execution)
      : findUniqueMatchesWithDefaultEquality(oldSeq, newSeq, execution)

    if (uniqueMatches.count === 0) {
      // No unique matches, fall back to Myers
      checkMyersDeadline(execution, true)
      const changes: DiffResult = []
      myersDiffRange(
        oldSeq,
        0,
        oldSeq.length,
        newSeq,
        0,
        newSeq.length,
        equals,
        execution,
        changes,
        true
      )
      return changes
    }

    // Step 2: Find the longest increasing sequence of unique matches.
    const lcs = findLCSOfMatches(uniqueMatches, execution)

    // Step 3: Diff unmatched regions reusing execution and batch contiguous anchor runs.
    const changes: DiffResult = []
    const lcsOld = lcs.oldIndices
    const lcsNew = lcs.newIndices
    const lcsCount = lcs.count
    let oldPos = 0
    let newPos = 0
    let i = 0

    while (i < lcsCount) {
      checkMyersDeadline(execution, true)
      const matchOld = lcsOld[i]!
      const matchNew = lcsNew[i]!

      if (oldPos < matchOld || newPos < matchNew) {
        if (oldPos === matchOld) {
          checkMyersDeadline(execution, true)
          appendMyersChange(
            changes,
            'insert',
            newSeq,
            newPos,
            Math.min(matchNew, newSeq.length),
            true
          )
        } else if (newPos === matchNew) {
          checkMyersDeadline(execution, true)
          appendMyersChange(
            changes,
            'delete',
            oldSeq,
            oldPos,
            Math.min(matchOld, oldSeq.length),
            true
          )
        } else {
          const oldGap = oldSeq.slice(oldPos, matchOld)
          const newGap = newSeq.slice(newPos, matchNew)
          myersDiffRange(
            oldGap,
            0,
            oldGap.length,
            newGap,
            0,
            newGap.length,
            equals,
            execution,
            changes,
            true
          )
        }
      }

      // Coalesce contiguous runs of anchors so a 100k unchanged run appends once.
      const runStart = matchOld
      let runEnd = matchOld + 1
      let nextNew = matchNew + 1
      i++
      while (i < lcsCount && lcsOld[i] === runEnd && lcsNew[i] === nextNew) {
        if ((i & 1023) === 0) checkMyersDeadline(execution, true)
        runEnd++
        nextNew++
        i++
      }

      appendIndexedChange(changes, 'keep', oldSeq, runStart, runEnd, execution)
      oldPos = runEnd
      newPos = nextNew
    }

    // Diff remaining region after last match (read live lengths after anchor stringification)
    const curOldLen = oldSeq.length
    const curNewLen = newSeq.length
    if (oldPos < curOldLen || newPos < curNewLen) {
      if (oldPos === curOldLen) {
        checkMyersDeadline(execution, true)
        appendMyersChange(
          changes,
          'insert',
          newSeq,
          newPos,
          Math.min(curNewLen, newSeq.length),
          true
        )
      } else if (newPos === curNewLen) {
        checkMyersDeadline(execution, true)
        appendMyersChange(
          changes,
          'delete',
          oldSeq,
          oldPos,
          Math.min(curOldLen, oldSeq.length),
          true
        )
      } else {
        const oldGap = oldSeq.slice(oldPos)
        const newGap = newSeq.slice(newPos)
        myersDiffRange(
          oldGap,
          0,
          oldGap.length,
          newGap,
          0,
          newGap.length,
          equals,
          execution,
          changes,
          true
        )
      }
    }

    return changes
  } finally {
    releaseMyersExecution(execution)
  }
}

function findUniqueMatchesWithKey<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T>,
  keyOf: (value: T) => unknown,
  execution: DiffExecution
): MatchPairs {
  const oldCounts = countUniqueKeyPositions(oldSeq, keyOf, execution)
  const newCounts = countUniqueKeyPositions(newSeq, keyOf, execution)
  const maxPossible = Math.min(oldCounts.size, newCounts.size)
  const oldIndices = new Int32Array(maxPossible)
  const newIndices = new Int32Array(maxPossible)
  let count = 0
  let step = 0

  for (const [key, oldPosition] of oldCounts) {
    if ((++step & 1023) === 0) checkMyersDeadline(execution, true)
    if (oldPosition <= 0) continue
    const newPosition = newCounts.get(key)
    if (newPosition === undefined || newPosition <= 0) continue

    const oldIndex = oldPosition - 1
    const newIndex = newPosition - 1
    if (equals(oldSeq[oldIndex]!, newSeq[newIndex]!)) {
      void oldSeq[oldIndex]
      oldIndices[count] = oldIndex
      newIndices[count] = newIndex
      count++
    }
  }

  return { oldIndices, newIndices, count }
}

function countUniqueKeyPositions<T>(
  sequence: T[],
  keyOf: (value: T) => unknown,
  execution: DiffExecution
): Map<unknown, number> {
  const positions = new Map<unknown, number>()
  for (let index = 0; index < sequence.length; index++) {
    if ((index & 1023) === 0) checkMyersDeadline(execution, true)
    const key = keyOf(sequence[index]!)
    const position = positions.get(key)
    if (position === undefined) positions.set(key, index + 1)
    else if (position !== 0) positions.set(key, 0)
  }
  return positions
}

function findUniqueMatchesWithDefaultEquality<T>(
  oldSeq: T[],
  newSeq: T[],
  execution: DiffExecution
): MatchPairs {
  const oldCounts = countUniquePositions(oldSeq, execution)
  const newCounts = countUniquePositions(newSeq, execution)
  const maxPossible = Math.min(oldCounts.size, newCounts.size)
  const oldIndices = new Int32Array(maxPossible)
  const newIndices = new Int32Array(maxPossible)
  let count = 0
  let step = 0

  for (const [value, oldPosition] of oldCounts) {
    if ((++step & 1023) === 0) checkMyersDeadline(execution, true)
    if (oldPosition <= 0) continue
    const newPosition = newCounts.get(value)
    if (newPosition !== undefined && newPosition > 0) {
      oldIndices[count] = oldPosition - 1
      newIndices[count] = newPosition - 1
      count++
    }
  }

  return { oldIndices, newIndices, count }
}

function countUniquePositions<T>(
  sequence: T[],
  execution: DiffExecution
): Map<T, number> {
  // A positive value stores the unique index + 1. Zero marks a duplicate,
  // avoiding one occurrence-object allocation per distinct token.
  const positions = new Map<T, number>()

  for (let index = 0; index < sequence.length; index++) {
    if ((index & 1023) === 0) checkMyersDeadline(execution, true)
    const value = sequence[index]!

    // Map uses SameValueZero, while the public default comparator uses ===.
    // NaN must therefore never become a matching Patience anchor.
    if (value !== value) continue

    const position = positions.get(value)
    if (position === undefined) positions.set(value, index + 1)
    else if (position !== 0) positions.set(value, 0)
  }

  return positions
}

function findLCSOfMatches(
  matches: MatchPairs,
  execution: DiffExecution
): MatchPairs {
  const count = matches.count
  if (count <= 1) return matches

  const matchOld = matches.oldIndices
  const matchNew = matches.newIndices

  // Fast path: if newIndices are already strictly increasing (common case when
  // blocks did not reorder), every unique match is in the LIS without binary search.
  let strictlyIncreasing = true
  for (let i = 1; i < count; i++) {
    if (matchNew[i]! <= matchNew[i - 1]!) {
      strictlyIncreasing = false
      break
    }
  }
  if (strictlyIncreasing) return matches

  // Matches are already ordered by oldIndex, so their LCS is the longest
  // increasing subsequence of newIndex values. Binary-searching the tails
  // makes this O(n log n) instead of O(n²).
  const parents = new Int32Array(count).fill(-1)
  const tails = new Int32Array(count)
  let tailLen = 0

  for (let index = 0; index < count; index++) {
    if ((index & 1023) === 0) checkMyersDeadline(execution, true)
    const newIndex = matchNew[index]!
    let low = 0
    let high = tailLen

    while (low < high) {
      const middle = (low + high) >>> 1
      if (matchNew[tails[middle]!]! < newIndex) {
        low = middle + 1
      } else {
        high = middle
      }
    }

    if (low > 0) parents[index] = tails[low - 1]!
    tails[low] = index
    if (low === tailLen) tailLen++
  }

  const outOld = new Int32Array(tailLen)
  const outNew = new Int32Array(tailLen)
  let current = tails[tailLen - 1]!
  for (let write = tailLen - 1; write >= 0; write--) {
    outOld[write] = matchOld[current]!
    outNew[write] = matchNew[current]!
    current = parents[current]!
  }

  return { oldIndices: outOld, newIndices: outNew, count: tailLen }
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
  options?: PatienceDiffOptions<string>
): DiffResult {
  return patienceDiff([...oldStr], [...newStr], defaultEquals, options)
}
