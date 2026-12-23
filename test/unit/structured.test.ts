/**
 * Tests for structured diffing (JSON, arrays, objects)
 */

import { describe, it, expect } from 'vitest'
import {
  diffJson,
  diffJsonString,
  diffArrays,
  diffPrimitiveArrays,
  diffObjects,
  applyChanges,
} from '../../src/structured/index.js'

describe('diffJson', () => {
  it('should diff identical JSON values', () => {
    const obj = { name: 'John', age: 30 }
    const result = diffJson(obj, obj)
    expect(result).toHaveLength(1)
    expect(result[0]!.added).toBeUndefined()
    expect(result[0]!.removed).toBeUndefined()
  })

  it('should diff changed JSON values', () => {
    const old = { name: 'John', age: 30 }
    const newObj = { name: 'John', age: 31 }
    const result = diffJson(old, newObj)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff added properties', () => {
    const old = { name: 'John' }
    const newObj = { name: 'John', age: 30 }
    const result = diffJson(old, newObj)

    const added = result.filter((c) => c.added).map((c) => c.value).join('')
    expect(added).toContain('age')
    expect(added).toContain('30')
  })

  it('should diff removed properties', () => {
    const old = { name: 'John', age: 30 }
    const newObj = { name: 'John' }
    const result = diffJson(old, newObj)

    const removed = result.filter((c) => c.removed).map((c) => c.value).join('')
    expect(removed).toContain('age')
  })

  it('should diff nested objects', () => {
    const old = { user: { name: 'John', age: 30 } }
    const newObj = { user: { name: 'John', age: 31 } }
    const result = diffJson(old, newObj)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff arrays in JSON', () => {
    const old = { items: [1, 2, 3] }
    const newObj = { items: [1, 2, 4] }
    const result = diffJson(old, newObj)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })
})

describe('diffJsonString', () => {
  it('should diff JSON strings', () => {
    const old = '{"name":"John","age":30}'
    const newJson = '{"name":"John","age":31}'
    const result = diffJsonString(old, newJson)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should handle invalid JSON gracefully', () => {
    const old = '{"invalid'
    const newJson = '{"also invalid'
    const result = diffJsonString(old, newJson)

    // Falls back to string diff
    expect(result.length).toBeGreaterThan(0)
  })
})

describe('diffArrays', () => {
  it('should diff identical arrays', () => {
    const result = diffArrays([1, 2, 3], [1, 2, 3])
    expect(result).toHaveLength(1)
    expect(result[0]!.value).toBe('123')
  })

  it('should diff changed elements', () => {
    const result = diffArrays([1, 2, 3], [1, 2, 4])
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff added elements', () => {
    const result = diffArrays([1, 2], [1, 2, 3])
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff removed elements', () => {
    const result = diffArrays([1, 2, 3], [1, 2])
    expect(result.some((c) => c.removed)).toBe(true)
  })

  it('should support custom equality', () => {
    const old = [{ id: 1 }, { id: 2 }]
    const newArr = [{ id: 1 }, { id: 3 }]
    const result = diffArrays(old, newArr, (a, b) => a.id === b.id)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should handle empty arrays', () => {
    const result = diffArrays([], [])
    expect(result).toEqual([])
  })
})

describe('diffPrimitiveArrays', () => {
  it('should diff string arrays', () => {
    const result = diffPrimitiveArrays(['a', 'b'], ['a', 'c'])
    expect(result.some((c) => c.removed && c.value === 'b')).toBe(true)
    expect(result.some((c) => c.added && c.value === 'c')).toBe(true)
  })

  it('should diff number arrays', () => {
    const result = diffPrimitiveArrays([1, 2, 3], [1, 2, 4])
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff boolean arrays', () => {
    const result = diffPrimitiveArrays([true, false], [true, true])
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })
})

describe('diffObjects', () => {
  it('should detect CREATE operations', () => {
    const old = { name: 'John' }
    const newObj = { name: 'John', age: 30 }
    const changes = diffObjects(old, newObj)

    expect(changes).toHaveLength(1)
    expect(changes[0]).toEqual({
      type: 'CREATE',
      path: ['age'],
      value: 30,
    })
  })

  it('should detect REMOVE operations', () => {
    const old = { name: 'John', age: 30 }
    const newObj = { name: 'John' }
    const changes = diffObjects(old, newObj)

    expect(changes).toHaveLength(1)
    expect(changes[0]).toEqual({
      type: 'REMOVE',
      path: ['age'],
      oldValue: 30,
    })
  })

  it('should detect CHANGE operations', () => {
    const old = { name: 'John', age: 30 }
    const newObj = { name: 'John', age: 31 }
    const changes = diffObjects(old, newObj)

    expect(changes).toHaveLength(1)
    expect(changes[0]).toEqual({
      type: 'CHANGE',
      path: ['age'],
      oldValue: 30,
      value: 31,
    })
  })

  it('should handle nested objects', () => {
    const old = { user: { name: 'John', age: 30 } }
    const newObj = { user: { name: 'John', age: 31 } }
    const changes = diffObjects(old, newObj)

    expect(changes).toHaveLength(1)
    expect(changes[0]).toEqual({
      type: 'CHANGE',
      path: ['user', 'age'],
      oldValue: 30,
      value: 31,
    })
  })

  it('should handle arrays in objects', () => {
    const old = { items: [1, 2, 3] }
    const newObj = { items: [1, 2, 4] }
    const changes = diffObjects(old, newObj)

    // Arrays are compared element by element
    expect(changes.length).toBeGreaterThan(0)
    expect(changes.some((c) => c.path[0] === 'items')).toBe(true)
  })

  it('should handle multiple changes', () => {
    const old = { a: 1, b: 2, c: 3 }
    const newObj = { a: 1, b: 20, d: 4 }
    const changes = diffObjects(old, newObj)

    expect(changes.length).toBe(3)
    expect(changes.some((c) => c.type === 'CHANGE' && c.path[0] === 'b')).toBe(true)
    expect(changes.some((c) => c.type === 'REMOVE' && c.path[0] === 'c')).toBe(true)
    expect(changes.some((c) => c.type === 'CREATE' && c.path[0] === 'd')).toBe(true)
  })

  it('should handle deep nesting', () => {
    const old = { a: { b: { c: 1 } } }
    const newObj = { a: { b: { c: 2 } } }
    const changes = diffObjects(old, newObj)

    expect(changes).toHaveLength(1)
    expect(changes[0]!.path).toEqual(['a', 'b', 'c'])
  })

  it('should handle identical objects', () => {
    const obj = { name: 'John', age: 30 }
    const changes = diffObjects(obj, obj)

    expect(changes).toHaveLength(0)
  })

  it('should handle empty objects', () => {
    const changes = diffObjects({}, {})
    expect(changes).toHaveLength(0)
  })
})

describe('applyChanges', () => {
  it('should apply CREATE changes', () => {
    const obj = { name: 'John' }
    const changes = [{ type: 'CREATE' as const, path: ['age'], value: 30 }]
    const result = applyChanges(obj, changes)

    expect(result).toEqual({ name: 'John', age: 30 })
  })

  it('should apply CHANGE changes', () => {
    const obj = { name: 'John', age: 30 }
    const changes = [{ type: 'CHANGE' as const, path: ['age'], oldValue: 30, value: 31 }]
    const result = applyChanges(obj, changes)

    expect(result).toEqual({ name: 'John', age: 31 })
  })

  it('should apply REMOVE changes', () => {
    const obj = { name: 'John', age: 30 }
    const changes = [{ type: 'REMOVE' as const, path: ['age'], oldValue: 30 }]
    const result = applyChanges(obj, changes)

    expect(result).toEqual({ name: 'John' })
  })

  it('should apply multiple changes', () => {
    const obj = { a: 1, b: 2, c: 3 }
    const changes = [
      { type: 'CHANGE' as const, path: ['b'], oldValue: 2, value: 20 },
      { type: 'REMOVE' as const, path: ['c'], oldValue: 3 },
      { type: 'CREATE' as const, path: ['d'], value: 4 },
    ]
    const result = applyChanges(obj, changes)

    expect(result).toEqual({ a: 1, b: 20, d: 4 })
  })

  it('should apply nested changes', () => {
    const obj = { user: { name: 'John', age: 30 } }
    const changes = [
      { type: 'CHANGE' as const, path: ['user', 'age'], oldValue: 30, value: 31 },
    ]
    const result = applyChanges(obj, changes)

    expect(result).toEqual({ user: { name: 'John', age: 31 } })
  })

  it('should round-trip with diffObjects', () => {
    const old = { a: 1, b: 2, c: { d: 3 } }
    const newObj = { a: 1, b: 20, c: { d: 3, e: 4 } }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(result).toEqual(newObj)
  })

  it('should preserve primitive types when diffing arrays', () => {
    const old = { values: [1, true, null] }
    const newObj = { values: ['1', 'true', 'null'] }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(changes.length).toBeGreaterThan(0)
    expect(result).toEqual(newObj)
  })

  it('should round-trip primitive array insertions', () => {
    const old = { values: [1, 3] }
    const newObj = { values: [1, 2, 3] }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(result).toEqual(newObj)
  })

  it('should round-trip multiple primitive array removals', () => {
    const old = { values: [1, 2, 3, 4] }
    const newObj = { values: [1, 4] }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(result).toEqual(newObj)
  })

  it('should round-trip Maps without stringifying their keys', () => {
    const old = {
      values: new Map<string | number, unknown>([
        [1, 'number'],
        ['1', 'string'],
        ['changed', 1],
      ]),
    }
    const newObj = {
      values: new Map<string | number, unknown>([
        [1, 'updated number'],
        ['1', 'string'],
        ['changed', 2],
        ['added', true],
      ]),
    }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(result).toEqual(newObj)
  })

  it('should atomically round-trip Maps with object keys', () => {
    const oldKey = { id: 1 }
    const newKey = { id: 1 }
    const old = { values: new Map([[oldKey, 'old']]) }
    const newObj = { values: new Map([[newKey, 'new']]) }

    const changes = diffObjects(old, newObj)
    const result = applyChanges(old, changes)

    expect(changes).toHaveLength(1)
    expect(changes[0]!.path).toEqual(['values'])
    expect(result).toEqual(newObj)
  })

  it('should not report false changes for repeated shared references', () => {
    const shared = { value: 1 }
    const old = { first: shared, second: shared }
    const newObj = { first: { value: 1 }, second: { value: 1 } }

    expect(diffObjects(old, newObj)).toEqual([])
  })

  it('should compare isomorphic circular references by object pair', () => {
    const old: Record<string, unknown> = { value: 1 }
    old.self = old
    const newObj: Record<string, unknown> = { value: 1 }
    newObj.self = newObj

    expect(diffObjects(old, newObj)).toEqual([])
  })

  it('should handle circular arrays without recursing forever', () => {
    const old: unknown[] = []
    old.push(old)
    const newArray: unknown[] = []
    newArray.push(newArray)

    expect(diffObjects({ values: old }, { values: newArray })).toEqual([])
  })

  it('should apply __proto__ as safe own data without prototype pollution', () => {
    const changes = [
      {
        type: 'CREATE' as const,
        path: ['__proto__', 'polluted'],
        value: true,
      },
    ]

    const result = applyChanges({}, changes)

    expect(Object.hasOwn(result, '__proto__')).toBe(true)
    expect((result.__proto__ as Record<string, unknown>).polluted).toBe(true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('should apply constructor.prototype as safe own data', () => {
    const changes = [
      {
        type: 'CREATE' as const,
        path: ['constructor', 'prototype', 'polluted'],
        value: true,
      },
    ]

    const result = applyChanges({}, changes)

    expect(Object.hasOwn(result, 'constructor')).toBe(true)
    expect(
      ((result.constructor as Record<string, unknown>).prototype as Record<
        string,
        unknown
      >).polluted
    ).toBe(true)
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
  })

  it('should not traverse inherited object properties', () => {
    const changes = [
      {
        type: 'CREATE' as const,
        path: ['toString', 'safe'],
        value: true,
      },
    ]

    const result = applyChanges({}, changes)

    expect(result).toEqual({ toString: { safe: true } })
    expect(
      (Object.prototype.toString as unknown as Record<string, unknown>).safe
    ).toBeUndefined()
  })

  it('should clone object change values before later traversal', () => {
    const externalValue: Record<string, unknown> = {}
    const changes = [
      {
        type: 'CREATE' as const,
        path: ['nested'],
        value: externalValue,
      },
      {
        type: 'CREATE' as const,
        path: ['nested', 'safe'],
        value: true,
      },
    ]

    const result = applyChanges({}, changes)

    expect(result).toEqual({ nested: { safe: true } })
    expect(externalValue).toEqual({})
  })

  it('preserves Object.keys snapshotting, single getter reads in mixed arrays, and invalid-input TypeErrors', () => {
    // Key deletion inside a getter still emits snapshotted later keys
    const target: Record<string, unknown> = {
      get a() {
        delete this.b
        return 0
      },
      b: 1,
    }
    expect(diffObjects({}, target)).toEqual([
      { type: 'CREATE', path: ['a'], value: 0 },
      { type: 'CREATE', path: ['b'], value: undefined },
    ])

    // Mixed object/primitive array does not read target getter during primitive check
    let reads = 0
    const getterArr = [0]
    Object.defineProperty(getterArr, 0, {
      enumerable: true,
      get() {
        return ++reads
      },
    })
    const arrChanges = diffObjects({ a: [{}] }, { a: getterArr })
    expect(reads).toBe(1)
    expect(arrChanges).toEqual([
      { type: 'CHANGE', path: ['a', 0], oldValue: {}, value: 1 },
    ])

    // Dense primitive array skips duplicate top-level prefix/suffix reads
    let denseReads = 0
    const denseGetterArr = [0]
    Object.defineProperty(denseGetterArr, 0, {
      enumerable: true,
      get() {
        return ++denseReads
      },
    })
    diffObjects({ a: [0] }, { a: denseGetterArr })
    expect(denseReads).toBe(6)

    // Non-object root inputs match HEAD runtime semantics
    expect(diffObjects(null as unknown as Record<string, unknown>, null as unknown as Record<string, unknown>)).toEqual([])
    expect(() => diffObjects(null as unknown as Record<string, unknown>, {})).toThrow(TypeError)
    expect(() => diffObjects({}, null as unknown as Record<string, unknown>)).toThrow(TypeError)
    expect(() => diffObjects(1 as unknown as Record<string, unknown>, 2 as unknown as Record<string, unknown>)).toThrow(TypeError)
    expect(() => diffObjects(true as unknown as Record<string, unknown>, {})).toThrow(TypeError)
    expect(diffObjects({}, 2 as unknown as Record<string, unknown>)).toEqual([])
    expect(diffObjects('a' as unknown as Record<string, unknown>, 'b' as unknown as Record<string, unknown>)).toEqual([
      { type: 'CHANGE', path: ['0'], oldValue: 'a', value: 'b' },
    ])
    expect(diffObjects({ a: 1 }, 1 as unknown as Record<string, unknown>)).toEqual([
      { type: 'REMOVE', path: ['a'], oldValue: 1 },
    ])
    expect(diffObjects(1 as unknown as Record<string, unknown>, { a: 1 })).toEqual([
      { type: 'CREATE', path: ['a'], value: 1 },
    ])
    expect(diffObjects({ a: 1 }, undefined as unknown as Record<string, unknown>)).toEqual([])
    expect(diffObjects(Symbol() as unknown as Record<string, unknown>, {})).toEqual([])
    expect(() =>
      diffObjects(Symbol.for('neo.diff.test') as unknown as Record<string, unknown>, {})
    ).toThrow(TypeError)
  })
})
