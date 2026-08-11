/**
 * Histogram diff implementation.
 *
 * Low-frequency matching values are collected into an ordered anchor chain.
 * Regions between anchors fall back to linear-space Myers.
 */

import {
  DiffTimeoutError,
  myersDiff,
  type MyersDiffOptions,
} from './myers.js'
import type { DiffChange, DiffResult, EqualityFn } from '../types.js'

export interface HistogramDiffOptions<T> extends MyersDiffOptions {
  /** Maximum occurrence count for an anchor candidate (default: 64) */
  maxFrequency?: number
  /** Stable comparison key; defaults to the value itself */
  key?: (value: T) => unknown
}

interface HistogramTiming {
  deadline: number
  timeout: number
}

interface Anchor {
  oldIndex: number
  newIndex: number
}

const MAX_ANCHOR_CANDIDATES = 1_000_000

export function histogramDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T> = (a, b) => a === b,
  options?: HistogramDiffOptions<T>
): DiffResult {
  const timing = createTiming(options?.timeout)
  const maxFrequency = options?.maxFrequency ?? 64
  if (!Number.isSafeInteger(maxFrequency) || maxFrequency < 1) {
    throw new RangeError('Histogram maxFrequency must be a positive safe integer')
  }
  checkDeadline(timing)

  const changes: DiffResult = []
  const keyOf = options?.key ?? ((value: T) => value)
  let oldStart = 0
  let newStart = 0

  while (
    oldStart < oldSeq.length &&
    newStart < newSeq.length &&
    equals(oldSeq[oldStart]!, newSeq[newStart]!)
  ) {
    oldStart++
    newStart++
    if ((oldStart & 1023) === 0) checkDeadline(timing)
  }
  appendRange(changes, 'keep', oldSeq, 0, oldStart)

  let suffixLength = 0
  while (
    oldSeq.length - suffixLength > oldStart &&
    newSeq.length - suffixLength > newStart &&
    equals(
      oldSeq[oldSeq.length - suffixLength - 1]!,
      newSeq[newSeq.length - suffixLength - 1]!
    )
  ) {
    suffixLength++
    if ((suffixLength & 1023) === 0) checkDeadline(timing)
  }

  const oldEnd = oldSeq.length - suffixLength
  const newEnd = newSeq.length - suffixLength

  if (oldStart === oldEnd) {
    appendRange(changes, 'insert', newSeq, newStart, newEnd)
  } else if (newStart === newEnd) {
    appendRange(changes, 'delete', oldSeq, oldStart, oldEnd)
  } else {
    const anchors = findAnchorChain(
      oldSeq,
      oldStart,
      oldEnd,
      newSeq,
      newStart,
      newEnd,
      equals,
      keyOf,
      maxFrequency,
      timing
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
      timing
    )
  }

  appendRange(changes, 'keep', oldSeq, oldEnd, oldSeq.length)
  return changes
}

function findAnchorChain<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  keyOf: (value: T) => unknown,
  maxFrequency: number,
  timing: HistogramTiming
): Anchor[] {
  const oldPositions = buildPositions(oldSeq, oldStart, oldEnd, keyOf, timing)
  const newPositions = buildPositions(newSeq, newStart, newEnd, keyOf, timing)
  let candidateCount = 0

  for (const [key, oldIndices] of oldPositions) {
    const newIndices = newPositions.get(key)
    if (!newIndices) continue
    const frequency = Math.max(oldIndices.length, newIndices.length)
    if (frequency > maxFrequency) continue
    candidateCount += oldIndices.length * newIndices.length
    if (candidateCount > MAX_ANCHOR_CANDIDATES) return []
  }

  if (candidateCount === 0) return []
  const candidates: Anchor[] = []

  // Iterating old indices globally preserves old-sequence order. New matches
  // for the same old index are emitted in reverse so a strictly increasing
  // subsequence cannot select that old token more than once.
  for (let oldIndex = oldStart; oldIndex < oldEnd; oldIndex++) {
    if ((oldIndex & 1023) === 0) checkDeadline(timing)
    const key = keyOf(oldSeq[oldIndex]!)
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
      if (equals(oldSeq[oldIndex]!, newSeq[newIndex]!)) {
        candidates.push({ oldIndex, newIndex })
      }
    }
  }

  return longestIncreasingAnchorChain(candidates, timing)
}

function longestIncreasingAnchorChain(
  candidates: Anchor[],
  timing: HistogramTiming
): Anchor[] {
  if (candidates.length <= 1) return candidates

  const parents = new Int32Array(candidates.length)
  parents.fill(-1)
  const tails: number[] = []

  for (let index = 0; index < candidates.length; index++) {
    if ((index & 1023) === 0) checkDeadline(timing)
    const newIndex = candidates[index]!.newIndex
    let low = 0
    let high = tails.length

    while (low < high) {
      const middle = (low + high) >>> 1
      if (candidates[tails[middle]!]!.newIndex < newIndex) low = middle + 1
      else high = middle
    }

    if (low > 0) parents[index] = tails[low - 1]!
    tails[low] = index
  }

  const anchors: Anchor[] = []
  let current = tails[tails.length - 1] ?? -1
  while (current !== -1) {
    anchors.push(candidates[current]!)
    current = parents[current]!
  }
  return anchors.reverse()
}

function appendAnchoredDiff<T>(
  changes: DiffResult,
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  anchors: Anchor[],
  equals: EqualityFn<T>,
  timing: HistogramTiming
): void {
  let oldPosition = oldStart
  let newPosition = newStart

  for (const anchor of anchors) {
    if (oldPosition < anchor.oldIndex || newPosition < anchor.newIndex) {
      appendChanges(
        changes,
        myersDiff(
          oldSeq.slice(oldPosition, anchor.oldIndex),
          newSeq.slice(newPosition, anchor.newIndex),
          equals,
          { timeout: remainingTime(timing) }
        )
      )
    }
    appendValue(changes, 'keep', oldSeq[anchor.oldIndex]!)
    oldPosition = anchor.oldIndex + 1
    newPosition = anchor.newIndex + 1
  }

  if (oldPosition < oldEnd || newPosition < newEnd) {
    appendChanges(
      changes,
      myersDiff(
        oldSeq.slice(oldPosition, oldEnd),
        newSeq.slice(newPosition, newEnd),
        equals,
        { timeout: remainingTime(timing) }
      )
    )
  }
}

function buildPositions<T>(
  sequence: T[],
  start: number,
  end: number,
  keyOf: (value: T) => unknown,
  timing: HistogramTiming
): Map<unknown, number[]> {
  const positions = new Map<unknown, number[]>()
  for (let index = start; index < end; index++) {
    if ((index & 1023) === 0) checkDeadline(timing)
    const key = keyOf(sequence[index]!)
    const indices = positions.get(key)
    if (indices) indices.push(index)
    else positions.set(key, [index])
  }
  return positions
}

function appendRange<T>(
  changes: DiffResult,
  type: 'keep' | 'insert' | 'delete',
  sequence: T[],
  start: number,
  end: number
): void {
  if (end <= start) return
  const change: DiffChange = {
    value: sequence.slice(start, end).map(String).join(''),
    count: end - start,
  }
  if (type === 'insert') change.added = true
  if (type === 'delete') change.removed = true
  appendChange(changes, change)
}

function appendValue<T>(
  changes: DiffResult,
  type: 'keep' | 'insert' | 'delete',
  value: T
): void {
  const change: DiffChange = { value: String(value), count: 1 }
  if (type === 'insert') change.added = true
  if (type === 'delete') change.removed = true
  appendChange(changes, change)
}

function appendChanges(target: DiffResult, source: DiffResult): void {
  for (const change of source) appendChange(target, change)
}

function appendChange(target: DiffResult, change: DiffChange): void {
  const previous = target[target.length - 1]
  if (
    previous &&
    Boolean(previous.added) === Boolean(change.added) &&
    Boolean(previous.removed) === Boolean(change.removed)
  ) {
    previous.value += change.value
    previous.count = (previous.count ?? 0) + (change.count ?? 0)
  } else {
    target.push({ ...change })
  }
}

function createTiming(timeout: number | undefined): HistogramTiming {
  const resolved = timeout ?? 5000
  if (
    resolved !== Infinity &&
    (!Number.isFinite(resolved) || resolved < 0)
  ) {
    throw new RangeError('Diff timeout must be a non-negative number or Infinity')
  }
  return {
    deadline: resolved === Infinity ? Infinity : Date.now() + resolved,
    timeout: resolved,
  }
}

function checkDeadline(timing: HistogramTiming): void {
  if (timing.deadline !== Infinity && Date.now() >= timing.deadline) {
    throw new DiffTimeoutError(timing.timeout)
  }
}

function remainingTime(timing: HistogramTiming): number {
  return timing.deadline === Infinity
    ? Infinity
    : Math.max(0, timing.deadline - Date.now())
}
