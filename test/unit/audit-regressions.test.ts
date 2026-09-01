import { describe, expect, it } from 'vitest'
import {
  applyChanges,
  applyPatch,
  computeLCS,
  createTwoFilesPatch,
  diffJson,
  diffJsonString,
  diffObjects,
  editDistance,
  formatPatch,
  parsePatch,
  patienceDiff,
  stripNewline,
  tokenizeLines,
  tokenizeSentences,
  validatePatch,
} from '../../src/index.js'

describe('audit regressions', () => {
  it('bounds public quadratic helpers without penalizing shared text', () => {
    expect(() =>
      computeLCS(Array(1_000).fill('a'), Array(1_000).fill('b'))
    ).toThrow('LCS matrix exceeds safety limit')
    expect(() => editDistance('a'.repeat(4_000), 'b'.repeat(4_000))).toThrow(
      'Edit-distance matrix exceeds safety limit'
    )
    expect(editDistance(`x${'a'.repeat(20_000)}y`, `x${'a'.repeat(20_000)}z`)).toBe(1)
  })

  it('uses a stable key to keep patience custom equality linear', () => {
    const oldValue = Array.from({ length: 5_000 }, (_, index) => `VALUE-${index}`)
    const newValue = oldValue.map((value) => value.toLowerCase())
    let keyCalls = 0
    const key = (value: string): string => {
      keyCalls++
      return value.toLowerCase()
    }

    expect(
      patienceDiff(
        oldValue,
        newValue,
        (left, right) => left.toLowerCase() === right.toLowerCase(),
        { key, timeout: 1_000 }
      )
    ).toEqual([{ value: oldValue.join(''), count: oldValue.length }])
    expect(keyCalls).toBe(oldValue.length + newValue.length)
  })

  it('falls back without a key instead of scanning custom equality quadratically', () => {
    const values = Array.from({ length: 5_000 }, (_, index) => `value-${index}`)
    let equalityCalls = 0
    const result = patienceDiff(values, values, (left, right) => {
      equalityCalls++
      return left === right
    })

    expect(result).toEqual([{ value: values.join(''), count: values.length }])
    expect(equalityCalls).toBe(values.length)
  })

  it('tokenizes large delimiter-free values without changing their content', () => {
    const text = 'x'.repeat(1_000_000)
    expect(tokenizeLines(text)).toEqual([text])
    expect(tokenizeSentences(text)).toEqual([text])
  })

  it('retains paths and metadata in two-file headers', () => {
    const formatted = createTwoFilesPatch(
      'old\n',
      'new\n',
      'a/file.ts',
      'b/file.ts',
      'Original',
      'Modified'
    )
    expect(formatted.split('\n').slice(0, 2)).toEqual([
      '--- a/file.ts\tOriginal',
      '+++ b/file.ts\tModified',
    ])

    const parsed = parsePatch(formatted, { strict: true })[0]!
    expect(parsed).toMatchObject({
      oldFileName: 'a/file.ts',
      newFileName: 'b/file.ts',
      oldHeader: 'Original',
      newHeader: 'Modified',
    })
    expect(formatPatch(parsed)).toBe(formatted)
  })

  it('rejects line injection in generated patch names and metadata', () => {
    expect(() =>
      createTwoFilesPatch('old', 'new', 'safe', 'safe\n--- victim\n+++ victim')
    ).toThrow('Patch file names must not contain tabs or newlines')
    expect(() =>
      createTwoFilesPatch('old', 'new', 'old', 'new', 'safe\n+++ victim')
    ).toThrow('Patch headers must not contain newlines')
  })

  it('rejects zero-length no-op hunks', () => {
    const content = '--- a\n+++ b\n@@ -0,0 +0,0 @@\n'
    const parsed = parsePatch(content, { strict: true })[0]!
    expect(validatePatch(parsed)).toBe(false)
    expect(applyPatch('source\n', content)).toMatchObject({
      success: false,
      content: 'source\n',
      appliedHunks: 0,
    })
  })

  it('bounds fuzzy searches to positions that can exist in the source', () => {
    const patch = createTwoFilesPatch('missing', 'replacement', 'a', 'b')
    expect(
      applyPatch('actual', patch, { maxOffset: Number.MAX_SAFE_INTEGER })
    ).toMatchObject({ success: false, content: 'actual', appliedHunks: 0 })
  })

  it.each([
    ['removes', 'a\nb\n', 'a\nb', 'x\na\nb\n', 'x\na\nb'],
    ['adds', 'a\nb', 'a\nb\n', 'x\na\nb', 'x\na\nb\n'],
  ])('correctly %s an EOF newline when a fuzzy hunk moves', (_name, oldValue, newValue, source, expected) => {
    const patch = createTwoFilesPatch(oldValue, newValue, 'f', 'f')
    expect(applyPatch(source, patch, { maxOffset: 1 })).toMatchObject({
      success: true,
      content: expected,
    })
  })

  it('distinguishes tagged strings from non-JSON values', () => {
    for (const [oldValue, newValue] of [
      [{ x: undefined }, { x: '[undefined]' }],
      [{ x: 1n }, { x: '[BigInt: 1]' }],
    ] as const) {
      const result = diffJson(oldValue, newValue)
      expect(result.some((change) => change.removed)).toBe(true)
      expect(result.some((change) => change.added)).toBe(true)
    }
  })

  it('distinguishes functions with the same name but different bodies', () => {
    const oldFunction = function same(): number {
      return 1
    }
    const newFunction = function same(): number {
      return 2
    }

    const result = diffJson({ fn: oldFunction }, { fn: newFunction })
    expect(result.some((change) => change.removed)).toBe(true)
    expect(result.some((change) => change.added)).toBe(true)
  })

  it('preserves own __proto__ keys while sorting JSON', () => {
    const result = diffJsonString('{}', '{"__proto__":{"admin":true}}')
    expect(result.some((change) => change.added)).toBe(true)
    expect(result.filter((change) => !change.removed).map((change) => change.value).join('')).toContain(
      '"__proto__"'
    )
  })

  it('round-trips reserved object keys without prototype pollution', () => {
    const oldValue = JSON.parse(
      '{"constructor":"old","prototype":1,"__proto__":{"safe":1}}'
    ) as Record<string, unknown>
    const newValue = JSON.parse(
      '{"constructor":"new","prototype":2,"__proto__":{"safe":2}}'
    ) as Record<string, unknown>
    const result = applyChanges(oldValue, diffObjects(oldValue, newValue))

    expect(result).toEqual(newValue)
    expect(Object.getPrototypeOf(result)).toBe(Object.prototype)
    expect(({} as Record<string, unknown>).safe).toBeUndefined()
  })

  it('clones object graphs that contain functions', () => {
    const oldFunction = (): number => 1
    const newFunction = (): number => 2
    const oldValue = { fn: oldFunction, nested: { value: 1 } }
    const newValue = { fn: newFunction, nested: { value: 2 } }
    const result = applyChanges(oldValue, diffObjects(oldValue, newValue))

    expect(result.fn).toBe(newFunction)
    expect(result.nested).toEqual({ value: 2 })
  })

  it('does not let a change through one shared reference mutate its sibling', () => {
    const shared = { value: 1 }
    const oldValue = { first: shared, second: shared }
    const newValue = { first: { value: 1 }, second: { value: 2 } }

    expect(applyChanges(oldValue, diffObjects(oldValue, newValue))).toEqual(
      newValue
    )
  })

  it('memoizes equal shared DAG subtrees', () => {
    let reads = 0
    const createLeaf = (): Record<string, unknown> => {
      const leaf: Record<string, unknown> = {}
      Object.defineProperty(leaf, 'value', {
        enumerable: true,
        get: () => {
          reads++
          return 1
        },
      })
      return leaf
    }
    const oldLeaf = createLeaf()
    const newLeaf = createLeaf()
    const oldValue: Record<string, unknown> = {}
    const newValue: Record<string, unknown> = {}
    for (let index = 0; index < 1_000; index++) {
      oldValue[`leaf-${index}`] = oldLeaf
      newValue[`leaf-${index}`] = newLeaf
    }

    expect(diffObjects(oldValue, newValue)).toEqual([])
    expect(reads).toBe(2)
  })

  it('preserves built-ins that require internal slots while cloning', () => {
    const typedArray = new Uint8Array([1, 2])
    const arrayBuffer = new Uint8Array([3, 4]).buffer
    const dataView = new DataView(new Uint8Array([5, 6]).buffer)
    const error = new Error('kept')
    const url = new URL('https://example.com/path?query=value')

    const result = applyChanges(
      { typedArray, arrayBuffer, dataView, error, url },
      []
    )

    expect(Array.from(result.typedArray as Uint8Array)).toEqual([1, 2])
    expect(Array.from(new Uint8Array(result.arrayBuffer as ArrayBuffer))).toEqual([
      3,
      4,
    ])
    expect(Array.from(new Uint8Array((result.dataView as DataView).buffer))).toEqual([
      5,
      6,
    ])
    expect((result.error as Error).message).toBe('kept')
    expect((result.url as URL).href).toBe(url.href)
  })

  it('fails excessive structured depth with a controlled error', () => {
    const oldValue: Record<string, unknown> = {}
    const newValue: Record<string, unknown> = {}
    let oldCursor = oldValue
    let newCursor = newValue
    for (let depth = 0; depth < 600; depth++) {
      const oldChild: Record<string, unknown> = {}
      const newChild: Record<string, unknown> = {}
      oldCursor.child = oldChild
      newCursor.child = newChild
      oldCursor = oldChild
      newCursor = newChild
    }

    expect(() => diffObjects(oldValue, newValue)).toThrow(
      'Structured value exceeds maximum depth of 512'
    )
    expect(() => applyChanges(oldValue, [])).toThrow(
      'Structured value exceeds maximum depth of 512'
    )
    expect(() => diffJson(oldValue, newValue)).toThrow(
      'JSON value exceeds maximum depth of 512'
    )
    expect(() =>
      diffJson(oldValue, newValue, { sortKeys: false })
    ).toThrow('JSON value exceeds maximum depth of 512')
  })

  it('bounds shared-reference expansion without losing change isolation', () => {
    let value: Record<string, unknown> = { leaf: true }
    for (let depth = 0; depth < 24; depth++) {
      value = { left: value, right: value }
    }

    const cloned = applyChanges(value, [])
    expect(cloned.left).toBe(cloned.right)
    expect(() => diffJson(value, value)).toThrow(
      'JSON value exceeds maximum serialized size of 4194304 bytes'
    )
  })

  it('bounds projected JSON output for repeated strings and sparse arrays', () => {
    const repeated = Array(100).fill('A'.repeat(256 * 1024))
    expect(() => diffJson(repeated, repeated)).toThrow(
      'JSON value exceeds maximum serialized size of 4194304 bytes'
    )
    expect(() => diffJson(Array(500_000), [])).toThrow(
      'JSON value exceeds maximum traversal size of 100000'
    )
    expect(() =>
      diffJsonString(`"${'€'.repeat(2 * 1024 * 1024)}"`, 'null')
    ).toThrow('JSON value exceeds maximum serialized size of 4194304 bytes')
  })

  it('distinguishes sparse holes from explicit undefined values', () => {
    const hole = Array<unknown>(1)
    const explicit = [undefined]

    const explicitResult = applyChanges(
      { items: hole },
      diffObjects({ items: hole }, { items: explicit })
    ).items as unknown[]
    expect(Object.hasOwn(explicitResult, 0)).toBe(true)

    const holeResult = applyChanges(
      { items: explicit },
      diffObjects({ items: explicit }, { items: hole })
    ).items as unknown[]
    expect(holeResult).toHaveLength(1)
    expect(Object.hasOwn(holeResult, 0)).toBe(false)
  })

  it('round-trips sparse array length changes without scanning holes', () => {
    const oldItems = Array<unknown>(10_000_000)
    oldItems[9_999_999] = 'removed by truncation'
    const newItems = Array<unknown>(2)
    newItems[1] = 'kept'

    const result = applyChanges(
      { items: oldItems },
      diffObjects({ items: oldItems }, { items: newItems })
    ).items as unknown[]

    expect(result).toHaveLength(2)
    expect(Object.hasOwn(result, 0)).toBe(false)
    expect(result[1]).toBe('kept')
  })

  it('distinguishes positive and negative zero in object properties', () => {
    const oldValue = { value: 0 }
    const newValue = { value: -0 }
    const changes = diffObjects(oldValue, newValue)
    const result = applyChanges(oldValue, changes)

    expect(changes).toHaveLength(1)
    expect(Object.is(result.value, -0)).toBe(true)
  })

  it('batches long contiguous array insertions and removals', () => {
    const base = Array.from({ length: 10_000 }, (_, index) => index)
    const inserted = [...Array.from({ length: 2_000 }, (_, index) => -index), ...base]
    const withInsertions = applyChanges(
      { items: base },
      diffObjects({ items: base }, { items: inserted })
    )
    expect(withInsertions.items).toEqual(inserted)

    const removedAgain = applyChanges(
      withInsertions,
      diffObjects(withInsertions, { items: base })
    )
    expect(removedAgain.items).toEqual(base)
  })

  it('strips every newline form accepted by the line tokenizer', () => {
    expect(stripNewline('line\n')).toBe('line')
    expect(stripNewline('line\r\n')).toBe('line')
    expect(stripNewline('line\r')).toBe('line')
  })
})
