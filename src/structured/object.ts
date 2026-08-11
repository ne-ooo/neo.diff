/**
 * Object diff implementation (microdiff-style)
 *
 * Returns CREATE/REMOVE/CHANGE operations for object differences
 */

import { myersDiff } from '../core/myers.js'
import type { StructuredDiffChange } from '../types.js'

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
}

function createDiffContext(): DiffContext {
  return { oldStack: [], newStack: [] }
}

function diffObjectsInternal(
  oldObj: Record<string, unknown>,
  newObj: Record<string, unknown>,
  path: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  if (oldObj === newObj || isActivePair(context, oldObj, newObj)) {
    return
  }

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
      if (oldValue === newValue) continue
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
  if (oldArray === newArray || isActivePair(context, oldArray, newArray)) {
    return []
  }

  // Check if all elements are primitives — if so, use Myers for optimal edit script
  const allPrimitive =
    oldArray.every(isPrimitive) && newArray.every(isPrimitive)

  if (allPrimitive) {
    return diffPrimitiveArray(oldArray, newArray, path)
  }

  enterPair(context, oldArray, newArray)

  // For arrays with objects/nested structures, compare index-by-index with recursive diffing
  const changes: StructuredDiffChange[] = []
  const commonLength = Math.min(oldArray.length, newArray.length)

  try {
    for (let i = 0; i < commonLength; i++) {
      const currentPath = [...path, i]
      const oldValue = oldArray[i]
      const newValue = newArray[i]

      if (isObject(oldValue) && isObject(newValue)) {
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
      changes.push({ type: 'CREATE', path: [...path, i], value: newArray[i] })
    }

    // Remove from the end so array indices remain valid while changes are applied.
    for (let i = oldArray.length - 1; i >= newArray.length; i--) {
      changes.push({ type: 'REMOVE', path: [...path, i], oldValue: oldArray[i] })
    }

    return changes
  } finally {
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
function diffPrimitiveArray(
  oldArray: unknown[],
  newArray: unknown[],
  path: (string | number)[]
): StructuredDiffChange[] {
  const edits = myersDiff(oldArray, newArray, Object.is)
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

/**
 * Diff two Maps by treating string keys like object properties
 */
function diffMap(
  oldMap: Map<unknown, unknown>,
  newMap: Map<unknown, unknown>,
  path: (string | number)[],
  context: DiffContext
): StructuredDiffChange[] {
  if (oldMap === newMap || isActivePair(context, oldMap, newMap)) {
    return []
  }

  const changes: StructuredDiffChange[] = []
  const allKeys = new Set([...oldMap.keys(), ...newMap.keys()])

  // The public path type can preserve string and number Map keys. For other
  // key types, replace the Map atomically so key identity is not lost.
  if (
    [...allKeys].some(
      (key) =>
        (typeof key !== 'string' && typeof key !== 'number') ||
        (typeof key === 'string' && unsafeChangePathSegments.has(key))
    )
  ) {
    return isEqual(oldMap, newMap, context)
      ? []
      : [{ type: 'CHANGE', path, oldValue: oldMap, value: newMap }]
  }

  enterPair(context, oldMap, newMap)

  try {
    for (const key of allKeys) {
      const pathKey = key as string | number
      const currentPath = [...path, pathKey]
      const hasOld = oldMap.has(key)
      const hasNew = newMap.has(key)

      if (!hasOld && hasNew) {
        changes.push({ type: 'CREATE', path: currentPath, value: newMap.get(key) })
      } else if (hasOld && !hasNew) {
        changes.push({ type: 'REMOVE', path: currentPath, oldValue: oldMap.get(key) })
      } else if (hasOld && hasNew) {
        const oldVal = oldMap.get(key)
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

    return changes
  } finally {
    leavePair(context, oldMap, newMap)
  }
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
  if (a === b) return true

  // NaN === NaN
  if (Number.isNaN(a) && Number.isNaN(b)) return true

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
  if (isActivePair(context, a, b)) return true

  enterPair(context, a, b)

  try {
    // Map comparison
    if (a instanceof Map && b instanceof Map) {
      if (a.size !== b.size) return false
      for (const [key, val] of a) {
        if (!b.has(key) || !isEqual(val, b.get(key), context)) return false
      }
      return true
    }

    // Set comparison
    if (a instanceof Set && b instanceof Set) {
      if (a.size !== b.size) return false
      for (const val of a) {
        if (!b.has(val)) return false
      }
      return true
    }

    // Array comparison
    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false
      for (let index = 0; index < a.length; index++) {
        if (!isEqual(a[index], b[index], context)) return false
      }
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
      return true
    }

    return false
  } finally {
    leavePair(context, a, b)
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
  // Validate every path before applying any changes. These keys can escape the
  // cloned result through JavaScript's prototype chain and must never be
  // traversed or assigned from an external change set.
  for (const change of changes) {
    assertSafeChangePath(change.path)
  }

  // Deep clone the object (structuredClone handles Date, RegExp, Map, Set, circular refs)
  const result = structuredClone(obj)

  for (const change of changes) {
    const { type, path } = change

    if (path.length === 0) continue

    // Navigate to parent
    let current: unknown = result
    for (let i = 0; i < path.length - 1; i++) {
      const key = path[i]!
      assertChangeContainer(current, path.slice(0, i))

      if (!hasOwnChangeValue(current, key)) {
        // Create intermediate objects/arrays as needed
        defineOwnChangeValue(
          current,
          key,
          typeof path[i + 1] === 'number' ? [] : {}
        )
      }
      current = getChangeValue(current, key)
    }

    const lastKey = path[path.length - 1]!
    assertChangeContainer(current, path.slice(0, -1))

    if (type === 'CREATE' || type === 'CHANGE') {
      if (Array.isArray(current) && type === 'CREATE') {
        const index = assertArrayChangeIndex(current, lastKey, true)
        current.splice(index, 0, cloneChangeValue(change.value))
      } else {
        defineOwnChangeValue(current, lastKey, cloneChangeValue(change.value))
      }
    } else if (type === 'REMOVE') {
      if (Array.isArray(current)) {
        const index = assertArrayChangeIndex(current, lastKey, false)
        current.splice(index, 1)
      } else if (current instanceof Map) {
        current.delete(lastKey)
      } else {
        Reflect.deleteProperty(current, lastKey)
      }
    }
  }

  return result
}

const unsafeChangePathSegments = new Set([
  '__proto__',
  'prototype',
  'constructor',
])

function assertSafeChangePath(path: (string | number)[]): void {
  for (const segment of path) {
    if (typeof segment === 'string' && unsafeChangePathSegments.has(segment)) {
      throw new TypeError(`Unsafe change path segment: "${segment}"`)
    }
  }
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

function cloneChangeValue(value: unknown): unknown {
  return typeof value === 'object' && value !== null
    ? structuredClone(value)
    : value
}
