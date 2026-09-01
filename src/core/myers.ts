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

import type { DiffChange, DiffResult, EqualityFn } from '../types.js'

export interface MyersDiffOptions {
  /** Maximum synchronous computation time in milliseconds (default: 5000) */
  timeout?: number
}

export class DiffTimeoutError extends Error {
  constructor(timeout: number) {
    super(`Diff computation exceeded timeout of ${timeout}ms`)
    this.name = 'DiffTimeoutError'
  }
}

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
  equals: EqualityFn<T> = (a, b) => a === b,
  options?: MyersDiffOptions
): DiffResult {
  return runMyersDiff(oldSeq, newSeq, equals, options, true)
}

/** Internal count-only edit script used by structured array diffing. */
export function myersDiffEdits<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = (a, b) => a === b,
  options?: MyersDiffOptions
): DiffResult {
  return runMyersDiff(oldSeq, newSeq, equals, options, false)
}

function runMyersDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T>,
  options: MyersDiffOptions | undefined,
  materializeValues: boolean
): DiffResult {
  const changes: DiffChange[] = []
  const execution = createExecution(options?.timeout)
  diffRange(
    oldSeq,
    0,
    oldSeq.length,
    newSeq,
    0,
    newSeq.length,
    equals,
    execution,
    changes,
    materializeValues
  )
  return changes
}

interface DiffExecution {
  deadline: number
  timeout: number
  checks: number
}

interface BisectSplit {
  oldIndex: number
  newIndex: number
}

function diffRange<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  execution: DiffExecution,
  changes: DiffChange[],
  materializeValues: boolean
): void {
  checkDeadline(execution, true)

  let prefixLength = 0
  while (
    oldStart + prefixLength < oldEnd &&
    newStart + prefixLength < newEnd &&
    equals(
      oldSeq[oldStart + prefixLength]!,
      newSeq[newStart + prefixLength]!
    )
  ) {
    prefixLength++
    checkDeadline(execution)
  }

  appendChange(
    changes,
    'keep',
    oldSeq,
    oldStart,
    oldStart + prefixLength,
    materializeValues
  )
  oldStart += prefixLength
  newStart += prefixLength

  let suffixLength = 0
  while (
    oldEnd - suffixLength > oldStart &&
    newEnd - suffixLength > newStart &&
    equals(
      oldSeq[oldEnd - suffixLength - 1]!,
      newSeq[newEnd - suffixLength - 1]!
    )
  ) {
    suffixLength++
    checkDeadline(execution)
  }

  const oldMiddleEnd = oldEnd - suffixLength
  const newMiddleEnd = newEnd - suffixLength

  if (oldStart === oldMiddleEnd) {
    appendChange(
      changes,
      'insert',
      newSeq,
      newStart,
      newMiddleEnd,
      materializeValues
    )
  } else if (newStart === newMiddleEnd) {
    appendChange(
      changes,
      'delete',
      oldSeq,
      oldStart,
      oldMiddleEnd,
      materializeValues
    )
  } else {
    const split = findBisectSplit(
      oldSeq,
      oldStart,
      oldMiddleEnd,
      newSeq,
      newStart,
      newMiddleEnd,
      equals,
      execution
    )

    if (
      !split ||
      (split.oldIndex === oldStart && split.newIndex === newStart) ||
      (split.oldIndex === oldMiddleEnd && split.newIndex === newMiddleEnd)
    ) {
      appendChange(
        changes,
        'delete',
        oldSeq,
        oldStart,
        oldMiddleEnd,
        materializeValues
      )
      appendChange(
        changes,
        'insert',
        newSeq,
        newStart,
        newMiddleEnd,
        materializeValues
      )
    } else {
      diffRange(
        oldSeq,
        oldStart,
        split.oldIndex,
        newSeq,
        newStart,
        split.newIndex,
        equals,
        execution,
        changes,
        materializeValues
      )
      diffRange(
        oldSeq,
        split.oldIndex,
        oldMiddleEnd,
        newSeq,
        split.newIndex,
        newMiddleEnd,
        equals,
        execution,
        changes,
        materializeValues
      )
    }
  }

  appendChange(
    changes,
    'keep',
    oldSeq,
    oldMiddleEnd,
    oldEnd,
    materializeValues
  )
}

function findBisectSplit<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  execution: DiffExecution
): BisectSplit | null {
  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  const maxDistance = Math.ceil((oldLength + newLength) / 2)
  const offset = maxDistance + 1
  const vectorLength = 2 * maxDistance + 3
  const forward = new Int32Array(vectorLength)
  const reverse = new Int32Array(vectorLength)
  forward.fill(-1)
  reverse.fill(-1)
  forward[offset + 1] = 0
  reverse[offset + 1] = 0

  const delta = oldLength - newLength
  const checkForwardOverlap = delta % 2 !== 0
  let forwardStart = 0
  let forwardEnd = 0
  let reverseStart = 0
  let reverseEnd = 0

  for (let distance = 0; distance <= maxDistance; distance++) {
    checkDeadline(execution, true)

    for (
      let diagonal = -distance + forwardStart;
      diagonal <= distance - forwardEnd;
      diagonal += 2
    ) {
      const vectorIndex = offset + diagonal
      let x: number
      if (
        diagonal === -distance ||
        (diagonal !== distance &&
          forward[vectorIndex - 1]! < forward[vectorIndex + 1]!)
      ) {
        x = forward[vectorIndex + 1]!
      } else {
        x = forward[vectorIndex - 1]! + 1
      }
      let y = x - diagonal

      while (
        x < oldLength &&
        y < newLength &&
        equals(oldSeq[oldStart + x]!, newSeq[newStart + y]!)
      ) {
        x++
        y++
        checkDeadline(execution)
      }
      forward[vectorIndex] = x

      if (x > oldLength) {
        forwardEnd += 2
      } else if (y > newLength) {
        forwardStart += 2
      } else if (checkForwardOverlap) {
        const reverseIndex = offset + delta - diagonal
        if (
          reverseIndex >= 0 &&
          reverseIndex < vectorLength &&
          reverse[reverseIndex]! !== -1
        ) {
          const reverseX = oldLength - reverse[reverseIndex]!
          if (x >= reverseX) {
            return { oldIndex: oldStart + x, newIndex: newStart + y }
          }
        }
      }
    }

    for (
      let diagonal = -distance + reverseStart;
      diagonal <= distance - reverseEnd;
      diagonal += 2
    ) {
      const vectorIndex = offset + diagonal
      let x: number
      if (
        diagonal === -distance ||
        (diagonal !== distance &&
          reverse[vectorIndex - 1]! < reverse[vectorIndex + 1]!)
      ) {
        x = reverse[vectorIndex + 1]!
      } else {
        x = reverse[vectorIndex - 1]! + 1
      }
      let y = x - diagonal

      while (
        x < oldLength &&
        y < newLength &&
        equals(oldSeq[oldEnd - x - 1]!, newSeq[newEnd - y - 1]!)
      ) {
        x++
        y++
        checkDeadline(execution)
      }
      reverse[vectorIndex] = x

      if (x > oldLength) {
        reverseEnd += 2
      } else if (y > newLength) {
        reverseStart += 2
      } else if (!checkForwardOverlap) {
        const forwardDiagonal = delta - diagonal
        const forwardIndex = offset + forwardDiagonal
        if (
          forwardIndex >= 0 &&
          forwardIndex < vectorLength &&
          forward[forwardIndex]! !== -1
        ) {
          const forwardX = forward[forwardIndex]!
          const forwardY = forwardX - forwardDiagonal
          const reverseX = oldLength - x
          if (forwardX >= reverseX) {
            return {
              oldIndex: oldStart + forwardX,
              newIndex: newStart + forwardY,
            }
          }
        }
      }
    }
  }

  return null
}

function appendChange<T>(
  changes: DiffChange[],
  type: 'keep' | 'insert' | 'delete',
  sequence: T[],
  start: number,
  end: number,
  materializeValues: boolean
): void {
  if (end <= start) return

  const next: DiffChange = {
    value: materializeValues
      ? sequence.slice(start, end).map(String).join('')
      : '',
    count: end - start,
  }
  if (type === 'insert') next.added = true
  if (type === 'delete') next.removed = true

  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === Boolean(next.added) &&
    Boolean(previous.removed) === Boolean(next.removed)
  ) {
    previous.value += next.value
    previous.count = (previous.count ?? 0) + (next.count ?? 0)
  } else {
    changes.push(next)
  }
}

function createExecution(timeout: number | undefined): DiffExecution {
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

function checkDeadline(execution: DiffExecution, force: boolean = false): void {
  execution.checks++
  if (
    execution.deadline !== Infinity &&
    (force || (execution.checks & 1023) === 0) &&
    Date.now() >= execution.deadline
  ) {
    throw new DiffTimeoutError(execution.timeout)
  }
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
  return myersDiff([...oldStr], [...newStr], undefined, options)
}
