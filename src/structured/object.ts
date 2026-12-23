/**
 * Object diff implementation (microdiff-style)
 *
 * Returns CREATE/REMOVE/CHANGE operations for object differences
 */

import {
  createMyersExecution,
  myersDiffRange,
  releaseMyersExecution,
} from '../core/myers-internal.js'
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
  if (oldObj === newObj || newObj === undefined) return []
  const changes: StructuredDiffChange[] = []
  const hasBasePath = path.length > 0
  let pathStack: (string | number)[] | undefined = hasBasePath ? path.slice() : undefined
  let context: DiffContext | undefined

  const oldKeys = Object.keys(oldObj)
  // Existing and removed keys retain old-object enumeration order.
  for (let k = 0; k < oldKeys.length; k++) {
    const key = oldKeys[k]!
    const oldValue = oldObj[key]
    if (!Object.hasOwn(newObj, key)) {
      changes.push({
        type: 'REMOVE',
        path: hasBasePath ? [...pathStack!, key] : [key],
        oldValue,
      })
      continue
    }

    const newValue = newObj[key]
    if (Object.is(oldValue, newValue)) continue

    if (
      typeof oldValue === 'object' &&
      oldValue !== null &&
      typeof newValue === 'object' &&
      newValue !== null
    ) {
      if (context === undefined) {
        context = { oldStack: [oldObj], newStack: [newObj], equalPairs: undefined }
      }
      if (pathStack === undefined) pathStack = []
      pathStack.push(key)
      try {
        diffObjectValuePair(oldValue, newValue, pathStack, context, changes)
      } finally {
        pathStack.pop()
      }
    } else {
      changes.push({
        type: 'CHANGE',
        path: hasBasePath ? [...pathStack!, key] : [key],
        oldValue,
        value: newValue,
      })
    }
  }

  // Newly created keys follow new-object enumeration order.
  const newKeys = Object.keys(newObj)
  for (let k = 0; k < newKeys.length; k++) {
    const key = newKeys[k]!
    if (!Object.hasOwn(oldObj, key)) {
      changes.push({
        type: 'CREATE',
        path: hasBasePath ? [...pathStack!, key] : [key],
        value: newObj[key],
      })
    }
  }

  if (
    changes.length === 0 &&
    typeof oldObj !== 'object' &&
    typeof oldObj !== 'function' &&
    (typeof oldObj !== 'symbol' || Symbol.keyFor(oldObj) !== undefined)
  ) {
    throw new TypeError('Invalid value used as weak map key')
  }

  return changes
}

interface DiffContext {
  oldStack: object[]
  newStack: object[]
  equalPairs: WeakMap<object, object | WeakSet<object>> | undefined
}

function createDiffContext(): DiffContext {
  return { oldStack: [], newStack: [], equalPairs: undefined }
}

function diffObjectValuePair(
  oldValue: object,
  newValue: object,
  pathStack: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  if (Array.isArray(oldValue) && Array.isArray(newValue)) {
    diffArray(oldValue, newValue, pathStack, context, changes)
  } else if (oldValue instanceof Map && newValue instanceof Map) {
    diffMap(oldValue, newValue, pathStack, context, changes)
  } else if (isObject(oldValue) && isObject(newValue)) {
    diffObjectsInternal(
      oldValue as Record<string, unknown>,
      newValue as Record<string, unknown>,
      pathStack,
      context,
      changes
    )
  } else if (!isEqual(oldValue, newValue, context)) {
    changes.push({
      type: 'CHANGE',
      path: pathStack.slice(),
      oldValue,
      value: newValue,
    })
  }
}

function diffObjectsInternal(
  oldObj: Record<string, unknown>,
  newObj: Record<string, unknown>,
  pathStack: (string | number)[],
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
    for (let k = 0; k < oldKeys.length; k++) {
      const key = oldKeys[k]!
      const oldValue = oldObj[key]
      if (!Object.hasOwn(newObj, key)) {
        changes.push({
          type: 'REMOVE',
          path: [...pathStack, key],
          oldValue,
        })
        continue
      }

      const newValue = newObj[key]
      if (Object.is(oldValue, newValue)) continue

      if (
        typeof oldValue === 'object' &&
        oldValue !== null &&
        typeof newValue === 'object' &&
        newValue !== null
      ) {
        pathStack.push(key)
        try {
          diffObjectValuePair(oldValue, newValue, pathStack, context, changes)
        } finally {
          pathStack.pop()
        }
      } else {
        changes.push({
          type: 'CHANGE',
          path: [...pathStack, key],
          oldValue,
          value: newValue,
        })
      }
    }

    // Newly created keys follow new-object enumeration order.
    const newKeys = Object.keys(newObj)
    for (let k = 0; k < newKeys.length; k++) {
      const key = newKeys[k]!
      if (!Object.hasOwn(oldObj, key)) {
        changes.push({
          type: 'CREATE',
          path: [...pathStack, key],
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

function isDenseArray(array: unknown[]): boolean {
  if (isLikelySparseArray(array)) return false
  const len = array.length
  for (let i = 0; i < len; i++) {
    if (!Object.hasOwn(array, i)) return false
  }
  return true
}

function allPrimitives(array: unknown[]): boolean {
  const len = array.length
  for (let i = 0; i < len; i++) {
    const val = array[i]
    if (val !== null && typeof val === 'object') return false
  }
  return true
}

/**
 * Diff two arrays for object diffing
 *
 * @param oldArray - Original array
 * @param newArray - New array
 * @param pathStack - Mutable path stack
 * @param context - Traversal context
 * @param changes - Output accumulator
 */
function diffArray(
  oldArray: unknown[],
  newArray: unknown[],
  pathStack: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  if (
    oldArray === newArray ||
    isKnownEqualPair(context, oldArray, newArray) ||
    isActivePair(context, oldArray, newArray)
  ) {
    return
  }
  assertStructuredDepth(context.oldStack.length)

  if (!isDenseArray(oldArray) || !isDenseArray(newArray)) {
    diffSparseArray(oldArray, newArray, pathStack, context, changes)
    return
  }

  // If all elements are primitives, use Myers for optimal edit script
  if (allPrimitives(oldArray) && allPrimitives(newArray)) {
    const initialChangeCount = changes.length
    diffDensePrimitiveArray(oldArray, newArray, pathStack, changes)
    if (changes.length === initialChangeCount) {
      rememberEqualPair(context, oldArray, newArray)
    }
    return
  }

  const initialChangeCount = changes.length
  enterPair(context, oldArray, newArray)

  // For arrays with objects/nested structures, compare index-by-index with recursive diffing
  const commonLength = Math.min(oldArray.length, newArray.length)

  try {
    for (let i = 0; i < commonLength; i++) {
      const oldValue = oldArray[i]
      const newValue = newArray[i]
      if (Object.is(oldValue, newValue)) continue

      if (
        typeof oldValue === 'object' &&
        oldValue !== null &&
        typeof newValue === 'object' &&
        newValue !== null
      ) {
        pathStack.push(i)
        try {
          if (isObject(oldValue) && isObject(newValue)) {
            diffObjectsInternal(
              oldValue as Record<string, unknown>,
              newValue as Record<string, unknown>,
              pathStack,
              context,
              changes
            )
          } else if (Array.isArray(oldValue) && Array.isArray(newValue)) {
            diffArray(oldValue, newValue, pathStack, context, changes)
          } else if (!isEqual(oldValue, newValue, context)) {
            changes.push({
              type: 'CHANGE',
              path: pathStack.slice(),
              oldValue,
              value: newValue,
            })
          }
        } finally {
          pathStack.pop()
        }
      } else {
        changes.push({
          type: 'CHANGE',
          path: [...pathStack, i],
          oldValue,
          value: newValue,
        })
      }
    }

    for (let i = commonLength; i < newArray.length; i++) {
      changes.push({
        type: 'CREATE',
        path: [...pathStack, i],
        value: newArray[i],
        hole: undefined,
      })
    }

    // Remove from the end so array indices remain valid while changes are applied.
    for (let i = oldArray.length - 1; i >= newArray.length; i--) {
      changes.push({
        type: 'REMOVE',
        path: [...pathStack, i],
        oldValue: oldArray[i],
        oldHole: undefined,
      })
    }
  } finally {
    if (changes.length === initialChangeCount) {
      rememberEqualPair(context, oldArray, newArray)
    }
    leavePair(context, oldArray, newArray)
  }
}

function diffSparseArray(
  oldArray: unknown[],
  newArray: unknown[],
  pathStack: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  const initialChangeCount = changes.length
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
        const oldValue = oldArray[index]
        const newValue = newArray[index]

        if (!oldExists || !newExists) {
          changes.push({
            type: 'CHANGE',
            path: [...pathStack, index],
            oldValue,
            value: newValue,
            oldHole: oldExists ? undefined : true,
            hole: newExists ? undefined : true,
          })
        } else if (!Object.is(oldValue, newValue)) {
          if (
            typeof oldValue === 'object' &&
            oldValue !== null &&
            typeof newValue === 'object' &&
            newValue !== null
          ) {
            pathStack.push(index)
            try {
              if (Array.isArray(oldValue) && Array.isArray(newValue)) {
                diffArray(oldValue, newValue, pathStack, context, changes)
              } else if (isObject(oldValue) && isObject(newValue)) {
                diffObjectsInternal(
                  oldValue as Record<string, unknown>,
                  newValue as Record<string, unknown>,
                  pathStack,
                  context,
                  changes
                )
              } else if (!isEqual(oldValue, newValue, context)) {
                changes.push({
                  type: 'CHANGE',
                  path: pathStack.slice(),
                  oldValue,
                  value: newValue,
                })
              }
            } finally {
              pathStack.pop()
            }
          } else {
            changes.push({
              type: 'CHANGE',
              path: [...pathStack, index],
              oldValue,
              value: newValue,
            })
          }
        }
      }

      if (oldExists) oldPosition++
      if (newIndex === index) newPosition++
    }

    if (oldArray.length !== newArray.length) {
      changes.push({
        type: 'CHANGE',
        path: [...pathStack, 'length'],
        oldValue: oldArray.length,
        value: newArray.length,
      })
    }
  } finally {
    if (changes.length === initialChangeCount) {
      rememberEqualPair(context, oldArray, newArray)
    }
    leavePair(context, oldArray, newArray)
  }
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
  oldBase: number,
  newArray: unknown[],
  newBase: number,
  pathStack: (string | number)[],
  result: StructuredDiffChange[]
): void {
  let oi = oldBase
  let ni = newBase
  let cursor = oldBase

  for (let e = 0; e < edits.length; e++) {
    const edit = edits[e]!
    const count = edit.count ?? 1
    if (edit.removed) {
      for (let i = 0; i < count; i++) {
        result.push({
          type: 'REMOVE',
          path: [...pathStack, cursor],
          oldValue: oldArray[oi + i],
        })
      }
      oi += count
    } else if (edit.added) {
      for (let i = 0; i < count; i++) {
        result.push({
          type: 'CREATE',
          path: [...pathStack, cursor + i],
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
}

function diffDensePrimitiveArray(
  oldArray: unknown[],
  newArray: unknown[],
  pathStack: (string | number)[],
  changes: StructuredDiffChange[]
): void {
  const oldLen = oldArray.length
  const newLen = newArray.length
  let prefix = 0
  const maxPrefix = Math.min(oldLen, newLen)
  while (prefix < maxPrefix && Object.is(oldArray[prefix], newArray[prefix])) {
    prefix++
  }

  let suffix = 0
  const maxSuffix = Math.min(oldLen - prefix, newLen - prefix)
  while (
    suffix < maxSuffix &&
    Object.is(oldArray[oldLen - suffix - 1], newArray[newLen - suffix - 1])
  ) {
    suffix++
  }

  const oldMidEnd = oldLen - suffix
  const newMidEnd = newLen - suffix

  if (prefix === oldMidEnd && prefix === newMidEnd) return

  if (prefix === oldMidEnd) {
    for (let i = prefix; i < newMidEnd; i++) {
      changes.push({
        type: 'CREATE',
        path: [...pathStack, i],
        value: newArray[i],
      })
    }
    return
  }

  if (prefix === newMidEnd) {
    for (let i = prefix; i < oldMidEnd; i++) {
      changes.push({
        type: 'REMOVE',
        path: [...pathStack, prefix],
        oldValue: oldArray[i],
      })
    }
    return
  }

  const edits: DiffResult = []
  const execution = createMyersExecution(undefined)
  try {
    myersDiffRange(
      oldArray,
      prefix,
      oldMidEnd,
      newArray,
      prefix,
      newMidEnd,
      Object.is,
      execution,
      edits,
      false,
      true
    )
  } finally {
    releaseMyersExecution(execution)
  }
  convertPrimitiveEdits(edits, oldArray, prefix, newArray, prefix, pathStack, changes)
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
  pathStack: (string | number)[],
  context: DiffContext,
  changes: StructuredDiffChange[]
): void {
  if (
    oldMap === newMap ||
    isKnownEqualPair(context, oldMap, newMap) ||
    isActivePair(context, oldMap, newMap)
  ) {
    return
  }
  assertStructuredDepth(context.oldStack.length)

  const initialChangeCount = changes.length
  let unsupportedKey = false
  enterPair(context, oldMap, newMap)

  try {
    for (const [key, oldVal] of oldMap) {
      if (typeof key !== 'string' && typeof key !== 'number') {
        unsupportedKey = true
        break
      }
      const pathKey = key as string | number
      if (!newMap.has(key)) {
        changes.push({ type: 'REMOVE', path: [...pathStack, pathKey], oldValue: oldVal })
      } else {
        const newVal = newMap.get(key)
        if (Object.is(oldVal, newVal)) continue
        if (
          typeof oldVal === 'object' &&
          oldVal !== null &&
          typeof newVal === 'object' &&
          newVal !== null &&
          isObject(oldVal) &&
          isObject(newVal)
        ) {
          pathStack.push(pathKey)
          try {
            diffObjectsInternal(
              oldVal as Record<string, unknown>,
              newVal as Record<string, unknown>,
              pathStack,
              context,
              changes
            )
          } finally {
            pathStack.pop()
          }
        } else if (!isEqual(oldVal, newVal, context)) {
          changes.push({
            type: 'CHANGE',
            path: [...pathStack, pathKey],
            oldValue: oldVal,
            value: newVal,
          })
        }
      }
    }

    if (!unsupportedKey) {
      for (const [key, newVal] of newMap) {
        if (typeof key !== 'string' && typeof key !== 'number') {
          unsupportedKey = true
          break
        } else if (!oldMap.has(key)) {
          changes.push({
            type: 'CREATE',
            path: [...pathStack, key as string | number],
            value: newVal,
          })
        }
      }
    }
  } finally {
    leavePair(context, oldMap, newMap)
  }

  // The public path type cannot preserve other Map key types, so replace the
  // Map atomically when either input contains one.
  if (unsupportedKey) {
    changes.length = initialChangeCount
    if (!isEqual(oldMap, newMap, context)) {
      changes.push({ type: 'CHANGE', path: pathStack.slice(), oldValue: oldMap, value: newMap })
    }
    return
  }

  if (changes.length === initialChangeCount) {
    rememberEqualPair(context, oldMap, newMap)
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
  const equalPairs = context.equalPairs
  if (equalPairs === undefined) return false
  const values = equalPairs.get(a)
  return values === b || (values instanceof WeakSet && values.has(b))
}

function rememberEqualPair(context: DiffContext, a: object, b: object): void {
  let equalPairs = context.equalPairs
  if (equalPairs === undefined) {
    equalPairs = new WeakMap()
    context.equalPairs = equalPairs
    equalPairs.set(a, b)
    return
  }
  const values = equalPairs.get(a)
  if (values === undefined) {
    equalPairs.set(a, b)
  } else if (values instanceof WeakSet) {
    values.add(b)
  } else if (values !== b) {
    equalPairs.set(a, new WeakSet([values, b]))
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
      const nextDepth = depth + 1
      if (isLikelySparseArray(value)) {
        for (const key of Object.keys(value)) {
          enqueue(Reflect.get(value, key), nextDepth)
        }
      } else {
        const len = value.length
        for (let index = 0; index < len; index++) {
          const entry = value[index]
          if (typeof entry === 'object' && entry !== null) {
            pending.push(entry)
            depths.push(nextDepth)
          } else if (typeof entry === 'function') {
            nativeSupported = false
          }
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
