/**
 * Tests for Myers diff algorithm
 */

import { describe, it, expect, vi } from 'vitest'
import {
  DiffTimeoutError,
  myersDiff,
  myersDiffEdits,
  myersDiffString,
} from '../../src/core/myers.js'
import { histogramDiff } from '../../src/core/histogram.js'
import { lcsDiff } from '../../src/core/lcs.js'
import { patienceDiff } from '../../src/core/patience.js'
import { buildChangesFromMatches } from '../../src/core/common.js'
import { diffChars } from '../../src/text/character.js'

describe('myersDiff', () => {
  describe('Edge cases', () => {
    it('should handle empty sequences', () => {
      const result = myersDiff([], [])
      expect(result).toEqual([])
    })

    it('should handle empty old sequence', () => {
      const result = myersDiff([], ['a', 'b', 'c'])
      expect(result).toEqual([
        {
          value: 'abc',
          added: true,
          count: 3,
        },
      ])
    })

    it('should handle empty new sequence', () => {
      const result = myersDiff(['a', 'b', 'c'], [])
      expect(result).toEqual([
        {
          value: 'abc',
          removed: true,
          count: 3,
        },
      ])
    })

    it('should handle identical sequences', () => {
      const result = myersDiff(['a', 'b', 'c'], ['a', 'b', 'c'])
      expect(result).toEqual([
        {
          value: 'abc',
          count: 3,
        },
      ])
    })

    it('should enforce a zero-millisecond computation timeout', () => {
      expect(() =>
        myersDiff(['a'], ['b'], undefined, { timeout: 0 })
      ).toThrow(DiffTimeoutError)
    })

    it('should reject invalid timeout values', () => {
      expect(() =>
        myersDiff(['a'], ['b'], undefined, { timeout: -1 })
      ).toThrow('Diff timeout must be a non-negative number or Infinity')
    })
  })

  describe('Simple changes', () => {
    it('should detect single insertion', () => {
      const result = myersDiff(['a', 'b'], ['a', 'b', 'c'])
      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({ value: 'ab', count: 2 })
      expect(result[1]).toEqual({ value: 'c', added: true, count: 1 })
    })

    it('should detect single deletion', () => {
      const result = myersDiff(['a', 'b', 'c'], ['a', 'b'])
      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({ value: 'ab', count: 2 })
      expect(result[1]).toEqual({ value: 'c', removed: true, count: 1 })
    })

    it('should detect single substitution', () => {
      const result = myersDiff(['a', 'b', 'c'], ['a', 'd', 'c'])
      expect(result).toHaveLength(4)
      expect(result[0]).toEqual({ value: 'a', count: 1 })
      expect(result[1]).toEqual({ value: 'b', removed: true, count: 1 })
      expect(result[2]).toEqual({ value: 'd', added: true, count: 1 })
      expect(result[3]).toEqual({ value: 'c', count: 1 })
    })
  })

  describe('Complex changes', () => {
    it('should handle multiple insertions and deletions', () => {
      const result = myersDiff(['a', 'b', 'c', 'd'], ['a', 'x', 'c', 'y'])
      expect(result).toHaveLength(6)
      expect(result[0]).toEqual({ value: 'a', count: 1 })
      expect(result[1]).toEqual({ value: 'b', removed: true, count: 1 })
      expect(result[2]).toEqual({ value: 'x', added: true, count: 1 })
      expect(result[3]).toEqual({ value: 'c', count: 1 })
      expect(result[4]).toEqual({ value: 'd', removed: true, count: 1 })
      expect(result[5]).toEqual({ value: 'y', added: true, count: 1 })
    })

    it('should handle reordering', () => {
      const result = myersDiff(['a', 'b', 'c'], ['c', 'b', 'a'])
      // Order changes result in delete + insert pairs
      expect(result.some(c => c.removed)).toBe(true)
      expect(result.some(c => c.added)).toBe(true)
    })

    it('should handle complete replacement', () => {
      const result = myersDiff(['a', 'b', 'c'], ['x', 'y', 'z'])
      expect(result).toHaveLength(2)
      expect(result[0]).toEqual({ value: 'abc', removed: true, count: 3 })
      expect(result[1]).toEqual({ value: 'xyz', added: true, count: 3 })
    })
  })

  describe('Custom equality function', () => {
    it('should use custom equality function', () => {
      const equals = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
      const result = myersDiff(['a', 'B', 'c'], ['A', 'b', 'C'], equals)
      expect(result).toEqual([
        {
          value: 'aBc',
          count: 3,
        },
      ])
    })

    it('should work with objects using custom equality', () => {
      interface Item {
        id: number
        name: string
      }

      const equals = (a: Item, b: Item) => a.id === b.id

      const result = myersDiff(
        [
          { id: 1, name: 'old' },
          { id: 2, name: 'same' },
        ],
        [
          { id: 1, name: 'new' },
          { id: 2, name: 'same' },
        ],
        equals
      )

      // Should treat items with same ID as equal
      expect(result).toHaveLength(1)
      expect(result[0]?.count).toBe(2)
    })
  })

  describe('Real-world examples', () => {
    it('should diff code lines', () => {
      const oldCode = ['function foo() {', '  return 1', '}']
      const newCode = ['function foo() {', '  return 2', '}']

      const result = myersDiff(oldCode, newCode)
      expect(result).toHaveLength(4)
      expect(result[0]).toEqual({ value: 'function foo() {', count: 1 })
      expect(result[1]).toEqual({ value: '  return 1', removed: true, count: 1 })
      expect(result[2]).toEqual({ value: '  return 2', added: true, count: 1 })
      expect(result[3]).toEqual({ value: '}', count: 1 })
    })

    it('should diff file changes', () => {
      const oldLines = [
        'line 1',
        'line 2',
        'line 3',
        'line 4',
      ]
      const newLines = [
        'line 1',
        'line 2 modified',
        'line 3',
        'line 4',
      ]

      const result = myersDiff(oldLines, newLines)
      expect(result.some(c => c.removed)).toBe(true)
      expect(result.some(c => c.added)).toBe(true)
    })
  })
})

describe('myersDiffString', () => {
  it('should diff single characters', () => {
    const result = myersDiffString('abc', 'adc')
    expect(result).toHaveLength(4)
    expect(result[0]).toEqual({ value: 'a', count: 1 })
    expect(result[1]).toEqual({ value: 'b', removed: true, count: 1 })
    expect(result[2]).toEqual({ value: 'd', added: true, count: 1 })
    expect(result[3]).toEqual({ value: 'c', count: 1 })
  })

  it('should handle empty strings', () => {
    expect(myersDiffString('', '')).toEqual([])
    expect(myersDiffString('', 'abc')).toEqual([
      { value: 'abc', added: true, count: 3 },
    ])
    expect(myersDiffString('abc', '')).toEqual([
      { value: 'abc', removed: true, count: 3 },
    ])
  })

  it('should handle identical strings', () => {
    const result = myersDiffString('hello', 'hello')
    expect(result).toEqual([
      { value: 'hello', count: 5 },
    ])
  })

  it('should handle complete difference', () => {
    const result = myersDiffString('abc', 'xyz')
    expect(result).toHaveLength(2)
    expect(result[0]).toEqual({ value: 'abc', removed: true, count: 3 })
    expect(result[1]).toEqual({ value: 'xyz', added: true, count: 3 })
  })

  it('should handle long strings', () => {
    const oldStr = 'The quick brown fox jumps over the lazy dog'
    const newStr = 'The quick red fox jumps over the sleepy dog'

    const result = myersDiffString(oldStr, newStr)
    // The diff operates on individual characters, so words won't be in single changes
    // Instead, check that we have both additions and removals
    expect(result.some(c => c.removed)).toBe(true)
    expect(result.some(c => c.added)).toBe(true)
    // Check that some parts are kept (like common characters)
    expect(result.some(c => !c.added && !c.removed)).toBe(true)
  })

  it('should preserve reconstruction and minimality across randomized inputs', () => {
    let seed = 123456789
    const random = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 0x100000000
    }
    const alphabet = ['a', 'b', 'c']

    for (let iteration = 0; iteration < 1000; iteration++) {
      const oldValue = Array.from(
        { length: Math.floor(random() * 9) },
        () => alphabet[Math.floor(random() * alphabet.length)]!
      ).join('')
      const newValue = Array.from(
        { length: Math.floor(random() * 9) },
        () => alphabet[Math.floor(random() * alphabet.length)]!
      ).join('')
      const changes = myersDiffString(oldValue, newValue)
      const reconstructedOld = changes
        .filter((change) => !change.added)
        .map((change) => change.value)
        .join('')
      const reconstructedNew = changes
        .filter((change) => !change.removed)
        .map((change) => change.value)
        .join('')
      const editCount = changes
        .filter((change) => change.added || change.removed)
        .reduce((total, change) => total + (change.count ?? 0), 0)

      expect(reconstructedOld).toBe(oldValue)
      expect(reconstructedNew).toBe(newValue)
      expect(editCount).toBe(minimumInsertDeleteDistance(oldValue, newValue))
    }
  })

  it('handles interned large sequences, NaN inequality, surrogates, and re-entrant custom comparators', () => {
    // Large sequence >= 128 elements triggering integer-ID interning
    const oldLarge = Array.from({ length: 160 }, (_, i) => (i === 80 ? NaN : `item-${i}`))
    const newLarge = Array.from({ length: 160 }, (_, i) =>
      i === 80 ? NaN : i % 20 === 0 ? `changed-${i}` : `item-${i}`
    )
    const largeDiff = myersDiff(oldLarge, newLarge)
    // NaN !== NaN under strict ===, so index 80 must be removed and added
    expect(largeDiff.some((c) => c.removed && c.value.includes('NaN'))).toBe(true)
    expect(largeDiff.some((c) => c.added && c.value.includes('NaN'))).toBe(true)

    // Surrogate pairs in myersDiffString fall back to code-point diffing
    const emojiDiff = myersDiffString('a😀b', 'a😎b')
    expect(emojiDiff).toEqual([
      { value: 'a', count: 1 },
      { value: '😀', removed: true, count: 1 },
      { value: '😎', added: true, count: 1 },
      { value: 'b', count: 1 },
    ])

    // Re-entrant custom comparator does not corrupt shared scratch buffers
    const reentrant = myersDiff(['ab', 'cd', 'ef'], ['ab', 'xy', 'ef'], (a, b) => {
      const inner = myersDiffString(a, b)
      return inner.every((c) => !c.added && !c.removed)
    })
    expect(reentrant).toEqual([
      { value: 'ab', count: 1 },
      { value: 'cd', removed: true, count: 1 },
      { value: 'xy', added: true, count: 1 },
      { value: 'ef', count: 1 },
    ])

    // Count-only edit script helper
    expect(myersDiffEdits(['a', 'b', 'c'], ['a', 'd', 'c'])).toEqual([
      { value: '', count: 1 },
      { value: '', removed: true, count: 1 },
      { value: '', added: true, count: 1 },
      { value: '', count: 1 },
    ])

    // Histogram multi-anchor reordering, custom key caching, and validation
    let keyCalls = 0
    const histOld = ['h', 'a', 'b', 'mid1', 'c', 'd', 'tail']
    const histNew = ['h', 'c', 'd', 'mid2', 'a', 'b', 'tail']
    const histRes = histogramDiff(
      histOld,
      histNew,
      (a, b) => a.toLowerCase() === b.toLowerCase(),
      {
        key: (s) => {
          keyCalls++
          return s.toLowerCase()
        },
      }
    )
    expect(histRes.filter((c) => !c.added).map((c) => c.value).join('')).toBe(histOld.join(''))
    expect(histRes.filter((c) => !c.removed).map((c) => c.value).join('')).toBe(histNew.join(''))
    // Only middle non-prefix/suffix elements are keyed, once per element
    expect(keyCalls).toBe(10)
    expect(() => histogramDiff(['a'], ['b'], undefined, { maxFrequency: 0 })).toThrow(RangeError)
  })

  it('enforces explicit timeouts deterministically across Myers, code-unit, and LCS paths', () => {
    let now = 1000
    const spy = vi.spyOn(Date, 'now').mockImplementation(() => now)
    try {
      // Disjoint custom comparator advances clock past timeout during bisect
      const oldArr = Array.from({ length: 40 }, (_, i) => `a${i}`)
      const newArr = Array.from({ length: 40 }, (_, i) => `b${i}`)
      expect(() =>
        myersDiff(
          oldArr,
          newArr,
          (a, b) => {
            now += 1
            return a === b
          },
          { timeout: 10 }
        )
      ).toThrow(DiffTimeoutError)

      // Code-unit Myers enforces timeout at each distance step
      now = 1000
      let clockReads = 0
      spy.mockImplementation(() => {
        clockReads++
        return clockReads > 5 ? 1050 : 1000
      })
      expect(() =>
        myersDiffString('a'.repeat(50), 'b'.repeat(50), { timeout: 10 })
      ).toThrow(DiffTimeoutError)

      // LCS early-return path still enforces timeout after a slow prefix comparator
      now = 1000
      spy.mockImplementation(() => now)
      expect(() =>
        lcsDiff(
          ['a', 'b'],
          ['a', 'b'],
          (a, b) => {
            now += 20
            return a === b
          },
          { timeout: 10 }
        )
      ).toThrow(DiffTimeoutError)

      // Recursive range entry enforces timeout when comparator advances clock on match
      const slowMatch = (a: string, b: string) => {
        if (a === b) now += 20
        return a === b
      }
      now = 1000
      expect(() =>
        myersDiff(['a', 'b'], ['b', 'a'], slowMatch, { timeout: 10 })
      ).toThrow(DiffTimeoutError)
      now = 1000
      expect(() =>
        histogramDiff(['a', 'b'], ['b', 'c'], slowMatch, { timeout: 10 })
      ).toThrow(DiffTimeoutError)

      // Patience fallback and Histogram one-sided gaps enforce deadline after slow key()
      now = 1000
      expect(() =>
        patienceDiff(['a', 'a'], ['b', 'b'], undefined, {
          timeout: 10,
          key: (v) => {
            now += 20
            return v
          },
        })
      ).toThrow(DiffTimeoutError)
      now = 1000
      expect(() =>
        histogramDiff(['a', 'c'], ['b', 'a', 'd'], undefined, {
          timeout: 10,
          key: (v) => {
            now += 20
            return v
          },
        })
      ).toThrow(DiffTimeoutError)

      // Interned Myers (128+ elements) enforces forced recursive entry deadline
      now = 1000
      const internedOld: unknown[] = Array.from({ length: 64 }, (_, i) =>
        i === 0
          ? {
              toString() {
                now += 20
                return 'o0'
              },
            }
          : `o${i}`
      )
      const internedNew: unknown[] = Array.from({ length: 64 }, (_, i) => `n${i}`)
      expect(() => myersDiff(internedOld, internedNew, undefined, { timeout: 10 })).toThrow(
        DiffTimeoutError
      )

      // Default 5000ms timeout is enforced even on small (<256) strict-equality arrays
      now = 1000
      const defaultSlowOld: unknown[] = Array.from({ length: 64 }, (_, i) =>
        i === 0
          ? {
              toString() {
                now += 6000
                return 'o0'
              },
            }
          : `o${i}`
      )
      const defaultSlowNew: unknown[] = Array.from({ length: 64 }, (_, i) => `n${i}`)
      expect(() => myersDiff(defaultSlowOld, defaultSlowNew)).toThrow(DiffTimeoutError)

      // Default 5000ms timeout is enforced on 32-element getter arrays, shared-suffix arrays,
      // and Patience/Histogram after a slow anchor conversion before a two-sided gap
      now = 1000
      const getter32Old = Array.from({ length: 32 }, (_, i) => `a${i}`)
      const getter32New = Array.from({ length: 32 }, (_, i) => `b${i}`)
      Object.defineProperty(getter32Old, 0, {
        enumerable: true,
        get() {
          now += 6000
          return 'a0'
        },
      })
      expect(() => myersDiff(getter32Old, getter32New)).toThrow(DiffTimeoutError)

      now = 1000
      const shared64Old = ['x', ...Array.from({ length: 63 }, (_, i) => `s${i}`)]
      const shared64New = ['y', ...Array.from({ length: 63 }, (_, i) => `s${i}`)]
      Object.defineProperty(shared64Old, 0, {
        enumerable: true,
        get() {
          now += 6000
          return 'x'
        },
      })
      expect(() => myersDiff(shared64Old, shared64New)).toThrow(DiffTimeoutError)

      for (const algo of [patienceDiff, histogramDiff]) {
        now = 1000
        const slowAnchorBeforeGap = {
          toString() {
            now += 6000
            return 'anchor'
          },
        }
        expect(() =>
          algo(['p', slowAnchorBeforeGap, 'x'], ['q', slowAnchorBeforeGap, 'y'])
        ).toThrow(DiffTimeoutError)
      }

      // Cumulative deadline accounting across prefix + suffix trimming (600 + 600 > 1024)
      for (const opts of [undefined, { timeout: 5000 }]) {
        now = 1000
        const prefix = Array.from({ length: 600 }, (_, i) => `p${i}`)
        const suffix = Array.from({ length: 600 }, (_, i) => `s${i}`)
        const cumOld = [...prefix, ...suffix]
        const cumNew = [...prefix, 'INS', ...suffix]
        Object.defineProperty(cumOld, 0, {
          enumerable: true,
          get() {
            now += 5001
            return 'p0'
          },
        })
        expect(() => myersDiff(cumOld, cumNew, undefined, opts)).toThrow(DiffTimeoutError)

        // Exact phase alignment with HEAD: getter at index 777 triggers on check 1024
        now = 1000
        const phaseOld = [...prefix, ...suffix]
        const phaseNew = [...prefix, 'INS', ...suffix]
        Object.defineProperty(phaseOld, 777, {
          enumerable: true,
          get() {
            now += 5001
            return 's177'
          },
        })
        expect(() => myersDiff(phaseOld, phaseNew, undefined, opts)).toThrow(DiffTimeoutError)
      }

      // Coalesced Patience anchor runs enforce explicit deadlines during stringification
      now = 1000
      const slowAnchor = {
        toString() {
          now += 20
          return 'a'
        },
      }
      expect(() =>
        patienceDiff([slowAnchor, 'b'], [slowAnchor, 'b'], undefined, { timeout: 10 })
      ).toThrow(DiffTimeoutError)
    } finally {
      spy.mockRestore()
    }
  })

  it('preserves sparse array hole semantics, getter read counts, mutating toString order, and fast-exit property order', () => {
    // Myers skips holes matching slice().map(String).join('')
    expect(myersDiff(Array(1), [])).toEqual([
      { value: '', removed: true, count: 1 },
    ])

    // Self-deleting getter returning undefined preserves 'undefined' (HasProperty before Get)
    const selfDeleting: unknown[] = [0]
    Object.defineProperty(selfDeleting, 0, {
      configurable: true,
      enumerable: true,
      get() {
        delete (selfDeleting as Record<number, unknown>)[0]
        return undefined
      },
    })
    expect(myersDiff(selfDeleting, [])).toEqual([
      { value: 'undefined', removed: true, count: 1 },
    ])

    // LCS middle, Patience anchors, and Histogram anchors match String(undefined)
    expect(lcsDiff([], Array(1))).toEqual([
      { value: 'undefined', added: true, count: 1 },
    ])
    expect(patienceDiff(Array(1), Array(1))).toEqual([
      { value: 'undefined', count: 1 },
    ])
    expect(patienceDiff(Array(2), Array(2))).toEqual([
      { value: '', count: 2 },
    ])
    expect(histogramDiff(['a', , 'c'], ['b', , 'd'])).toEqual([
      { value: 'a', removed: true, count: 1 },
      { value: 'b', added: true, count: 1 },
      { value: 'undefined', count: 1 },
      { value: 'c', removed: true, count: 1 },
      { value: 'd', added: true, count: 1 },
    ])

    // Single-read getter parity in sliceToString and Patience
    let getterReads = 0
    const getterArr: unknown[] = new Array(1)
    Object.defineProperty(getterArr, 0, {
      enumerable: true,
      get() {
        return ++getterReads
      },
    })
    expect(myersDiff(getterArr, [])).toEqual([
      { value: '1', removed: true, count: 1 },
    ])
    expect(getterReads).toBe(1)

    let patienceReads = 0
    const patienceGetter: unknown[] = new Array(1)
    Object.defineProperty(patienceGetter, 0, {
      enumerable: true,
      get() {
        return ++patienceReads
      },
    })
    expect(patienceDiff(patienceGetter, [1])).toEqual([{ value: '2', count: 1 }])
    expect(patienceReads).toBe(2)

    let keyedReads = 0
    const keyedGetter: unknown[] = new Array(1)
    Object.defineProperty(keyedGetter, 0, {
      enumerable: true,
      get() {
        return ++keyedReads
      },
    })
    expect(patienceDiff(keyedGetter, [2], undefined, { key: () => 0 })).toEqual([
      { value: '4', count: 1 },
    ])
    expect(keyedReads).toBe(4)

    // String-valued getter gaps remain isolated in Patience and Histogram
    let patGapReads = 0
    const patGapOld = ['x', 'anchor', 'c']
    Object.defineProperty(patGapOld, 0, {
      enumerable: true,
      get() {
        return 'x' + ++patGapReads
      },
    })
    expect(patienceDiff(patGapOld, ['B', 'anchor', 'd'])[0]).toEqual({
      value: 'x2',
      removed: true,
      count: 1,
    })

    let histGapReads = 0
    const histGapOld = ['x', 'anchor', 'c']
    Object.defineProperty(histGapOld, 0, {
      enumerable: true,
      get() {
        return 'x' + ++histGapReads
      },
    })
    expect(histogramDiff(histGapOld, ['B', 'anchor', 'd'])[0]).toEqual({
      value: 'x4',
      removed: true,
      count: 1,
    })

    // Patience reads live lengths when mutating toString() shrinks the array
    const shrinkEmpty: unknown[] = [
      {
        toString() {
          shrinkEmpty.length = 1
          return 'a'
        },
      },
      'b',
    ]
    expect(patienceDiff(shrinkEmpty, [])).toEqual([
      { value: 'a', removed: true, count: 1 },
    ])

    const shrinkAnchorObj = {
      toString() {
        shrinkAnchor.length = 1
        return 'a'
      },
    }
    const shrinkAnchor: unknown[] = [shrinkAnchorObj, 'b']
    expect(patienceDiff(shrinkAnchor, [shrinkAnchorObj])).toEqual([
      { value: 'a', count: 1 },
    ])

    // Changing getter on 64-element array reconstructs target accurately (no stale interned id)
    const changingOld = Array(64).fill('a')
    const changingNew = Array(64).fill('b')
    let changingReads = 0
    Object.defineProperty(changingOld, 1, {
      enumerable: true,
      get() {
        return ++changingReads === 1 ? 'b' : 'a'
      },
    })
    const changingDiff = myersDiff(changingOld, changingNew)
    const reconstructedTarget = changingDiff
      .filter((c) => !c.removed)
      .map((c) => c.value)
      .join('')
    expect(reconstructedTarget).toBe('b'.repeat(64))

    // Patience no-anchor fallback reads live length after key() shrinks array
    const shrinkFallback = ['a', 'b']
    expect(
      patienceDiff(shrinkFallback, ['z'], undefined, {
        key: (v) => {
          shrinkFallback.length = 1
          return v
        },
      })
    ).toEqual([
      { value: 'a', removed: true, count: 1 },
      { value: 'z', added: true, count: 1 },
    ])

    // Histogram re-reads live length after prefix toString() shrinks array
    const histShrinkObj = {
      toString() {
        histShrink.length = 1
        return 'a'
      },
    }
    const histShrink: unknown[] = [histShrinkObj, 'b']
    expect(histogramDiff(histShrink, [histShrinkObj])).toEqual([
      { value: 'a', count: 1 },
    ])

    // Histogram reads live lengths during suffix comparison and handles prefix emptying array with key
    const appendTarget = ['z', 'x']
    const appendSource = ['a', 'b']
    Object.defineProperty(appendSource, 1, {
      enumerable: true,
      get() {
        if (appendTarget.length === 2) appendTarget.push('y')
        return 'b'
      },
    })
    const appendedDiff = histogramDiff(appendSource, appendTarget)
    expect(appendedDiff.filter((c) => !c.removed).map((c) => c.value).join('')).toBe('zxy')

    const emptyOldObj = {
      toString() {
        emptyOld.length = 0
        return 'x'
      },
    }
    const emptyOld: unknown[] = [emptyOldObj, 'y']
    expect(
      histogramDiff(emptyOld, [emptyOldObj, 'z'], undefined, { key: (v) => v })
    ).toEqual([
      { value: 'x', count: 1 },
      { value: 'z', added: true, count: 1 },
    ])

    // Histogram reads live lengths during prefix comparison when a getter shrinks the array
    const histPrefixShrink = ['a', 'b']
    Object.defineProperty(histPrefixShrink, 0, {
      enumerable: true,
      get() {
        histPrefixShrink.length = 1
        return 'a'
      },
    })
    expect(
      histogramDiff(histPrefixShrink, ['a', 'b'], (a, b) => a.toUpperCase() === b.toUpperCase())
    ).toEqual([
      { value: 'a', count: 1 },
      { value: 'b', added: true, count: 1 },
    ])

    // Mutating toString sees snapshotted slice values in Myers, LCS, Patience, Histogram, and buildChangesFromMatches
    const mutating: unknown[] = [
      {
        toString() {
          mutating[1] = 'changed'
          return 'a'
        },
      },
      'b',
    ]
    expect(myersDiff(mutating, [])).toEqual([
      { value: 'ab', removed: true, count: 2 },
    ])

    const lcsMutating: unknown[] = [
      {
        toString() {
          lcsMutating[1] = 'z'
          return 'x'
        },
      },
      'y',
    ]
    expect(lcsDiff(lcsMutating, [lcsMutating[0]])).toEqual([
      { value: 'x', count: 1 },
      { value: 'y', removed: true, count: 1 },
    ])

    // Patience empty-side conversion evaluates map(String) sequentially
    const patienceEmpty: unknown[] = [
      {
        toString() {
          patienceEmpty[1] = 'z'
          return 'x'
        },
      },
      'y',
    ]
    expect(patienceDiff(patienceEmpty, [])).toEqual([
      { value: 'xz', removed: true, count: 2 },
    ])

    // Patience and Histogram isolate two-sided gap slices from mutating toString()
    for (const algo of [patienceDiff, histogramDiff]) {
      const b = ['B', 'anchor', 'd']
      const a: unknown[] = [
        {
          toString() {
            b[0] = 'C'
            return 'x'
          },
        },
        'anchor',
        'c',
      ]
      expect(algo(a, b)).toEqual([
        { value: 'x', removed: true, count: 1 },
        { value: 'B', added: true, count: 1 },
        { value: 'anchor', count: 1 },
        { value: 'c', removed: true, count: 1 },
        { value: 'd', added: true, count: 1 },
      ])
    }

    const shrinking: unknown[] = [
      {
        toString() {
          shrinking.length = 0
          return 'a'
        },
      },
      'b',
    ]
    expect(buildChangesFromMatches(shrinking, [], [])).toEqual([
      { value: 'ab', added: undefined, removed: true, count: 2 },
    ])

    // Fast-exit property key order matches standard append order (empty string + diffChars)
    expect(Object.keys(myersDiffString('abc', '')[0]!)).toEqual([
      'value',
      'count',
      'removed',
    ])
    expect(Object.keys(myersDiffString('', 'abc')[0]!)).toEqual([
      'value',
      'count',
      'added',
    ])
    expect(Object.keys(diffChars('ab', 'a')[1]!)).toEqual([
      'value',
      'count',
      'removed',
    ])
    expect(Object.keys(diffChars('a', 'ab')[1]!)).toEqual([
      'value',
      'count',
      'added',
    ])
  })
})

function minimumInsertDeleteDistance(oldValue: string, newValue: string): number {
  const previous = new Array<number>(newValue.length + 1).fill(0)
  const current = new Array<number>(newValue.length + 1).fill(0)

  for (let oldIndex = 1; oldIndex <= oldValue.length; oldIndex++) {
    for (let newIndex = 1; newIndex <= newValue.length; newIndex++) {
      current[newIndex] =
        oldValue[oldIndex - 1] === newValue[newIndex - 1]
          ? previous[newIndex - 1]! + 1
          : Math.max(previous[newIndex]!, current[newIndex - 1]!)
    }
    for (let index = 0; index <= newValue.length; index++) {
      previous[index] = current[index]!
      current[index] = 0
    }
  }

  const lcsLength = previous[newValue.length]!
  return oldValue.length + newValue.length - 2 * lcsLength
}
