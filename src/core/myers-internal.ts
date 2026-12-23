/**
 * Internal Myers diff primitives shared by Myers, Patience, Histogram, LCS,
 * and text diffing without widening the public `@lpm.dev/neo.diff/myers` API.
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

export function defaultEquals<T>(a: T, b: T): boolean {
  return a === b
}

// Reusable scratch execution and bisect vectors for small/medium synchronous calls.
// Guarded by `scratchInUse` so re-entrant custom comparators allocate their own.
const SCRATCH_SIZE = 256
const scratchForward = new Int32Array(SCRATCH_SIZE).fill(-1)
const scratchReverse = new Int32Array(SCRATCH_SIZE).fill(-1)
const scratchExecution: DiffExecution = {
  deadline: Infinity,
  timeout: 5000,
  strictDeadline: false,
  explicitTimeout: false,
  checks: 0,
  forward: scratchForward,
  reverse: scratchReverse,
  splitOld: 0,
  splitNew: 0,
}
let scratchInUse = false

const INTERN_THRESHOLD = 128
const EMPTY_INT32 = new Int32Array(0)

export interface DiffExecution {
  deadline: number
  timeout: number
  strictDeadline: boolean
  explicitTimeout: boolean
  checks: number
  forward: Int32Array
  reverse: Int32Array
  splitOld: number
  splitNew: number
}

export function createMyersExecution(
  timeout: number | undefined,
  trustedPrimitives: boolean = false
): DiffExecution {
  const resolvedTimeout = timeout ?? 5000
  if (
    resolvedTimeout !== Infinity &&
    (!Number.isFinite(resolvedTimeout) || resolvedTimeout < 0)
  ) {
    throw new RangeError('Diff timeout must be a non-negative number or Infinity')
  }

  const deadline =
    resolvedTimeout === Infinity ? Infinity : Date.now() + resolvedTimeout
  const explicitTimeout = timeout !== undefined && resolvedTimeout !== Infinity
  const strictDeadline =
    resolvedTimeout !== Infinity && (!trustedPrimitives || explicitTimeout)

  if (!scratchInUse) {
    scratchInUse = true
    scratchExecution.deadline = deadline
    scratchExecution.timeout = resolvedTimeout
    scratchExecution.strictDeadline = strictDeadline
    scratchExecution.explicitTimeout = explicitTimeout
    scratchExecution.checks = 0
    scratchExecution.forward = scratchForward
    scratchExecution.reverse = scratchReverse
    scratchExecution.splitOld = 0
    scratchExecution.splitNew = 0
    return scratchExecution
  }

  return {
    deadline,
    timeout: resolvedTimeout,
    strictDeadline,
    explicitTimeout,
    checks: 0,
    forward: EMPTY_INT32,
    reverse: EMPTY_INT32,
    splitOld: 0,
    splitNew: 0,
  }
}

export function releaseMyersExecution(execution: DiffExecution): void {
  if (execution === scratchExecution) {
    scratchExecution.forward = scratchForward
    scratchExecution.reverse = scratchReverse
    scratchInUse = false
  }
}

function ensureVectors(execution: DiffExecution, vectorLength: number): void {
  if (execution.forward.length >= vectorLength) return
  const nextLen = Math.max(vectorLength, execution.forward.length * 2, 256)
  execution.forward = new Int32Array(nextLen).fill(-1)
  execution.reverse = new Int32Array(nextLen).fill(-1)
}

export function checkMyersDeadline(
  execution: DiffExecution,
  force: boolean = false
): void {
  execution.checks++
  if (
    execution.deadline !== Infinity &&
    (force || (execution.checks & 1023) === 0) &&
    Date.now() >= execution.deadline
  ) {
    throw new DiffTimeoutError(execution.timeout)
  }
}

export function sliceToString<T>(
  sequence: T[],
  start: number,
  end: number,
  execution?: DiffExecution
): string {
  const len = end - start
  if (len <= 0) return ''
  if (len === 1) {
    if (!(start in sequence)) return ''
    const v = sequence[start]
    if (typeof v === 'string') return v
    if (
      execution !== undefined &&
      v !== null &&
      (typeof v === 'object' || typeof v === 'function')
    ) {
      execution.strictDeadline = true
    }
    return String(v)
  }
  let out = ''
  for (let i = start; i < end; i++) {
    if (!(i in sequence)) {
      const restLen = end - i
      const rest: unknown[] = new Array(restLen)
      for (let j = i + 1; j < end; j++) {
        if (j in sequence) {
          rest[j - i] = sequence[j]
        }
      }
      if (execution !== undefined) execution.strictDeadline = true
      return out + rest.map(String).join('')
    }
    const v = sequence[i]
    if (typeof v !== 'string') {
      const restLen = end - i
      const rest: unknown[] = new Array(restLen)
      rest[0] = v
      for (let j = i + 1; j < end; j++) {
        if (j in sequence) {
          rest[j - i] = sequence[j]
        }
      }
      if (execution !== undefined) execution.strictDeadline = true
      return out + rest.map(String).join('')
    }
    out += v
  }
  return out
}

export function sliceToStringIndexed<T>(
  sequence: T[],
  start: number,
  end: number,
  execution?: DiffExecution
): string {
  const len = end - start
  if (len <= 0) return ''
  if (len === 1) {
    const v = sequence[start]
    return typeof v === 'string' ? v : String(v)
  }
  const hasDeadline = execution !== undefined && execution.deadline !== Infinity
  let strict = execution !== undefined && execution.explicitTimeout
  let out = ''
  for (let i = start; i < end; i++) {
    if (
      hasDeadline &&
      (strict || (i & 1023) === 0) &&
      Date.now() >= execution.deadline
    ) {
      throw new DiffTimeoutError(execution.timeout)
    }
    const v = sequence[i]
    if (typeof v === 'string') {
      out += v
    } else {
      if (v !== null && (typeof v === 'object' || typeof v === 'function')) {
        strict = true
      }
      out += String(v)
    }
  }
  return out
}

export function appendIndexedChange<T>(
  changes: DiffChange[],
  type: 'keep' | 'insert' | 'delete',
  sequence: T[],
  start: number,
  end: number,
  execution?: DiffExecution
): void {
  if (end <= start) return

  const count = end - start
  const added = type === 'insert'
  const removed = type === 'delete'
  const value = sliceToStringIndexed(sequence, start, end, execution)

  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === added &&
    Boolean(previous.removed) === removed
  ) {
    previous.value += value
    previous.count = (previous.count ?? 0) + count
    return
  }

  const next: DiffChange = { value, count }
  if (added) next.added = true
  if (removed) next.removed = true
  changes.push(next)
}

export function appendMyersChange<T>(
  changes: DiffChange[],
  type: 'keep' | 'insert' | 'delete',
  sequence: T[],
  start: number,
  end: number,
  materializeValues: boolean,
  execution?: DiffExecution
): void {
  if (end <= start) return

  const count = end - start
  const added = type === 'insert'
  const removed = type === 'delete'
  const value = materializeValues
    ? sliceToString(sequence, start, end, execution)
    : ''

  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === added &&
    Boolean(previous.removed) === removed
  ) {
    previous.value += value
    previous.count = (previous.count ?? 0) + count
    return
  }

  const next: DiffChange = { value, count }
  if (added) next.added = true
  if (removed) next.removed = true
  changes.push(next)
}

function appendStringChange(
  changes: DiffChange[],
  type: 'keep' | 'insert' | 'delete',
  str: string,
  start: number,
  end: number
): void {
  if (end <= start) return

  const count = end - start
  const added = type === 'insert'
  const removed = type === 'delete'
  const value = str.slice(start, end)

  const previous = changes[changes.length - 1]
  if (
    previous &&
    Boolean(previous.added) === added &&
    Boolean(previous.removed) === removed
  ) {
    previous.value += value
    previous.count = (previous.count ?? 0) + count
    return
  }

  const next: DiffChange = { value, count }
  if (added) next.added = true
  if (removed) next.removed = true
  changes.push(next)
}

export function runMyersDiff<T>(
  oldSeq: T[],
  newSeq: T[],
  equals: EqualityFn<T>,
  options: MyersDiffOptions | undefined,
  materializeValues: boolean,
  trustedPrimitives: boolean = false
): DiffResult {
  const changes: DiffChange[] = []
  const trusted = trustedPrimitives && equals === defaultEquals
  const execution = createMyersExecution(options?.timeout, trusted)
  try {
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
      materializeValues,
      false,
      trusted
    )
    return changes
  } finally {
    releaseMyersExecution(execution)
  }
}

export function myersDiffRange<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  execution: DiffExecution,
  changes: DiffChange[],
  materializeValues: boolean,
  skipEdgeTrim: boolean = false,
  allowIntern: boolean = false
): void {
  const strictEq = equals === defaultEquals
  diffRangeArray(
    oldSeq,
    oldStart,
    oldEnd,
    newSeq,
    newStart,
    newEnd,
    equals,
    strictEq,
    allowIntern,
    execution,
    changes,
    materializeValues,
    skipEdgeTrim
  )
}

function diffRangeArray<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  strictEq: boolean,
  allowIntern: boolean,
  execution: DiffExecution,
  changes: DiffChange[],
  materializeValues: boolean,
  skipEdgeTrim: boolean = false
): void {
  if (execution.strictDeadline) {
    checkMyersDeadline(execution, true)
  } else if (
    execution.deadline !== Infinity &&
    (++execution.checks & 63) === 0 &&
    Date.now() >= execution.deadline
  ) {
    throw new DiffTimeoutError(execution.timeout)
  }

  let suffixLength = 0
  if (!skipEdgeTrim) {
    let prefixLength = 0
    const maxPrefix = Math.min(oldEnd - oldStart, newEnd - newStart)
    if (strictEq) {
      while (
        prefixLength < maxPrefix &&
        oldSeq[oldStart + prefixLength] === newSeq[newStart + prefixLength]
      ) {
        prefixLength++
        checkMyersDeadline(execution)
      }
    } else {
      while (
        prefixLength < maxPrefix &&
        equals(oldSeq[oldStart + prefixLength]!, newSeq[newStart + prefixLength]!)
      ) {
        prefixLength++
        checkMyersDeadline(execution)
      }
    }

    if (prefixLength > 0) {
      appendMyersChange(
        changes,
        'keep',
        oldSeq,
        oldStart,
        oldStart + prefixLength,
        materializeValues,
        execution
      )
      oldStart += prefixLength
      newStart += prefixLength
    }

    const maxSuffix = Math.min(oldEnd - oldStart, newEnd - newStart)
    if (strictEq) {
      while (
        suffixLength < maxSuffix &&
        oldSeq[oldEnd - suffixLength - 1] === newSeq[newEnd - suffixLength - 1]
      ) {
        suffixLength++
        checkMyersDeadline(execution)
      }
    } else {
      while (
        suffixLength < maxSuffix &&
        equals(
          oldSeq[oldEnd - suffixLength - 1]!,
          newSeq[newEnd - suffixLength - 1]!
        )
      ) {
        suffixLength++
        checkMyersDeadline(execution)
      }
    }
  }

  const oldMiddleEnd = oldEnd - suffixLength
  const newMiddleEnd = newEnd - suffixLength
  const oldMidLen = oldMiddleEnd - oldStart
  const newMidLen = newMiddleEnd - newStart

  if (oldMidLen === 0) {
    appendMyersChange(
      changes,
      'insert',
      newSeq,
      newStart,
      newMiddleEnd,
      materializeValues,
      execution
    )
  } else if (newMidLen === 0) {
    appendMyersChange(
      changes,
      'delete',
      oldSeq,
      oldStart,
      oldMiddleEnd,
      materializeValues,
      execution
    )
  } else if (strictEq && allowIntern && oldMidLen + newMidLen >= INTERN_THRESHOLD) {
    // Intern trusted string tokens to dense 32-bit integer IDs so inner snake
    // comparisons operate on packed Int32Array slots instead of heap strings.
    const ids = new Map<unknown, number>()
    let nextId = 0
    const oldIds = new Int32Array(oldMidLen)
    const newIds = new Int32Array(newMidLen)

    for (let i = 0; i < oldMidLen; i++) {
      if ((i & 1023) === 0) checkMyersDeadline(execution, true)
      const val = oldSeq[oldStart + i]
      let id = ids.get(val)
      if (id === undefined) {
        id = nextId++
        ids.set(val, id)
      }
      oldIds[i] = id
    }
    for (let i = 0; i < newMidLen; i++) {
      if ((i & 1023) === 0) checkMyersDeadline(execution, true)
      const val = newSeq[newStart + i]
      let id = ids.get(val)
      if (id === undefined) {
        id = nextId++
        ids.set(val, id)
      }
      newIds[i] = id
    }

    diffRangeIds(
      oldIds,
      0,
      oldMidLen,
      newIds,
      0,
      newMidLen,
      oldSeq,
      oldStart,
      newSeq,
      newStart,
      execution,
      changes,
      materializeValues
    )
  } else {
    const found = findBisectSplitArray(
      oldSeq,
      oldStart,
      oldMiddleEnd,
      newSeq,
      newStart,
      newMiddleEnd,
      equals,
      strictEq,
      execution
    )

    if (
      !found ||
      (execution.splitOld === oldStart && execution.splitNew === newStart) ||
      (execution.splitOld === oldMiddleEnd && execution.splitNew === newMiddleEnd)
    ) {
      appendMyersChange(
        changes,
        'delete',
        oldSeq,
        oldStart,
        oldMiddleEnd,
        materializeValues,
        execution
      )
      appendMyersChange(
        changes,
        'insert',
        newSeq,
        newStart,
        newMiddleEnd,
        materializeValues,
        execution
      )
    } else {
      const midOld = execution.splitOld
      const midNew = execution.splitNew
      diffRangeArray(
        oldSeq,
        oldStart,
        midOld,
        newSeq,
        newStart,
        midNew,
        equals,
        strictEq,
        false,
        execution,
        changes,
        materializeValues
      )
      diffRangeArray(
        oldSeq,
        midOld,
        oldMiddleEnd,
        newSeq,
        midNew,
        newMiddleEnd,
        equals,
        strictEq,
        false,
        execution,
        changes,
        materializeValues
      )
    }
  }

  if (suffixLength > 0) {
    appendMyersChange(
      changes,
      'keep',
      oldSeq,
      oldMiddleEnd,
      oldEnd,
      materializeValues,
      execution
    )
  }
}

function findBisectSplitArray<T>(
  oldSeq: T[],
  oldStart: number,
  oldEnd: number,
  newSeq: T[],
  newStart: number,
  newEnd: number,
  equals: EqualityFn<T>,
  strictEq: boolean,
  execution: DiffExecution
): boolean {
  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  const maxDistance = Math.ceil((oldLength + newLength) / 2)
  const offset = maxDistance + 1
  const vectorLength = 2 * maxDistance + 3
  ensureVectors(execution, vectorLength)
  const forward = execution.forward
  const reverse = execution.reverse
  forward[offset + 1] = 0
  reverse[offset + 1] = 0

  const delta = oldLength - newLength
  const checkForwardOverlap = (delta & 1) !== 0
  const hasDeadline = execution.deadline !== Infinity
  const strictDeadline = execution.strictDeadline || !strictEq
  let forwardStart = 0
  let forwardEnd = 0
  let reverseStart = 0
  let reverseEnd = 0
  let maxD = 0

  try {
    for (let distance = 0; distance <= maxDistance; distance++) {
      maxD = distance
      if (
        hasDeadline &&
        (strictDeadline || (++execution.checks & 63) === 0) &&
        Date.now() >= execution.deadline
      ) {
        throw new DiffTimeoutError(execution.timeout)
      }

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
          (strictEq
            ? oldSeq[oldStart + x] === newSeq[newStart + y]
            : equals(oldSeq[oldStart + x]!, newSeq[newStart + y]!))
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 1023) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + x
              execution.splitNew = newStart + y
              return true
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
          (strictEq
            ? oldSeq[oldEnd - x - 1] === newSeq[newEnd - y - 1]
            : equals(oldSeq[oldEnd - x - 1]!, newSeq[newEnd - y - 1]!))
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 1023) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + forwardX
              execution.splitNew = newStart + forwardY
              return true
            }
          }
        }
      }
    }

    return false
  } finally {
    const clearStart = Math.max(0, offset - maxD - 1)
    const clearEnd = Math.min(vectorLength, offset + maxD + 2)
    forward.fill(-1, clearStart, clearEnd)
    reverse.fill(-1, clearStart, clearEnd)
  }
}

function diffRangeIds<T>(
  oldIds: Int32Array,
  oldStart: number,
  oldEnd: number,
  newIds: Int32Array,
  newStart: number,
  newEnd: number,
  oldSeq: T[],
  oldBase: number,
  newSeq: T[],
  newBase: number,
  execution: DiffExecution,
  changes: DiffChange[],
  materializeValues: boolean
): void {
  if (execution.strictDeadline) {
    checkMyersDeadline(execution, true)
  } else if (
    execution.deadline !== Infinity &&
    (++execution.checks & 63) === 0 &&
    Date.now() >= execution.deadline
  ) {
    throw new DiffTimeoutError(execution.timeout)
  }

  let prefixLength = 0
  const maxPrefix = Math.min(oldEnd - oldStart, newEnd - newStart)
  while (
    prefixLength < maxPrefix &&
    oldIds[oldStart + prefixLength] === newIds[newStart + prefixLength]
  ) {
    prefixLength++
    if ((prefixLength & 1023) === 0) checkMyersDeadline(execution, true)
  }
  if (prefixLength > 0) {
    appendMyersChange(
      changes,
      'keep',
      oldSeq,
      oldBase + oldStart,
      oldBase + oldStart + prefixLength,
      materializeValues,
      execution
    )
    oldStart += prefixLength
    newStart += prefixLength
  }

  let suffixLength = 0
  const maxSuffix = Math.min(oldEnd - oldStart, newEnd - newStart)
  while (
    suffixLength < maxSuffix &&
    oldIds[oldEnd - suffixLength - 1] === newIds[newEnd - suffixLength - 1]
  ) {
    suffixLength++
    if ((suffixLength & 1023) === 0) checkMyersDeadline(execution, true)
  }

  const oldMiddleEnd = oldEnd - suffixLength
  const newMiddleEnd = newEnd - suffixLength

  if (oldStart === oldMiddleEnd) {
    appendMyersChange(
      changes,
      'insert',
      newSeq,
      newBase + newStart,
      newBase + newMiddleEnd,
      materializeValues,
      execution
    )
  } else if (newStart === newMiddleEnd) {
    appendMyersChange(
      changes,
      'delete',
      oldSeq,
      oldBase + oldStart,
      oldBase + oldMiddleEnd,
      materializeValues,
      execution
    )
  } else {
    const found = findBisectSplitIds(
      oldIds,
      oldStart,
      oldMiddleEnd,
      newIds,
      newStart,
      newMiddleEnd,
      execution
    )

    if (
      !found ||
      (execution.splitOld === oldStart && execution.splitNew === newStart) ||
      (execution.splitOld === oldMiddleEnd && execution.splitNew === newMiddleEnd)
    ) {
      appendMyersChange(
        changes,
        'delete',
        oldSeq,
        oldBase + oldStart,
        oldBase + oldMiddleEnd,
        materializeValues,
        execution
      )
      appendMyersChange(
        changes,
        'insert',
        newSeq,
        newBase + newStart,
        newBase + newMiddleEnd,
        materializeValues,
        execution
      )
    } else {
      const midOld = execution.splitOld
      const midNew = execution.splitNew
      diffRangeIds(
        oldIds,
        oldStart,
        midOld,
        newIds,
        newStart,
        midNew,
        oldSeq,
        oldBase,
        newSeq,
        newBase,
        execution,
        changes,
        materializeValues
      )
      diffRangeIds(
        oldIds,
        midOld,
        oldMiddleEnd,
        newIds,
        midNew,
        newMiddleEnd,
        oldSeq,
        oldBase,
        newSeq,
        newBase,
        execution,
        changes,
        materializeValues
      )
    }
  }

  if (suffixLength > 0) {
    appendMyersChange(
      changes,
      'keep',
      oldSeq,
      oldBase + oldMiddleEnd,
      oldBase + oldEnd,
      materializeValues,
      execution
    )
  }
}

function findBisectSplitIds(
  oldIds: Int32Array,
  oldStart: number,
  oldEnd: number,
  newIds: Int32Array,
  newStart: number,
  newEnd: number,
  execution: DiffExecution
): boolean {
  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  const maxDistance = Math.ceil((oldLength + newLength) / 2)
  const offset = maxDistance + 1
  const vectorLength = 2 * maxDistance + 3
  ensureVectors(execution, vectorLength)
  const forward = execution.forward
  const reverse = execution.reverse
  forward[offset + 1] = 0
  reverse[offset + 1] = 0

  const delta = oldLength - newLength
  const checkForwardOverlap = (delta & 1) !== 0
  const hasDeadline = execution.deadline !== Infinity
  const strictDeadline = execution.strictDeadline
  let forwardStart = 0
  let forwardEnd = 0
  let reverseStart = 0
  let reverseEnd = 0
  let maxD = 0

  try {
    for (let distance = 0; distance <= maxDistance; distance++) {
      maxD = distance
      if (
        hasDeadline &&
        (strictDeadline || (++execution.checks & 63) === 0) &&
        Date.now() >= execution.deadline
      ) {
        throw new DiffTimeoutError(execution.timeout)
      }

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
          oldIds[oldStart + x] === newIds[newStart + y]
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 4095) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + x
              execution.splitNew = newStart + y
              return true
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
          oldIds[oldEnd - x - 1] === newIds[newEnd - y - 1]
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 4095) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + forwardX
              execution.splitNew = newStart + forwardY
              return true
            }
          }
        }
      }
    }

    return false
  } finally {
    const clearStart = Math.max(0, offset - maxD - 1)
    const clearEnd = Math.min(vectorLength, offset + maxD + 2)
    forward.fill(-1, clearStart, clearEnd)
    reverse.fill(-1, clearStart, clearEnd)
  }
}

/**
 * Direct UTF-16 code-unit Myers diff for ASCII/BMP strings without splitting
 * into character arrays. Caller guarantees every code unit is a complete token.
 */
export function myersDiffCodeUnits(
  oldStr: string,
  newStr: string,
  options?: MyersDiffOptions,
  preStrippedPrefix: number = 0,
  preStrippedSuffix: number = 0
): DiffResult {
  const oldLen = oldStr.length
  const newLen = newStr.length
  const oldMidEnd = oldLen - preStrippedSuffix
  const newMidEnd = newLen - preStrippedSuffix
  const oldMidLen = oldMidEnd - preStrippedPrefix
  const newMidLen = newMidEnd - preStrippedPrefix

  // Fast exit for identical, pure-insert, or pure-delete when timeout is unset
  // (small/O(n) operations cannot exceed the default 5,000 ms limit).
  if (options?.timeout === undefined && (oldMidLen === 0 || newMidLen === 0)) {
    const changes: DiffChange[] = []
    if (preStrippedPrefix > 0) {
      changes.push({ value: oldStr.slice(0, preStrippedPrefix), count: preStrippedPrefix })
    }
    if (oldMidLen > 0) {
      changes.push({
        value: oldStr.slice(preStrippedPrefix, oldMidEnd),
        count: oldMidLen,
        removed: true,
      })
    } else if (newMidLen > 0) {
      changes.push({
        value: newStr.slice(preStrippedPrefix, newMidEnd),
        count: newMidLen,
        added: true,
      })
    }
    if (preStrippedSuffix > 0) {
      appendStringChange(changes, 'keep', oldStr, oldMidEnd, oldLen)
    }
    return changes
  }

  const changes: DiffChange[] = []
  const execution = createMyersExecution(options?.timeout, true)
  try {
    if (execution.strictDeadline) checkMyersDeadline(execution, true)
    if (preStrippedPrefix > 0) {
      changes.push({ value: oldStr.slice(0, preStrippedPrefix), count: preStrippedPrefix })
    }
    diffRangeCodeUnits(
      oldStr,
      preStrippedPrefix,
      oldMidEnd,
      newStr,
      preStrippedPrefix,
      newMidEnd,
      execution,
      changes
    )
    if (preStrippedSuffix > 0) {
      appendStringChange(changes, 'keep', oldStr, oldMidEnd, oldLen)
    }
    return changes
  } finally {
    releaseMyersExecution(execution)
  }
}

function diffRangeCodeUnits(
  oldStr: string,
  oldStart: number,
  oldEnd: number,
  newStr: string,
  newStart: number,
  newEnd: number,
  execution: DiffExecution,
  changes: DiffChange[]
): void {
  if (execution.strictDeadline) {
    checkMyersDeadline(execution, true)
  } else if (
    execution.deadline !== Infinity &&
    (++execution.checks & 63) === 0 &&
    Date.now() >= execution.deadline
  ) {
    throw new DiffTimeoutError(execution.timeout)
  }

  let prefixLength = 0
  const maxPrefix = Math.min(oldEnd - oldStart, newEnd - newStart)
  while (
    prefixLength < maxPrefix &&
    oldStr.charCodeAt(oldStart + prefixLength) ===
      newStr.charCodeAt(newStart + prefixLength)
  ) {
    prefixLength++
    if ((prefixLength & 1023) === 0) checkMyersDeadline(execution, true)
  }

  if (prefixLength > 0) {
    appendStringChange(changes, 'keep', oldStr, oldStart, oldStart + prefixLength)
    oldStart += prefixLength
    newStart += prefixLength
  }

  let suffixLength = 0
  const maxSuffix = Math.min(oldEnd - oldStart, newEnd - newStart)
  while (
    suffixLength < maxSuffix &&
    oldStr.charCodeAt(oldEnd - suffixLength - 1) ===
      newStr.charCodeAt(newEnd - suffixLength - 1)
  ) {
    suffixLength++
    if ((suffixLength & 1023) === 0) checkMyersDeadline(execution, true)
  }

  const oldMiddleEnd = oldEnd - suffixLength
  const newMiddleEnd = newEnd - suffixLength

  if (oldStart === oldMiddleEnd) {
    appendStringChange(changes, 'insert', newStr, newStart, newMiddleEnd)
  } else if (newStart === newMiddleEnd) {
    appendStringChange(changes, 'delete', oldStr, oldStart, oldMiddleEnd)
  } else {
    const found = findBisectSplitCodeUnits(
      oldStr,
      oldStart,
      oldMiddleEnd,
      newStr,
      newStart,
      newMiddleEnd,
      execution
    )

    if (
      !found ||
      (execution.splitOld === oldStart && execution.splitNew === newStart) ||
      (execution.splitOld === oldMiddleEnd && execution.splitNew === newMiddleEnd)
    ) {
      appendStringChange(changes, 'delete', oldStr, oldStart, oldMiddleEnd)
      appendStringChange(changes, 'insert', newStr, newStart, newMiddleEnd)
    } else {
      const midOld = execution.splitOld
      const midNew = execution.splitNew
      diffRangeCodeUnits(
        oldStr,
        oldStart,
        midOld,
        newStr,
        newStart,
        midNew,
        execution,
        changes
      )
      diffRangeCodeUnits(
        oldStr,
        midOld,
        oldMiddleEnd,
        newStr,
        midNew,
        newMiddleEnd,
        execution,
        changes
      )
    }
  }

  if (suffixLength > 0) {
    appendStringChange(changes, 'keep', oldStr, oldMiddleEnd, oldEnd)
  }
}

function findBisectSplitCodeUnits(
  oldStr: string,
  oldStart: number,
  oldEnd: number,
  newStr: string,
  newStart: number,
  newEnd: number,
  execution: DiffExecution
): boolean {
  const oldLength = oldEnd - oldStart
  const newLength = newEnd - newStart
  const maxDistance = Math.ceil((oldLength + newLength) / 2)
  const offset = maxDistance + 1
  const vectorLength = 2 * maxDistance + 3
  ensureVectors(execution, vectorLength)
  const forward = execution.forward
  const reverse = execution.reverse
  forward[offset + 1] = 0
  reverse[offset + 1] = 0

  const delta = oldLength - newLength
  const checkForwardOverlap = (delta & 1) !== 0
  const hasDeadline = execution.deadline !== Infinity
  const strictDeadline = execution.strictDeadline
  let forwardStart = 0
  let forwardEnd = 0
  let reverseStart = 0
  let reverseEnd = 0
  let maxD = 0

  try {
    for (let distance = 0; distance <= maxDistance; distance++) {
      maxD = distance
      if (
        hasDeadline &&
        (strictDeadline || (++execution.checks & 63) === 0) &&
        Date.now() >= execution.deadline
      ) {
        throw new DiffTimeoutError(execution.timeout)
      }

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
          oldStr.charCodeAt(oldStart + x) === newStr.charCodeAt(newStart + y)
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 1023) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + x
              execution.splitNew = newStart + y
              return true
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
          oldStr.charCodeAt(oldEnd - x - 1) === newStr.charCodeAt(newEnd - y - 1)
        ) {
          x++
          y++
          if (hasDeadline && (++execution.checks & 1023) === 0 && Date.now() >= execution.deadline) {
            throw new DiffTimeoutError(execution.timeout)
          }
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
              execution.splitOld = oldStart + forwardX
              execution.splitNew = newStart + forwardY
              return true
            }
          }
        }
      }
    }

    return false
  } finally {
    const clearStart = Math.max(0, offset - maxD - 1)
    const clearEnd = Math.min(vectorLength, offset + maxD + 2)
    forward.fill(-1, clearStart, clearEnd)
    reverse.fill(-1, clearStart, clearEnd)
  }
}

export function hasSurrogate(str: string): boolean {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code >= 0xd800 && code <= 0xdfff) return true
  }
  return false
}
