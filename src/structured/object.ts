/**
 * Object diff implementation (microdiff-style)
 *
 * Returns CREATE/REMOVE/CHANGE operations for object differences
 */

import { myersDiffEdits } from '../core/myers.js'
import type { DiffResult, StructuredDiffChange } from '../types.js'

const MAX_STRUCTURED_DEPTH = 512

/**
 * Diff two objects and return structured changes
 *
 * Returns an array of changes with operations:
 * - CREATE: Property was added
 * - REMOVE: Property was removed
 * - CHANGE: Property value changed
 *
 * This is similar to the microdiff package but with deep comparison support.
 *
 * @param oldObj - Original object
 * @param newObj - New object
 * @param path - Current path (for recursion)
 * @returns Array of structured changes
 *
 * @example
 * ```typescript
 * const changes = diffObjects(
 *   { name: 'John', age: 30 },
 *   { name: 'John', age: 31, city: 'NYC' }
 * )
 * // => [
 * //   { type: 'CHANGE', path: ['age'], oldValue: 30, value: 31 },
 * //   { type: 'CREATE', path: ['city'], value: 'NYC' }
 * // ]
 * ```
 */
export function diffObjects(
  oldObj: Record<string, unknown>,
  newObj: Record<string, unknown>,
  path: (string | number)[] = []
): StructuredDiffChange[] {
  const changes: StructuredDiffChange[] = []
  diffObjectsInternal(oldObj, newObj, path, createDiffContext(), changes)
  return changes
}

interface DiffContext {
  oldStack: object[]
  newStack: object[]
  equalPairs: WeakMap<object, object | WeakSet<object>>
}

function createDiffContext(): DiffContext {
  return { oldStack: [], newStack: [], equalPairs: new WeakMap() }
}

function diffObjectsInternal(
  oldObj: Record<string, unknown>,
  newObj: Record<string, unknown>,
  path: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  if (
    oldObj === newObj ||
    isKnownEqualPair(context, oldObj, newObj) ||
    isActivePair(context, oldObj, newObj)
  ) {
    return
  }
  assertStructuredDepth(context.oldStack.length)

  const initialChangeCount = changes.length
  enterPair(context, oldObj, newObj)

  try {
    const oldKeys = Object.keys(oldObj)

    // Existing and removed keys retain old-object enumeration order.
    for (const key of oldKeys) {
      const oldValue = oldObj[key]
      if (!Object.hasOwn(newObj, key)) {
        changes.push({
          type: 'REMOVE',
          path: [...path, key],
          oldValue,
        })
        continue
      }

      const newValue = newObj[key]
      if (Object.is(oldValue, newValue)) continue
      const currentPath = [...path, key]

      if (Array.isArray(oldValue) && Array.isArray(newValue)) {
        changes.push(...diffArray(oldValue, newValue, currentPath, context))
      } else if (oldValue instanceof Map && newValue instanceof Map) {
        changes.push(...diffMap(oldValue, newValue, currentPath, context))
      } else if (isObject(oldValue) && isObject(newValue)) {
        diffObjectsInternal(
          oldValue as Record<string, unknown>,
          newValue as Record<string, unknown>,
          currentPath,
          context,
          changes
        )
      } else if (!isEqual(oldValue, newValue, context)) {
        changes.push({
          type: 'CHANGE',
          path: currentPath,
          oldValue,
          value: newValue,
        })
      }
    }

    // Newly created keys follow new-object enumeration order.
    for (const key of Object.keys(newObj)) {
      if (!Object.hasOwn(oldObj, key)) {
        changes.push({
          type: 'CREATE',
          path: [...path, key],
          value: newObj[key],
        })
      }
    }
  } finally {
    if (changes.length === initialChangeCount) {
      rememberEqualPair(context, oldObj, newObj)
    }
    leavePair(context, oldObj, newObj)
  }
}
/**
 * Diff two arrays for object diffing
 *
 * @param oldArray - Original array
 * @param newArray - New array
 * @param path - Current path
 * @returns Array of structured changes
 */
function diffArray(
  oldArray: unknown[],
  newArray: unknown[],
  path: (string | number)[],
  context: DiffContext
): StructuredDiffChange[] {
  if (
    oldArray === newArray ||
    isKnownEqualPair(context, oldArray, newArray) ||
    isActivePair(context, oldArray, newArray)
  ) {
    return []
  }
  assertStructuredDepth(context.oldStack.length)

  const dense = isDenseArray(oldArray) && isDenseArray(newArray)
  if (!dense) return diffSparseArray(oldArray, newArray, path, context)

  // Check if all elements are primitives — if so, use Myers for optimal edit script
  const allPrimitive =
    oldArray.every(isPrimitive) && newArray.every(isPrimitive)

  if (allPrimitive) {
    const changes = diffDensePrimitiveArray(oldArray, newArray, path)
    if (changes.length === 0) rememberEqualPair(context, oldArray, newArray)
    return changes
  }

  enterPair(context, oldArray, newArray)

  // For arrays with objects/nested structures, compare index-by-index with recursive diffing
  const changes: StructuredDiffChange[] = []
  const commonLength = Math.min(oldArray.length, newArray.length)

  try {
    for (let i = 0; i < commonLength; i++) {
      const currentPath = [...path, i]
      const oldExists = Object.hasOwn(oldArray, i)
      const newExists = Object.hasOwn(newArray, i)
      const oldValue = oldArray[i]
      const newValue = newArray[i]

      if (!oldExists && !newExists) {
        continue
      } else if (oldExists !== newExists) {
        changes.push({
          type: 'CHANGE',
          path: currentPath,
          oldValue,
          value: newValue,
          oldHole: oldExists ? undefined : true,
          hole: newExists ? undefined : true,
        })
      } else if (isObject(oldValue) && isObject(newValue)) {
        diffObjectsInternal(
          oldValue as Record<string, unknown>,
          newValue as Record<string, unknown>,
          currentPath,
          context,
          changes
        )
      } else if (Array.isArray(oldValue) && Array.isArray(newValue)) {
        changes.push(...diffArray(oldValue, newValue, currentPath, context))
      } else if (!isEqual(oldValue, newValue, context)) {
        changes.push({
          type: 'CHANGE',
          path: currentPath,
          oldValue: oldValue,
          value: newValue,
        })
      }
    }

    for (let i = commonLength; i < newArray.length; i++) {
      changes.push({
        type: 'CREATE',
        path: [...path, i],
        value: newArray[i],
        hole: Object.hasOwn(newArray, i) ? undefined : true,
      })
    }

    // Remove from the end so array indices remain valid while changes are applied.
    for (let i = oldArray.length - 1; i >= newArray.length; i--) {
      changes.push({
        type: 'REMOVE',
        path: [...path, i],
        oldValue: oldArray[i],
        oldHole: Object.hasOwn(oldArray, i) ? undefined : true,
      })
    }

    return changes
  } finally {
    if (changes.length === 0) rememberEqualPair(context, oldArray, newArray)
    leavePair(context, oldArray, newArray)
  }
}

function diffSparseArray(
  oldArray: unknown[],
  newArray: unknown[],
  path: (string | number)[],
  context: DiffContext
): StructuredDiffChange[] {
  const changes: StructuredDiffChange[] = []
  const oldIndices = getArrayIndices(oldArray)
  const newIndices = getArrayIndices(newArray)
  let oldPosition = 0
  let newPosition = 0
  enterPair(context, oldArray, newArray)

  try {
    while (oldPosition < oldIndices.length || newPosition < newIndices.length) {
      const oldIndex = oldIndices[oldPosition] ?? Infinity
      const newIndex = newIndices[newPosition] ?? Infinity
      const index = Math.min(oldIndex, newIndex)
      const oldExists = oldIndex === index
      const newExists = newIndex === index && index < newArray.length

      if (index < newArray.length) {
        const currentPath = [...path, index]
        const oldValue = oldArray[index]
        const newValue = newArray[index]

        if (!oldExists || !newExists) {
          changes.push({
            type: 'CHANGE',
            path: currentPath,
            oldValue,
            value: newValue,
            oldHole: oldExists ? undefined : true,
            hole: newExists ? undefined : true,
          })
        } else if (Array.isArray(oldValue) && Array.isArray(newValue)) {
          changes.push(...diffArray(oldValue, newValue, currentPath, context))
        } else if (isObject(oldValue) && isObject(newValue)) {
          diffObjectsInternal(
            oldValue as Record<string, unknown>,
            newValue as Record<string, unknown>,
            currentPath,
            context,
            changes
          )
        } else if (!isEqual(oldValue, newValue, context)) {
          changes.push({
            type: 'CHANGE',
            path: currentPath,
            oldValue,
            value: newValue,
          })
        }
      }

      if (oldExists) oldPosition++
      if (newIndex === index) newPosition++
    }

    if (oldArray.length !== newArray.length) {
      changes.push({
        type: 'CHANGE',
        path: [...path, 'length'],
        oldValue: oldArray.length,
        value: newArray.length,
      })
    }

    return changes
  } finally {
    if (changes.length === 0) rememberEqualPair(context, oldArray, newArray)
    leavePair(context, oldArray, newArray)
  }
}

/**
 * Check if a value is a primitive (not object/array)
 */
function isPrimitive(value: unknown): boolean {
  return value === null || typeof value !== 'object'
}

/**
 * Diff two primitive arrays using Myers algorithm for optimal edits
 *
 * Instead of index-by-index comparison, uses Myers to find the minimal
 * set of CREATE/REMOVE operations that transform oldArray → newArray.
 */
function convertPrimitiveEdits(
  edits: DiffResult,
  oldArray: unknown[],
  newArray: unknown[],
  path: (string | number)[]
): StructuredDiffChange[] {
  const result: StructuredDiffChange[] = []
  let oi = 0
  let ni = 0
  let cursor = 0

  for (const edit of edits) {
    const count = edit.count ?? 1
    if (edit.removed) {
      for (let i = 0; i < count; i++) {
        result.push({
          type: 'REMOVE',
          path: [...path, cursor],
          oldValue: oldArray[oi + i],
        })
      }
      oi += count
    } else if (edit.added) {
      for (let i = 0; i < count; i++) {
        result.push({
          type: 'CREATE',
          path: [...path, cursor + i],
          value: newArray[ni + i],
        })
      }
      ni += count
      cursor += count
    } else {
      oi += count
      ni += count
      cursor += count
    }
  }

  return result
}

function diffDensePrimitiveArray(
  oldArray: unknown[],
  newArray: unknown[],
  path: (string | number)[]
): StructuredDiffChange[] {
  return convertPrimitiveEdits(
    myersDiffEdits(oldArray, newArray, Object.is),
    oldArray,
    newArray,
    path
  )
}

function isDenseArray(array: unknown[]): boolean {
  if (isLikelySparseArray(array)) return false
  for (let index = 0; index < array.length; index++) {
    if (!Object.hasOwn(array, index)) return false
  }
  return true
}

function getArrayIndices(array: unknown[]): number[] {
  const indices: number[] = []
  for (const key of Object.keys(array)) {
    const index = Number(key)
    if (
      Number.isSafeInteger(index) &&
      index >= 0 &&
      index < array.length &&
      String(index) === key
    ) {
      indices.push(index)
    }
  }
  return indices
}

/**
 * Diff two Maps by treating string keys like object properties
 */
function diffMap(
  oldMap: Map<unknown, unknown>,
  newMap: Map<unknown, unknown>,
  path: (string | number)[],
  context: DiffContext
): StructuredDiffChange[] {
  if (
    oldMap === newMap ||
    isKnownEqualPair(context, oldMap, newMap) ||
    isActivePair(context, oldMap, newMap)
  ) {
    return []
  }
  assertStructuredDepth(context.oldStack.length)

  const changes: StructuredDiffChange[] = []

  let unsupportedKey = false
  enterPair(context, oldMap, newMap)

  try {
    for (const [key, oldVal] of oldMap) {
      if (typeof key !== 'string' && typeof key !== 'number') {
        unsupportedKey = true
        break
      }
      const pathKey = key as string | number
      const currentPath = [...path, pathKey]
      if (!newMap.has(key)) {
        changes.push({ type: 'REMOVE', path: currentPath, oldValue: oldVal })
      } else {
        const newVal = newMap.get(key)
        if (isObject(oldVal) && isObject(newVal)) {
          diffObjectsInternal(
            oldVal as Record<string, unknown>,
            newVal as Record<string, unknown>,
            currentPath,
            context,
            changes
          )
        } else if (!isEqual(oldVal, newVal, context)) {
          changes.push({ type: 'CHANGE', path: currentPath, oldValue: oldVal, value: newVal })
        }
      }
    }

    if (!unsupportedKey) for (const [key, newVal] of newMap) {
      if (typeof key !== 'string' && typeof key !== 'number') {
        unsupportedKey = true
        break
      } else if (!oldMap.has(key)) {
        changes.push({
          type: 'CREATE',
          path: [...path, key as string | number],
          value: newVal,
        })
      }
    }

  } finally {
    leavePair(context, oldMap, newMap)
  }

  // The public path type cannot preserve other Map key types, so replace the
  // Map atomically when either input contains one.
  if (unsupportedKey) {
    return isEqual(oldMap, newMap, context)
      ? []
      : [{ type: 'CHANGE', path, oldValue: oldMap, value: newMap }]
  }

  if (changes.length === 0) rememberEqualPair(context, oldMap, newMap)
  return changes
}

/**
 * Check if value is a plain object
 *
 * @param value - Value to check
 * @returns true if value is a plain object
 */
function isObject(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  return (
    prototype === Object.prototype ||
    prototype === null ||
    Object.prototype.toString.call(value) === '[object Object]'
  )
}

/**
 * Deep equality check
 *
 * @param a - First value
 * @param b - Second value
 * @returns true if values are deeply equal
 */
function isEqual(
  a: unknown,
  b: unknown,
  context: DiffContext = createDiffContext()
): boolean {
  // Same reference or primitive equality
  if (Object.is(a, b)) return true

  // Different types
  if (typeof a !== typeof b) return false

  // Null check
  if (a === null || b === null) return false

  // Date comparison
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime()
  }

  // RegExp comparison
  if (a instanceof RegExp && b instanceof RegExp) {
    return a.toString() === b.toString()
  }

  if (typeof a !== 'object' || typeof b !== 'object') return false
  if (isKnownEqualPair(context, a, b)) return true
  if (isActivePair(context, a, b)) return true
  assertStructuredDepth(context.oldStack.length)

  enterPair(context, a, b)

  try {
    // Map comparison
    if (a instanceof Map && b instanceof Map) {
      if (a.size !== b.size) return false
      for (const [key, val] of a) {
        if (!b.has(key) || !isEqual(val, b.get(key), context)) return false
      }
      rememberEqualPair(context, a, b)
      return true
    }

    // Set comparison
    if (a instanceof Set && b instanceof Set) {
      if (a.size !== b.size) return false
      for (const val of a) {
        if (!b.has(val)) return false
      }
      rememberEqualPair(context, a, b)
      return true
    }

    // Array comparison
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false
      for (let index = 0; index < a.length; index++) {
        if (Object.hasOwn(a, index) !== Object.hasOwn(b, index)) return false
        if (!isEqual(a[index], b[index], context)) return false
      }
      rememberEqualPair(context, a, b)
      return true
    }

    // Object comparison
    if (isObject(a) && isObject(b)) {
      const aObj = a as Record<string, unknown>
      const bObj = b as Record<string, unknown>
      const aKeys = Object.keys(aObj)
      const bKeys = Object.keys(bObj)

      if (aKeys.length !== bKeys.length) return false

      for (const key of aKeys) {
        if (!Object.hasOwn(bObj, key) || !isEqual(aObj[key], bObj[key], context)) {
          return false
        }
      }
      rememberEqualPair(context, a, b)
      return true
    }

    return false
  } finally {
    leavePair(context, a, b)
  }
}

function isKnownEqualPair(context: DiffContext, a: object, b: object): boolean {
  const values = context.equalPairs.get(a)
  return values === b || (values instanceof WeakSet && values.has(b))
}

function rememberEqualPair(context: DiffContext, a: object, b: object): void {
  const values = context.equalPairs.get(a)
  if (values === undefined) {
    context.equalPairs.set(a, b)
  } else if (values instanceof WeakSet) {
    values.add(b)
  } else if (values !== b) {
    context.equalPairs.set(a, new WeakSet([values, b]))
  }
}

function isActivePair(context: DiffContext, a: object, b: object): boolean {
  for (let index = context.oldStack.length - 1; index >= 0; index--) {
    if (context.oldStack[index] === a && context.newStack[index] === b) {
      return true
    }
  }
  return false
}

function enterPair(context: DiffContext, a: object, b: object): void {
  context.oldStack.push(a)
  context.newStack.push(b)
}

function leavePair(context: DiffContext, a: object, b: object): void {
  const last = context.oldStack.length - 1
  if (context.oldStack[last] === a && context.newStack[last] === b) {
    context.oldStack.pop()
    context.newStack.pop()
    return
  }

  // Defensive fallback for a future non-LIFO traversal.
  for (let index = last; index >= 0; index--) {
    if (context.oldStack[index] === a && context.newStack[index] === b) {
      context.oldStack.splice(index, 1)
      context.newStack.splice(index, 1)
      return
    }
  }
}

/**
 * Apply structured changes to an object
 *
 * Takes an array of changes and applies them to create a new object.
 *
 * @param obj - Original object
 * @param changes - Array of changes to apply
 * @returns New object with changes applied
 *
 * @example
 * ```typescript
 * const changes = [
 *   { type: 'CHANGE', path: ['age'], value: 31 },
 *   { type: 'CREATE', path: ['city'], value: 'NYC' }
 * ]
 * const result = applyChanges({ name: 'John', age: 30 }, changes)
 * // => { name: 'John', age: 31, city: 'NYC' }
 * ```
 */
export function applyChanges(
  obj: Record<string, unknown>,
  changes: StructuredDiffChange[]
): Record<string, unknown> {
  // Clone the source graph while keeping function-valued properties usable.
  // Existing aliases are detached lazily along changed paths below.
  const clonedSource = cloneChangeGraph(obj)
  const result = clonedSource.value as Record<string, unknown>
  const detachedPaths: DetachedPath | undefined = clonedSource.hasAliases
    ? { children: new Map() }
    : undefined

  for (let changeIndex = 0; changeIndex < changes.length; changeIndex++) {
    const change = changes[changeIndex]!
    const { type, path } = change

    if (path.length === 0) continue

    // Navigate to parent
    let current: unknown = result
    let detachedPath = detachedPaths
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i]!
      assertChangeContainer(current, path.slice(0, i))
      let childPath = detachedPath?.children.get(key)
      if (detachedPath !== undefined && childPath === undefined) {
        childPath = { children: new Map() }
        detachedPath.children.set(key, childPath)
      }

      if (!hasOwnChangeValue(current, key)) {
        // Create intermediate objects/arrays as needed
        defineOwnChangeValue(
          current,
          key,
          typeof path[i + 1] === 'number' ? [] : {}
        )
        if (childPath) childPath.detached = true
      } else if (childPath && !childPath.detached) {
        defineOwnChangeValue(
          current,
          key,
          cloneChangeContainer(
            getChangeValue(current, key),
            path.slice(0, i + 1)
          )
        )
        childPath.detached = true
      }
      current = getChangeValue(current, key)
      detachedPath = childPath
    }

    const lastKey = path[path.length - 1]!
    assertChangeContainer(current, path.slice(0, -1))

    if (type === 'CREATE' || type === 'CHANGE') {
      if (Array.isArray(current) && lastKey === 'length') {
        const length = change.value
        if (
          !Number.isSafeInteger(length) ||
          (length as number) < 0 ||
          (length as number) > 0xffff_ffff
        ) {
          throw new RangeError(`Invalid array length: "${String(length)}"`)
        }
        current.length = length as number
      } else if (Array.isArray(current) && type === 'CREATE') {
        const index = assertArrayChangeIndex(current, lastKey, true)
        const batch = collectArrayCreates(changes, changeIndex, path, index)
        insertArraySlots(current, index, batch.slots)
        changeIndex += batch.consumed - 1
      } else if (Array.isArray(current) && change.hole) {
        const index = assertArrayChangeIndex(current, lastKey, false)
        Reflect.deleteProperty(current, index)
      } else {
        defineOwnChangeValue(current, lastKey, cloneChangeValue(change.value))
      }
    } else if (type === 'REMOVE') {
      if (Array.isArray(current)) {
        const index = assertArrayChangeIndex(current, lastKey, false)
        const count = countRepeatedArrayRemovals(
          changes,
          changeIndex,
          path,
          index
        )
        if (index + count > current.length) {
          throw new RangeError(`Invalid array removal count at index: "${index}"`)
        }
        current.splice(index, count)
        changeIndex += count - 1
      } else if (current instanceof Map) {
        current.delete(lastKey)
      } else {
        Reflect.deleteProperty(current, lastKey)
      }
    }
  }

  return result
}

interface DetachedPath {
  children: Map<string | number, DetachedPath>
  detached?: boolean
}

function assertChangeContainer(
  value: unknown,
  path: (string | number)[]
): asserts value is object {
  if (typeof value !== 'object' || value === null) {
    const location = path.length > 0 ? path.join('.') : '<root>'
    throw new TypeError(`Cannot apply change through non-object path: ${location}`)
  }
}

function defineOwnChangeValue(
  target: object,
  key: string | number,
  value: unknown
): void {
  if (target instanceof Map) {
    target.set(key, value)
    return
  }

  const defined = Reflect.defineProperty(target, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  })

  if (!defined) {
    throw new TypeError(`Cannot define change path segment: "${String(key)}"`)
  }
}

function hasOwnChangeValue(target: object, key: string | number): boolean {
  return target instanceof Map ? target.has(key) : Object.hasOwn(target, key)
}

function getChangeValue(target: object, key: string | number): unknown {
  return target instanceof Map ? target.get(key) : Reflect.get(target, key)
}

function cloneChangeContainer(
  value: unknown,
  path: (string | number)[]
): object {
  assertChangeContainer(value, path)

  let clone: object
  let copiedEnumerableProperties = false
  if (Array.isArray(value)) {
    clone = value.slice()
    copiedEnumerableProperties = true
  } else if (value instanceof Map) {
    clone = new Map(value)
  } else if (value instanceof Set) {
    clone = new Set(value)
  } else if (Object.prototype.toString.call(value) === '[object Object]') {
    clone = { ...(value as Record<string, unknown>) }
    Object.setPrototypeOf(clone, Object.getPrototypeOf(value))
    copiedEnumerableProperties = true
  } else {
    const builtInClone = cloneBuiltIn(value)
    if (builtInClone === null) {
      throw new TypeError(
        `Cannot safely clone change path container: ${path.join('.')}`
      )
    }
    clone = builtInClone
  }

  if (!copiedEnumerableProperties) {
    for (const key of Object.keys(value)) {
      defineOwnChangeValue(
        clone,
        key,
        (value as Record<string, unknown>)[key]
      )
    }
  }
  return clone
}

function assertArrayChangeIndex(
  array: unknown[],
  key: string | number,
  allowEnd: boolean
): number {
  const index = typeof key === 'number' ? key : Number(key)
  const maximum = allowEnd ? array.length : array.length - 1

  if (!Number.isSafeInteger(index) || index < 0 || index > maximum) {
    throw new RangeError(`Invalid array change index: "${String(key)}"`)
  }

  return index
}

interface ArrayInsertionSlot {
  value: unknown
  hole: boolean
}

function collectArrayCreates(
  changes: StructuredDiffChange[],
  start: number,
  path: (string | number)[],
  arrayIndex: number
): { slots: ArrayInsertionSlot[]; consumed: number } {
  const parentPath = path.slice(0, -1)
  const slots: ArrayInsertionSlot[] = []

  for (let index = start; index < changes.length; index++) {
    const candidate = changes[index]!
    if (
      candidate.type !== 'CREATE' ||
      !hasSamePath(candidate.path.slice(0, -1), parentPath) ||
      Number(candidate.path[candidate.path.length - 1]) !==
        arrayIndex + slots.length
    ) {
      break
    }
    slots.push({
      value: candidate.hole ? undefined : cloneChangeValue(candidate.value),
      hole: candidate.hole === true,
    })
  }

  return { slots, consumed: slots.length }
}

function countRepeatedArrayRemovals(
  changes: StructuredDiffChange[],
  start: number,
  path: (string | number)[],
  arrayIndex: number
): number {
  const parentPath = path.slice(0, -1)
  let count = 0

  for (let index = start; index < changes.length; index++) {
    const candidate = changes[index]!
    if (
      candidate.type !== 'REMOVE' ||
      !hasSamePath(candidate.path.slice(0, -1), parentPath) ||
      Number(candidate.path[candidate.path.length - 1]) !== arrayIndex
    ) {
      break
    }
    count++
  }
  return count
}

function hasSamePath(
  left: (string | number)[],
  right: (string | number)[]
): boolean {
  return (
    left.length === right.length &&
    left.every((segment, index) => segment === right[index])
  )
}

function insertArraySlots(
  array: unknown[],
  index: number,
  slots: ArrayInsertionSlot[]
): void {
  if (slots.length === 0) return
  const previousLength = array.length
  array.length = previousLength + slots.length

  for (let source = previousLength - 1; source >= index; source--) {
    const target = source + slots.length
    if (Object.hasOwn(array, source)) array[target] = array[source]
    else Reflect.deleteProperty(array, target)
  }

  for (let offset = 0; offset < slots.length; offset++) {
    const slot = slots[offset]!
    if (slot.hole) Reflect.deleteProperty(array, index + offset)
    else array[index + offset] = slot.value
  }
}

function cloneChangeValue(value: unknown): unknown {
  return cloneChangeGraph(value).value
}

interface CloneGraphResult {
  value: unknown
  hasAliases: boolean
}

function cloneChangeGraph(value: unknown): CloneGraphResult {
  if (typeof value === 'function') return { value, hasAliases: false }
  if (typeof value !== 'object' || value === null) {
    return { value, hasAliases: false }
  }

  const inspection = inspectCloneGraph(value)
  if (inspection.nativeSupported) {
    try {
      return {
        value: structuredClone(value),
        hasAliases: inspection.hasAliases,
      }
    } catch {
      // Some runtimes impose a lower native nesting limit. The fallback gives
      // callers the package's explicit, stable depth error instead.
    }
  }

  return {
    value: cloneChangeValueFallback(value),
    hasAliases: inspection.hasAliases,
  }
}

function cloneChangeValueFallback(
  value: unknown,
  seen: Map<object, unknown> = new Map(),
  depth: number = 0
): unknown {
  if ((typeof value !== 'object' || value === null) && typeof value !== 'function') {
    return value
  }
  if (typeof value === 'function') return value

  const existing = seen.get(value)
  if (existing !== undefined) return existing
  assertStructuredDepth(depth)

  if (value instanceof Date) {
    return finishClone(value, new Date(value.getTime()), seen, depth)
  }
  if (value instanceof RegExp) {
    const clone = new RegExp(value.source, value.flags)
    clone.lastIndex = value.lastIndex
    return finishClone(value, clone, seen, depth)
  }
  if (value instanceof Map) {
    const clone = new Map<unknown, unknown>()
    seen.set(value, clone)
    for (const [key, entry] of value) {
      clone.set(
        cloneChangeValueFallback(key, seen, depth + 1),
        cloneChangeValueFallback(entry, seen, depth + 1)
      )
    }
    copyEnumerableProperties(value, clone, seen, depth)
    return clone
  }
  if (value instanceof Set) {
    const clone = new Set<unknown>()
    seen.set(value, clone)
    for (const entry of value) {
      clone.add(cloneChangeValueFallback(entry, seen, depth + 1))
    }
    copyEnumerableProperties(value, clone, seen, depth)
    return clone
  }

  const tag = Object.prototype.toString.call(value)
  if (tag !== '[object Object]' && tag !== '[object Array]') {
    const builtInClone = cloneBuiltIn(value)
    if (builtInClone !== null) {
      return finishClone(value, builtInClone, seen, depth)
    }

    // Opaque built-ins such as Promise, WeakMap, and WeakSet cannot be cloned
    // without losing their internal slots. Keep those values usable by
    // reference; diffObjects treats them as atomic values.
    return value
  }

  const clone: Record<string, unknown> | unknown[] = Array.isArray(value)
    ? new Array(value.length)
    : Object.create(Object.getPrototypeOf(value)) as Record<string, unknown>
  seen.set(value, clone)
  copyEnumerableProperties(value, clone, seen, depth)
  return clone
}

function finishClone<T extends object>(
  source: object,
  clone: T,
  seen: Map<object, unknown>,
  depth: number
): T {
  seen.set(source, clone)
  copyEnumerableProperties(source, clone, seen, depth)
  return clone
}

function copyEnumerableProperties(
  source: object,
  target: object,
  seen: Map<object, unknown>,
  depth: number
): void {
  for (const key of Object.keys(source)) {
    defineOwnChangeValue(
      target,
      key,
      cloneChangeValueFallback(
        (source as Record<string, unknown>)[key],
        seen,
        depth + 1
      )
    )
  }
}

interface CloneGraphInspection {
  nativeSupported: boolean
  hasAliases: boolean
}

function inspectCloneGraph(root: object): CloneGraphInspection {
  const pending: object[] = [root]
  const depths: number[] = [0]
  const seen = new WeakSet<object>()
  let nativeSupported = true
  let hasAliases = false

  const enqueue = (entry: unknown, depth: number): void => {
    if (typeof entry === 'function') {
      nativeSupported = false
    } else if (typeof entry === 'object' && entry !== null) {
      pending.push(entry)
      depths.push(depth)
    }
  }

  while (pending.length > 0) {
    const value = pending.pop()!
    const depth = depths.pop()!
    assertStructuredDepth(depth)
    if (seen.has(value)) {
      hasAliases = true
      continue
    }
    seen.add(value)

    if (Array.isArray(value)) {
      if (isLikelySparseArray(value)) {
        for (const key of Object.keys(value)) {
          enqueue(Reflect.get(value, key), depth + 1)
        }
      } else {
        for (let index = 0; index < value.length; index++) {
          enqueue(value[index], depth + 1)
        }
      }
      continue
    }

    if (ArrayBuffer.isView(value) || value instanceof ArrayBuffer) {
      continue
    }

    if (value instanceof Map) {
      const ownKeys = Object.keys(value)
      if (ownKeys.length > 0) nativeSupported = false
      for (const [key, entry] of value) {
        enqueue(key, depth + 1)
        enqueue(entry, depth + 1)
      }
      for (const key of ownKeys) enqueue(Reflect.get(value, key), depth + 1)
      continue
    }

    if (value instanceof Set) {
      const ownKeys = Object.keys(value)
      if (ownKeys.length > 0) nativeSupported = false
      for (const entry of value) {
        enqueue(entry, depth + 1)
      }
      for (const key of ownKeys) enqueue(Reflect.get(value, key), depth + 1)
      continue
    }

    if (value instanceof Date || value instanceof RegExp) {
      const ownKeys = Object.keys(value)
      if (ownKeys.length > 0) nativeSupported = false
      for (const key of ownKeys) enqueue(Reflect.get(value, key), depth + 1)
      continue
    }

    const prototype = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) {
      nativeSupported = false
    }
    for (const key of Object.keys(value)) {
      enqueue((value as Record<string, unknown>)[key], depth + 1)
    }
  }

  return { nativeSupported, hasAliases }
}

function isLikelySparseArray(array: unknown[]): boolean {
  if (array.length === 0) return false
  const sampleCount = Math.min(array.length, 64)
  for (let sample = 0; sample < sampleCount; sample++) {
    if (!Object.hasOwn(array, sample)) return true
    const distributedIndex = Math.floor((sample * array.length) / sampleCount)
    if (!Object.hasOwn(array, distributedIndex)) return true
  }
  return false
}

function cloneBuiltIn(value: object): object | null {
  if (value instanceof URL) return new URL(value.href)
  if (value instanceof URLSearchParams) {
    return new URLSearchParams(value.toString())
  }

  try {
    const clone = structuredClone(value) as object
    return Object.prototype.toString.call(clone) ===
      Object.prototype.toString.call(value)
      ? clone
      : null
  } catch {
    return null
  }
}

function assertStructuredDepth(depth: number): void {
  if (depth >= MAX_STRUCTURED_DEPTH) {
    throw new RangeError(
      `Structured value exceeds maximum depth of ${MAX_STRUCTURED_DEPTH}`
    )
  }
}
