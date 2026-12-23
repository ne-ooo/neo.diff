/**
 * Explicit longest-common-subsequence diff implementation.
 *
 * This algorithm is intentionally quadratic and is useful when callers want
 * deterministic LCS tie-breaking rather than Myers' edit-graph traversal.
 */

import {
  DiffTimeoutError,
  appendMyersChange,
  defaultEquals,
  type MyersDiffOptions,
} from './myers-internal.js'
import type { DiffChange, DiffResult, EqualityFn } from '../types.js'

const MAX_LCS_CELLS = 10_000_000
const KEEP = 0
const INSERT = 1
const DELETE = 2

export function lcsDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals,
  options?: MyersDiffOptions
): DiffResult {
  const timeout = validateTimeout(options?.timeout)
  const deadline = timeout === Infinity ? Infinity : Date.now() + timeout
  const fullCells = (oldSeq.length + 1) * (newSeq.length + 1)

  if (fullCells > MAX_LCS_CELLS) {
    throw new RangeError(
      `LCS matrix exceeds safety limit of ${MAX_LCS_CELLS.toLocaleString()} cells`
    )
  }
  checkDeadline(deadline, timeout)

  let oldStart = 0
  let newStart = 0
  const strictEquality = equals === defaultEquals
  if (strictEquality) {
    const maxPrefix = Math.min(oldSeq.length, newSeq.length)
    while (oldStart < maxPrefix && oldSeq[oldStart] === newSeq[newStart]) {
      oldStart++
      newStart++
      if ((oldStart & 1023) === 0) checkDeadline(deadline, timeout)
    }
  } else {
    while (
      oldStart < oldSeq.length &&
      newStart < newSeq.length &&
      equals(oldSeq[oldStart]!, newSeq[newStart]!)
    ) {
      oldStart++
      newStart++
      if ((oldStart & 1023) === 0) checkDeadline(deadline, timeout)
    }
  }

  let suffixLength = 0
  if (strictEquality) {
    const maxSuffix = Math.min(oldSeq.length - oldStart, newSeq.length - newStart)
    while (
      suffixLength < maxSuffix &&
      oldSeq[oldSeq.length - suffixLength - 1] ===
        newSeq[newSeq.length - suffixLength - 1]
    ) {
      suffixLength++
      if ((suffixLength & 1023) === 0) checkDeadline(deadline, timeout)
    }
  } else {
    while (
      oldSeq.length - suffixLength > oldStart &&
      newSeq.length - suffixLength > newStart &&
      equals(
        oldSeq[oldSeq.length - suffixLength - 1]!,
        newSeq[newSeq.length - suffixLength - 1]!
      )
    ) {
      suffixLength++
      if ((suffixLength & 1023) === 0) checkDeadline(deadline, timeout)
    }
  }

  const oldEnd = oldSeq.length - suffixLength
  const newEnd = newSeq.length - suffixLength
  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  if (oldLength === 0 || newLength === 0) {
    checkDeadline(deadline, timeout)
    const changes: DiffResult = []
    // Snapshot middle elements right-to-left BEFORE materializing the prefix
    // so a prefix toString() mutating the array cannot alter middle values.
    let middleValues: unknown[] | undefined
    if (oldLength === 0 && newLength > 0) {
      middleValues = snapshotLcsMiddleRange(newSeq, newStart, newEnd, deadline, timeout)
    } else if (newLength === 0 && oldLength > 0) {
      middleValues = snapshotLcsMiddleRange(oldSeq, oldStart, oldEnd, deadline, timeout)
    }
    appendMyersChange(changes, 'keep', oldSeq, 0, oldStart, true)
    if (middleValues !== undefined) {
      appendSnapshottedLcsMiddle(
        changes,
        oldLength === 0 ? INSERT : DELETE,
        middleValues
      )
    }
    appendMyersChange(changes, 'keep', oldSeq, oldEnd, oldSeq.length, true)
    return changes
  }
  const columns = newLength + 1
  const directions = new Uint8Array((oldLength + 1) * columns)
  let previous = new Uint16Array(columns)
  let current = new Uint16Array(columns)

  for (let oldIndex = 1; oldIndex <= oldLength; oldIndex++) {
    checkDeadline(deadline, timeout)
    current[0] = 0
    const directionOffset = oldIndex * columns
    const oldValue = oldSeq[oldStart + oldIndex - 1]!

    for (let newIndex = 1; newIndex <= newLength; newIndex++) {
      if ((newIndex & 4095) === 0) checkDeadline(deadline, timeout)
      const matches = strictEquality
        ? oldValue === newSeq[newStart + newIndex - 1]!
        : equals(oldValue, newSeq[newStart + newIndex - 1]!)

      if (matches) {
        current[newIndex] = previous[newIndex - 1]! + 1
        directions[directionOffset + newIndex] = KEEP
      } else if (current[newIndex - 1]! >= previous[newIndex]!) {
        current[newIndex] = current[newIndex - 1]!
        directions[directionOffset + newIndex] = INSERT
      } else {
        current[newIndex] = previous[newIndex]!
        directions[directionOffset + newIndex] = DELETE
      }
    }

    const swap = previous
    previous = current
    current = swap
  }

  const maxOperations = oldLength + newLength
  const operationTypes = new Uint8Array(maxOperations)
  const operationValues: T[] = new Array(maxOperations)
  let operationCount = 0
  let oldIndex = oldLength
  let newIndex = newLength

  while (oldIndex > 0 || newIndex > 0) {
    if ((operationCount & 1023) === 0) checkDeadline(deadline, timeout)
    let type: number
    let value: T

    if (oldIndex === 0) {
      type = INSERT
      value = newSeq[newStart + newIndex - 1]!
      newIndex--
    } else if (newIndex === 0) {
      type = DELETE
      value = oldSeq[oldStart + oldIndex - 1]!
      oldIndex--
    } else {
      type = directions[oldIndex * columns + newIndex]!
      if (type === KEEP) {
        value = oldSeq[oldStart + oldIndex - 1]!
        oldIndex--
        newIndex--
      } else if (type === INSERT) {
        value = newSeq[newStart + newIndex - 1]!
        newIndex--
      } else {
        value = oldSeq[oldStart + oldIndex - 1]!
        oldIndex--
      }
    }

    operationTypes[operationCount] = type
    operationValues[operationCount] = value
    operationCount++
  }

  const changes: DiffResult = []
  appendMyersChange(changes, 'keep', oldSeq, 0, oldStart, true)
  for (let index = operationCount - 1; index >= 0; index--) {
    appendValue(changes, operationTypes[index]!, operationValues[index]!)
  }
  appendMyersChange(changes, 'keep', oldSeq, oldEnd, oldSeq.length, true)
  return changes
}

export function lcsDiffString(
  oldValue: string,
  newValue: string,
  options?: MyersDiffOptions
): DiffResult {
  return lcsDiff([...oldValue], [...newValue], undefined, options)
}

function snapshotLcsMiddleRange<T>(
  sequence: T[],
  start: number,
  end: number,
  deadline: number,
  timeout: number
): unknown[] {
  const count = end - start
  const values: unknown[] = new Array(count)
  for (let i = count - 1, op = 0; i >= 0; i--, op++) {
    if ((op & 1023) === 0) checkDeadline(deadline, timeout)
    values[i] = sequence[start + i]
  }
  return values
}

function appendSnapshottedLcsMiddle(
  changes: DiffResult,
  type: number,
  values: unknown[]
): void {
  const count = values.length
  if (count <= 0) return
  let out = ''
  for (let i = 0; i < count; i++) {
    const v = values[i]
    out += typeof v === 'string' ? v : String(v)
  }
  const added = type === INSERT
  const removed = type === DELETE
  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === added &&
    Boolean(previous.removed) === removed
  ) {
    previous.value += out
    previous.count = (previous.count ?? 0) + count
    return
  }
  const change: DiffChange = { value: out, count }
  if (added) change.added = true
  if (removed) change.removed = true
  changes.push(change)
}

function appendValue<T>(
  changes: DiffResult,
  type: number,
  value: T
): void {
  const str = typeof value === 'string' ? value : String(value)
  const added = type === INSERT
  const removed = type === DELETE
  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === added &&
    Boolean(previous.removed) === removed
  ) {
    previous.value += str
    previous.count = (previous.count ?? 0) + 1
    return
  }
  const change: DiffChange = { value: str, count: 1 }
  if (added) change.added = true
  if (removed) change.removed = true
  changes.push(change)
}

function validateTimeout(timeout: number | undefined): number {
  const resolved = timeout ?? 5000
  if (
    resolved !== Infinity &&
    (!Number.isFinite(resolved) || resolved < 0)
  ) {
    throw new RangeError('Diff timeout must be a non-negative number or Infinity')
  }
  return resolved
}

function checkDeadline(deadline: number, timeout: number): void {
  if (deadline !== Infinity && Date.now() >= deadline) {
    throw new DiffTimeoutError(timeout)
  }
}
