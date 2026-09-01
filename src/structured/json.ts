/**
 * JSON diff implementation
 *
 * Compares JSON objects by stringifying and diffing line by line
 */

import { diffLines } from '../text/line.js'
import type { DiffResult, DiffOptions } from '../types.js'

const MAX_JSON_DEPTH = 512
const MAX_JSON_TRAVERSAL = 100_000
const MAX_JSON_SERIALIZED_SIZE = 4 * 1024 * 1024

/**
 * Options for JSON diffing
 */
export interface JsonDiffOptions extends DiffOptions {
  /**
   * Sort object keys before comparison (default: true)
   * When true, `{a:1, b:2}` and `{b:2, a:1}` are considered equal.
   */
  sortKeys?: boolean
}

/**
 * Custom JSON replacer that handles non-serializable types
 */
function smartReplacer(_key: string, value: unknown): unknown {
  if (typeof value === 'bigint') {
    return `[BigInt: ${value.toString()}]`
  }
  if (typeof value === 'function') {
    return `[Function: ${Function.prototype.toString.call(value)}]`
  }
  if (typeof value === 'symbol') {
    return `[Symbol: ${value.description ?? ''}]`
  }
  if (typeof value === 'undefined') {
    return '[undefined]'
  }
  if (typeof value === 'string' && isReservedSmartString(value)) {
    return `[String: ${value}]`
  }
  return value
}

function isReservedSmartString(value: string): boolean {
  return (
    value === '[undefined]' ||
    value.startsWith('[BigInt: ') ||
    value.startsWith('[Function: ') ||
    value.startsWith('[Symbol: ') ||
    value.startsWith('[String: ')
  )
}

/**
 * Recursively sort object keys for order-independent comparison
 */
function sortObjectKeys(value: unknown, depth: number = 0): unknown {
  if (value === null || typeof value !== 'object') {
    return value
  }
  if (depth >= MAX_JSON_DEPTH) {
    throw new RangeError(`JSON value exceeds maximum depth of ${MAX_JSON_DEPTH}`)
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sortObjectKeys(entry, depth + 1))
  }

  if (value instanceof Date || value instanceof RegExp) {
    return value
  }

  const sorted = Object.create(null) as Record<string, unknown>
  for (const key of Object.keys(value as Record<string, unknown>).sort()) {
    sorted[key] = sortObjectKeys(
      (value as Record<string, unknown>)[key],
      depth + 1
    )
  }
  return sorted
}

/**
 * Stringify a value for diffing with smart handling
 */
function smartStringify(value: unknown, sortKeys: boolean): string {
  const processed = sortKeys ? sortObjectKeys(value) : value
  return JSON.stringify(processed, smartReplacer, 2)
}

function assertJsonDepth(value: unknown): number {
  const active = new Set<object>()
  const stringSizes = new Map<string, number>()
  const stack: Array<
    | { value: unknown; depth: number; leaving?: false }
    | { value: object; depth: number; leaving: true }
  > = [{ value, depth: 0 }]
  let visited = 0
  let projectedSize = 0

  while (stack.length > 0) {
    const entry = stack.pop()!
    if (entry.leaving) {
      active.delete(entry.value)
      continue
    }

    visited++
    if (visited > MAX_JSON_TRAVERSAL) {
      throw new RangeError(
        `JSON value exceeds maximum traversal size of ${MAX_JSON_TRAVERSAL}`
      )
    }

    const current = entry.value
    projectedSize += projectedJsonEntrySize(
      current,
      entry.depth,
      stringSizes
    )
    assertJsonProjectedSize(projectedSize)

    if (current === null || typeof current !== 'object') continue
    if (entry.depth >= MAX_JSON_DEPTH) {
      throw new RangeError(`JSON value exceeds maximum depth of ${MAX_JSON_DEPTH}`)
    }
    if (active.has(current)) continue

    active.add(current)
    stack.push({ value: current, depth: entry.depth, leaving: true })
    const keys = Object.keys(current)
    if (Array.isArray(current)) {
      const populatedSlots = keys.reduce(
        (count, key) => count + (isArrayIndex(key, current.length) ? 1 : 0),
        0
      )
      visited += current.length - populatedSlots
      if (visited > MAX_JSON_TRAVERSAL) {
        throw new RangeError(
          `JSON value exceeds maximum traversal size of ${MAX_JSON_TRAVERSAL}`
        )
      }
      projectedSize +=
        current.length * Math.max(16, entry.depth * 2 + 16)
    } else {
      for (const key of keys) {
        projectedSize +=
          jsonStringSize(key, stringSizes) + entry.depth * 2 + 3
      }
    }
    assertJsonProjectedSize(projectedSize)

    for (let index = keys.length - 1; index >= 0; index--) {
      stack.push({
        value: (current as Record<string, unknown>)[keys[index]!],
        depth: entry.depth + 1,
      })
    }
  }

  return projectedSize
}

function isArrayIndex(key: string, length: number): boolean {
  const index = Number(key)
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < length &&
    String(index) === key
  )
}

function assertJsonProjectedSize(size: number): void {
  if (size > MAX_JSON_SERIALIZED_SIZE) {
    throw new RangeError(
      `JSON value exceeds maximum serialized size of ${MAX_JSON_SERIALIZED_SIZE} bytes`
    )
  }
}

function projectedJsonEntrySize(
  value: unknown,
  depth: number,
  stringSizes: Map<string, number>
): number {
  const formatting = depth * 2 + 2
  if (typeof value === 'string') {
    return (
      formatting +
      jsonStringSize(value, stringSizes) +
      (isReservedSmartString(value) ? 10 : 0)
    )
  }
  if (typeof value === 'function') {
    return (
      formatting +
      jsonStringSize(Function.prototype.toString.call(value), stringSizes) +
      12
    )
  }
  if (typeof value === 'bigint') {
    return formatting + value.toString().length + 14
  }
  if (typeof value === 'symbol') {
    return formatting + jsonStringSize(value.description ?? '', stringSizes) + 12
  }
  if (typeof value === 'undefined') return formatting + 13
  if (typeof value === 'number') return formatting + 24
  if (typeof value === 'boolean') return formatting + 5
  if (value === null) return formatting + 4
  return formatting + 2
}

function jsonStringSize(value: string, cache: Map<string, number>): number {
  const cached = cache.get(value)
  if (cached !== undefined) return cached

  let size = 2
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index)
    if (code === 0x22 || code === 0x5c) {
      size += 2
    } else if (code <= 0x1f) {
      size +=
        code === 0x08 ||
        code === 0x09 ||
        code === 0x0a ||
        code === 0x0c ||
        code === 0x0d
          ? 2
          : 6
    } else if (code >= 0xd800 && code <= 0xdfff) {
      const next = value.charCodeAt(index + 1)
      if (code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
        size += 4
        index++
      } else {
        size += 6
      }
    } else if (code <= 0x7f) {
      size++
    } else if (code <= 0x7ff) {
      size += 2
    } else {
      size += 3
    }

    if (size > MAX_JSON_SERIALIZED_SIZE) break
  }

  cache.set(value, size)
  return size
}

/**
 * Diff two JSON-serializable values
 *
 * Stringifies the values with pretty-printing and diffs line by line.
 * Useful for comparing configuration objects, API responses, etc.
 *
 * Handles non-serializable types (functions, undefined, symbols, BigInt)
 * by converting them to tagged strings instead of silently dropping them.
 *
 * Object keys are sorted by default for order-independent comparison.
 *
 * @param oldValue - Original value
 * @param newValue - New value
 * @param options - Diff options (extends DiffOptions with sortKeys)
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffJson(
 *   { name: 'John', age: 30 },
 *   { name: 'John', age: 31 }
 * )
 * // Shows which JSON lines changed
 * ```
 */
export function diffJson(
  oldValue: unknown,
  newValue: unknown,
  options?: JsonDiffOptions
): DiffResult {
  const sortKeys = options?.sortKeys !== false
  assertJsonProjectedSize(
    assertJsonDepth(oldValue) + assertJsonDepth(newValue)
  )

  // Stringify with smart replacer and optional key sorting
  const oldText = smartStringify(oldValue, sortKeys)
  const newText = smartStringify(newValue, sortKeys)

  // Diff the stringified JSON line by line
  return diffLines(oldText, newText, options)
}

/**
 * Options for JSON string diffing
 */
export interface JsonStringDiffOptions extends JsonDiffOptions {
  /**
   * When true, throw on invalid JSON instead of falling back to string diff (default: false)
   */
  strict?: boolean
}

/**
 * Diff two JSON strings
 *
 * Parses the JSON strings and diffs them.
 *
 * @param oldJson - Original JSON string
 * @param newJson - New JSON string
 * @param options - Diff options (extends JsonDiffOptions with strict)
 * @returns Array of diff changes
 *
 * @example
 * ```typescript
 * const diff = diffJsonString(
 *   '{"name":"John","age":30}',
 *   '{"name":"John","age":31}'
 * )
 * ```
 */
export function diffJsonString(
  oldJson: string,
  newJson: string,
  options?: JsonStringDiffOptions
): DiffResult {
  const stringSizes = new Map<string, number>()
  assertJsonProjectedSize(
    jsonStringSize(oldJson, stringSizes) +
      jsonStringSize(newJson, stringSizes)
  )

  let oldValue: unknown
  let newValue: unknown
  try {
    oldValue = JSON.parse(oldJson)
    newValue = JSON.parse(newJson)
  } catch (error) {
    if (options?.strict) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`Invalid JSON input: ${message}`)
    }
    // If parsing fails, fall back to string diff
    return diffLines(oldJson, newJson, options)
  }

  return diffJson(oldValue, newValue, options)
}
