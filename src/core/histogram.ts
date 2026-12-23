/**
 * Histogram diff implementation.
 *
 * Low-frequency matching values are collected into an ordered anchor chain.
 * Regions between anchors fall back to linear-space Myers.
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

export interface HistogramDiffOptions<T> extends MyersDiffOptions {
  /** Maximum occurrence count for an anchor candidate (default: 64) */
  maxFrequency?: number
  /** Stable comparison key; defaults to the value itself */
  key?: (value: T) => unknown
}

interface AnchorPairs {
  oldIndices: Int32Array
  newIndices: Int32Array
  count: number
}

const EMPTY_ANCHORS: AnchorPairs = {
  oldIndices: new Int32Array(0),
  newIndices: new Int32Array(0),
  count: 0,
}

const MAX_ANCHOR_CANDIDATES = 1_000_000

export function histogramDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = defaultEquals,
  options?: HistogramDiffOptions<T>
): DiffResult {
  const execution = createMyersExecution(options?.timeout)
  try {
    const maxFrequency = options?.maxFrequency ?? 64
    if (!Number.isSafeInteger(maxFrequency) || maxFrequency < 1) {
      throw new RangeError('Histogram maxFrequency must be a positive safe integer')
    }
    checkMyersDeadline(execution, true)

    const changes: DiffResult = []
    const strictEq = equals === defaultEquals
    const keyOf = options?.key
    let oldStart = 0
    let newStart = 0

    if (strictEq) {
      while (
        oldStart < oldSeq.length &&
        newStart < newSeq.length &&
        oldSeq[oldStart] === newSeq[newStart]
      ) {
        oldStart++
        newStart++
        if ((oldStart & 1023) === 0) checkMyersDeadline(execution, true)
      }
    } else {
      while (
        oldStart < oldSeq.length &&
        newStart < newSeq.length &&
        equals(oldSeq[oldStart]!, newSeq[newStart]!)
      ) {
        oldStart++
        newStart++
        if ((oldStart & 1023) === 0) checkMyersDeadline(execution, true)
      }
    }
    appendMyersChange(changes, 'keep', oldSeq, 0, oldStart, true)

    // Read live lengths during and after suffix comparison in case a prefix toString() or getter resized an input.
    let suffixLength = 0
    if (strictEq) {
      while (
        oldSeq.length - suffixLength > oldStart &&
        newSeq.length - suffixLength > newStart &&
        oldSeq[oldSeq.length - suffixLength - 1] ===
          newSeq[newSeq.length - suffixLength - 1]
      ) {
        suffixLength++
        if ((suffixLength & 1023) === 0) checkMyersDeadline(execution, true)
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
        if ((suffixLength & 1023) === 0) checkMyersDeadline(execution, true)
      }
    }

    const oldEnd = oldSeq.length - suffixLength
    const newEnd = newSeq.length - suffixLength

    if (oldStart >= oldEnd) {
      appendMyersChange(changes, 'insert', newSeq, newStart, newEnd, true)
    } else if (newStart >= newEnd) {
      appendMyersChange(changes, 'delete', oldSeq, oldStart, oldEnd, true)
    } else {
      const anchors = findAnchorChain(
        oldSeq,
        oldStart,
        oldEnd,
        newSeq,
        newStart,
        newEnd,
        equals,
        strictEq,
        keyOf,
        maxFrequency,
        execution
      )
      appendAnchoredDiff(
        changes,
        oldSeq,
        oldStart,
        oldEnd,
        newSeq,
        newStart,
        newEnd,
        anchors,
        equals,
        execution
      )
    }

    appendMyersChange(changes, 'keep', oldSeq, oldEnd, oldSeq.length, true)
    return changes
  } finally {
    releaseMyersExecution(execution)
  }
}

function findAnchorChain<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  strictEq: boolean,
  keyOf: ((value: T) => unknown) | undefined,
  maxFrequency: number,
  execution: DiffExecution
): AnchorPairs {
  const oldMidLen = oldEnd - oldStart
  const oldKeys = keyOf ? new Array<unknown>(oldMidLen) : undefined
  const oldPositions = buildPositions(oldSeq, oldStart, oldEnd, keyOf, oldKeys, execution)
  const newPositions = buildPositions(newSeq, newStart, newEnd, keyOf, undefined, execution)
  let candidateCount = 0

  for (const [key, oldIndices] of oldPositions) {
    const newIndices = newPositions.get(key)
    if (!newIndices) continue
    const frequency = Math.max(oldIndices.length, newIndices.length)
    if (frequency > maxFrequency) continue
    candidateCount += oldIndices.length * newIndices.length
    if (candidateCount > MAX_ANCHOR_CANDIDATES) return EMPTY_ANCHORS
  }

  if (candidateCount === 0) return EMPTY_ANCHORS
  const candOld = new Int32Array(candidateCount)
  const candNew = new Int32Array(candidateCount)
  let candLen = 0

  // Iterating old indices globally preserves old-sequence order. New matches
  // for the same old index are emitted in reverse so a strictly increasing
  // subsequence cannot select that old token more than once.
  for (let oldIndex = oldStart; oldIndex < oldEnd; oldIndex++) {
    if ((oldIndex & 1023) === 0) checkMyersDeadline(execution, true)
    const oldVal = oldSeq[oldIndex]!
    const key = oldKeys ? oldKeys[oldIndex - oldStart] : oldVal
    const oldIndices = oldPositions.get(key)!
    const newIndices = newPositions.get(key)
    if (
      !newIndices ||
      Math.max(oldIndices.length, newIndices.length) > maxFrequency
    ) {
      continue
    }

    for (let position = newIndices.length - 1; position >= 0; position--) {
      const newIndex = newIndices[position]!
      if (strictEq ? oldVal === newSeq[newIndex] : equals(oldVal, newSeq[newIndex]!)) {
        candOld[candLen] = oldIndex
        candNew[candLen] = newIndex
        candLen++
      }
    }
  }

  return longestIncreasingAnchorChain(candOld, candNew, candLen, execution)
}

function longestIncreasingAnchorChain(
  candOld: Int32Array,
  candNew: Int32Array,
  candLen: number,
  execution: DiffExecution
): AnchorPairs {
  if (candLen === 0) return EMPTY_ANCHORS
  if (candLen === 1) return { oldIndices: candOld, newIndices: candNew, count: 1 }

  const parents = new Int32Array(candLen).fill(-1)
  const tails = new Int32Array(candLen)
  let tailLen = 0

  for (let index = 0; index < candLen; index++) {
    if ((index & 1023) === 0) checkMyersDeadline(execution, true)
    const newIndex = candNew[index]!
    let low = 0
    let high = tailLen

    while (low < high) {
      const middle = (low + high) >>> 1
      if (candNew[tails[middle]!]! < newIndex) low = middle + 1
      else high = middle
    }

    if (low > 0) parents[index] = tails[low - 1]!
    tails[low] = index
    if (low === tailLen) tailLen++
  }

  const outOld = new Int32Array(tailLen)
  const outNew = new Int32Array(tailLen)
  let current = tails[tailLen - 1]!
  for (let write = tailLen - 1; write >= 0; write--) {
    outOld[write] = candOld[current]!
    outNew[write] = candNew[current]!
    current = parents[current]!
  }
  return { oldIndices: outOld, newIndices: outNew, count: tailLen }
}

function appendAnchoredDiff<T>(
  changes: DiffResult,
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  anchors: AnchorPairs,
  equals: EqualityFn<T>,
  execution: DiffExecution
): void {
  const anchorOld = anchors.oldIndices
  const anchorNew = anchors.newIndices
  const anchorCount = anchors.count
  let oldPosition = oldStart
  let newPosition = newStart
  let i = 0

  while (i < anchorCount) {
    const aOld = anchorOld[i]!
    const aNew = anchorNew[i]!
    if (oldPosition < aOld || newPosition < aNew) {
      if (oldPosition === aOld) {
        checkMyersDeadline(execution, true)
        appendMyersChange(
          changes,
          'insert',
          newSeq,
          newPosition,
          Math.min(aNew, newSeq.length),
          true
        )
      } else if (newPosition === aNew) {
        checkMyersDeadline(execution, true)
        appendMyersChange(
          changes,
          'delete',
          oldSeq,
          oldPosition,
          Math.min(aOld, oldSeq.length),
          true
        )
      } else {
        const oldGap = oldSeq.slice(oldPosition, aOld)
        const newGap = newSeq.slice(newPosition, aNew)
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

    const runStart = aOld
    let runEnd = aOld + 1
    let nextNew = aNew + 1
    i++
    while (i < anchorCount && anchorOld[i] === runEnd && anchorNew[i] === nextNew) {
      runEnd++
      nextNew++
      i++
    }
    appendIndexedChange(changes, 'keep', oldSeq, runStart, runEnd)
    oldPosition = runEnd
    newPosition = nextNew
  }

  if (oldPosition < oldEnd || newPosition < newEnd) {
    if (oldPosition === oldEnd) {
      checkMyersDeadline(execution, true)
      appendMyersChange(
        changes,
        'insert',
        newSeq,
        newPosition,
        Math.min(newEnd, newSeq.length),
        true
      )
    } else if (newPosition === newEnd) {
      checkMyersDeadline(execution, true)
      appendMyersChange(
        changes,
        'delete',
        oldSeq,
        oldPosition,
        Math.min(oldEnd, oldSeq.length),
        true
      )
    } else {
      const oldGap = oldSeq.slice(oldPosition, oldEnd)
      const newGap = newSeq.slice(newPosition, newEnd)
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
}

function buildPositions<T>(
  sequence: T[],
  start: number,
  end: number,
  keyOf: ((value: T) => unknown) | undefined,
  cachedKeys: unknown[] | undefined,
  execution: DiffExecution
): Map<unknown, number[]> {
  const positions = new Map<unknown, number[]>()
  for (let index = start; index < end; index++) {
    if ((index & 1023) === 0) checkMyersDeadline(execution, true)
    const key = keyOf ? keyOf(sequence[index]!) : sequence[index]
    if (cachedKeys) cachedKeys[index - start] = key
    const indices = positions.get(key)
    if (indices) indices.push(index)
    else positions.set(key, [index])
  }
  return positions
}
