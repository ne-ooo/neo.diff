/**
 * Tests for text diffing functions
 */

import { describe, it, expect } from 'vitest'
import {
  diffLines,
  diffLinesPatiently,
  diffLinesHistogram,
  diffWords,
  diffChars,
  diffSentences,
  tokenizeLines,
  tokenizeWords,
  tokenizeSentences,
} from '../../src/text/index.js'

describe('diffLines', () => {
  it('should diff identical text', () => {
    const result = diffLines('line 1\nline 2', 'line 1\nline 2')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'line 1\nline 2', count: 2 })
  })

  it('should diff single line change', () => {
    const result = diffLines('line 1\nline 2', 'line 1\nline 3')
    expect(result).toHaveLength(3)
    expect(result[0]).toEqual({ value: 'line 1\n', count: 1 })
    expect(result[1]).toEqual({ value: 'line 2', removed: true, count: 1 })
    expect(result[2]).toEqual({ value: 'line 3', added: true, count: 1 })
  })

  it('should diff added lines', () => {
    const result = diffLines('line 1', 'line 1\nline 2')
    expect(result.length).toBeGreaterThan(0)
    expect(result.some((c) => c.added)).toBe(true)
    // Verify the added content includes 'line 2'
    const addedContent = result.filter((c) => c.added).map((c) => c.value).join('')
    expect(addedContent).toContain('line 2')
  })

  it('should diff removed lines', () => {
    const result = diffLines('line 1\nline 2', 'line 1')
    expect(result.some((c) => c.removed)).toBe(true)
    // Verify the removed content includes 'line 2'
    const removedContent = result.filter((c) => c.removed).map((c) => c.value).join('')
    expect(removedContent).toContain('line 2')
  })

  it('should handle empty strings', () => {
    const result = diffLines('', '')
    expect(result).toEqual([])
  })

  it('should diff from empty', () => {
    const result = diffLines('', 'line 1')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'line 1', added: true, count: 1 })
  })

  it('should diff to empty', () => {
    const result = diffLines('line 1', '')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'line 1', removed: true, count: 1 })
  })

  it('should preserve line endings', () => {
    const result = diffLines('line 1\nline 2\n', 'line 1\nline 3\n')
    expect(result).toHaveLength(3)
    expect(result[0]).toEqual({ value: 'line 1\n', count: 1 })
    expect(result[1]).toEqual({ value: 'line 2\n', removed: true, count: 1 })
    expect(result[2]).toEqual({ value: 'line 3\n', added: true, count: 1 })
  })

  it('should handle Windows line endings (normalized by default)', () => {
    const result = diffLines('line 1\r\nline 2', 'line 1\r\nline 3')
    expect(result).toHaveLength(3)
    // Line endings are normalized to \n by default
    expect(result[0]!.value).toBe('line 1\n')
    expect(result[1]!.removed).toBe(true)
    expect(result[2]!.added).toBe(true)
  })

  it('should preserve Windows line endings when normalizeLineEndings is false', () => {
    const result = diffLines('line 1\r\nline 2', 'line 1\r\nline 3', {
      normalizeLineEndings: false,
    })
    expect(result).toHaveLength(3)
    expect(result[0]!.value).toBe('line 1\r\n')
    expect(result[1]!.removed).toBe(true)
    expect(result[2]!.added).toBe(true)
  })

  it('should support ignoreWhitespace option', () => {
    const result = diffLines('line 1  ', 'line 1', { ignoreWhitespace: true })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(1)
    expect(result[0]!.added).toBeUndefined()
    expect(result[0]!.removed).toBeUndefined()
  })

  it('should support ignoreCase option', () => {
    const result = diffLines('LINE 1', 'line 1', { ignoreCase: true })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(1)
    expect(result[0]!.added).toBeUndefined()
    expect(result[0]!.removed).toBeUndefined()
  })

  it('should support both ignoreWhitespace and ignoreCase', () => {
    const result = diffLines('  LINE 1  ', 'line 1', {
      ignoreWhitespace: true,
      ignoreCase: true,
    })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(1)
  })

  it('should diff multi-line changes', () => {
    const old = 'line 1\nline 2\nline 3'
    const newText = 'line 1\nmodified\nline 3'
    const result = diffLines(old, newText)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
    expect(result.some((c) => !c.added && !c.removed)).toBe(true)
  })

  it('should diff code blocks', () => {
    const old = 'function test() {\n  return 42\n}'
    const newText = 'function test() {\n  return 100\n}'
    const result = diffLines(old, newText)

    expect(result.some((c) => c.value.includes('function test()'))).toBe(true)
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
    expect(result.some((c) => c.value === '}')).toBe(true)
  })
})

describe('diffLinesPatiently', () => {
  it('should produce readable diffs for moved code', () => {
    const old = 'A\nB\nC'
    const newText = 'B\nC\nA'
    const result = diffLinesPatiently(old, newText)

    // Patience should handle moved sections better
    expect(result.length).toBeGreaterThan(0)
    expect(result.some((c) => c.added || c.removed)).toBe(true)
  })

  it('should fall back to Myers when no unique matches', () => {
    const old = 'line\nline\nline'
    const newText = 'line\nline\nline\nline'
    const result = diffLinesPatiently(old, newText)

    expect(result.length).toBeGreaterThan(0)
  })

  it('should handle empty strings', () => {
    const result = diffLinesPatiently('', '')
    expect(result).toEqual([])
  })

  it('should support options like diffLines', () => {
    const result = diffLinesPatiently('LINE 1', 'line 1', {
      ignoreCase: true,
    })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(1)
  })
})

describe('diffWords', () => {
  it('should diff identical text', () => {
    const result = diffWords('hello world', 'hello world')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'hello world', count: 3 })
  })

  it('should diff single word change', () => {
    const result = diffWords('hello world', 'hello there')
    expect(result.some((c) => c.value.includes('hello'))).toBe(true)
    expect(result.some((c) => c.removed && c.value.includes('world'))).toBe(true)
    expect(result.some((c) => c.added && c.value.includes('there'))).toBe(true)
  })

  it('should preserve whitespace', () => {
    const result = diffWords('hello  world', 'hello world')
    expect(result.some((c) => c.value.includes(' '))).toBe(true)
  })

  it('should handle punctuation', () => {
    const result = diffWords('hello, world!', 'hello world')
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should handle empty strings', () => {
    const result = diffWords('', '')
    expect(result).toEqual([])
  })

  it('should diff from empty', () => {
    const result = diffWords('', 'hello')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'hello', added: true, count: 1 })
  })

  it('should diff to empty', () => {
    const result = diffWords('hello', '')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'hello', removed: true, count: 1 })
  })

  it('should support ignoreCase option', () => {
    const result = diffWords('HELLO world', 'hello world', {
      ignoreCase: true,
    })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(3)
  })

  it('should handle multiple changes', () => {
    const old = 'the quick brown fox'
    const newText = 'the slow red fox'
    const result = diffWords(old, newText)

    expect(result.some((c) => c.value.includes('the'))).toBe(true)
    expect(result.some((c) => c.value.includes('fox'))).toBe(true)
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })
})

describe('diffChars', () => {
  it('should diff identical text', () => {
    const result = diffChars('abc', 'abc')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'abc', count: 3 })
  })

  it('should diff single character change', () => {
    const result = diffChars('abc', 'adc')
    expect(result).toHaveLength(4)
    expect(result[0]).toEqual({ value: 'a', count: 1 })
    expect(result[1]).toEqual({ value: 'b', removed: true, count: 1 })
    expect(result[2]).toEqual({ value: 'd', added: true, count: 1 })
    expect(result[3]).toEqual({ value: 'c', count: 1 })
  })

  it('should handle empty strings', () => {
    const result = diffChars('', '')
    expect(result).toEqual([])
  })

  it('should diff from empty', () => {
    const result = diffChars('', 'abc')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'abc', added: true, count: 3 })
  })

  it('should diff to empty', () => {
    const result = diffChars('abc', '')
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({ value: 'abc', removed: true, count: 3 })
  })

  it('should handle Unicode characters', () => {
    const result = diffChars('Hello 👋', 'Hello 👍')
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it.each(['myers', 'patience', 'histogram', 'lcs'] as const)(
    'should treat grapheme clusters consistently with %s',
    (algorithm) => {
      const result = diffChars('👍🏻', '👍🏽', { algorithm })

      expect(result).toContainEqual({
        value: '👍🏻',
        removed: true,
        count: 1,
      })
      expect(result).toContainEqual({
        value: '👍🏽',
        added: true,
        count: 1,
      })
    }
  )

  it('should support ignoreCase option', () => {
    const result = diffChars('ABC', 'abc', { ignoreCase: true })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(3)
  })

  it('should support ignoreWhitespace option', () => {
    const result = diffChars('a b c', 'abc', { ignoreWhitespace: true })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(3)
  })

  it('should handle inserted characters', () => {
    const result = diffChars('ac', 'abc')
    expect(result).toHaveLength(3)
    expect(result[0]).toEqual({ value: 'a', count: 1 })
    expect(result[1]).toEqual({ value: 'b', added: true, count: 1 })
    expect(result[2]).toEqual({ value: 'c', count: 1 })
  })

  it('should handle deleted characters', () => {
    const result = diffChars('abc', 'ac')
    expect(result).toHaveLength(3)
    expect(result[0]).toEqual({ value: 'a', count: 1 })
    expect(result[1]).toEqual({ value: 'b', removed: true, count: 1 })
    expect(result[2]).toEqual({ value: 'c', count: 1 })
  })
})

describe('diffSentences', () => {
  it('should diff identical text', () => {
    const text = 'Hello. How are you?'
    const result = diffSentences(text, text)
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(2)
  })

  it('should diff single sentence change', () => {
    const old = 'Hello. How are you?'
    const newText = 'Hello. How are you doing?'
    const result = diffSentences(old, newText)

    expect(result.length).toBeGreaterThan(1)
    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should handle multiple sentences', () => {
    const old = 'First. Second. Third.'
    const newText = 'First. Modified. Third.'
    const result = diffSentences(old, newText)

    expect(result.some((c) => c.removed)).toBe(true)
    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should handle empty strings', () => {
    const result = diffSentences('', '')
    expect(result).toEqual([])
  })

  it('should handle exclamation and question marks', () => {
    const old = 'Hello! How are you?'
    const newText = 'Hi! How are you doing?'
    const result = diffSentences(old, newText)

    expect(result.length).toBeGreaterThan(0)
  })

  it('should support ignoreCase option', () => {
    const result = diffSentences('HELLO.', 'hello.', { ignoreCase: true })
    expect(result).toHaveLength(1)
    expect(result[0]!.count).toBe(1)
  })

  it('should diff added sentences', () => {
    const old = 'First.'
    const newText = 'First. Second.'
    const result = diffSentences(old, newText)

    expect(result.some((c) => c.added)).toBe(true)
  })

  it('should diff removed sentences', () => {
    const old = 'First. Second.'
    const newText = 'First.'
    const result = diffSentences(old, newText)

    expect(result.some((c) => c.removed)).toBe(true)
  })
})

describe('diffLinesHistogram', () => {
  it('reconstructs both inputs using histogram anchors', () => {
    const oldText = 'start\ncommon\nold\nend'
    const newText = 'start\ncommon\nnew\nend'
    const result = diffLinesHistogram(oldText, newText)

    expect(result.filter((change) => !change.added).map((change) => change.value).join('')).toBe(oldText)
    expect(result.filter((change) => !change.removed).map((change) => change.value).join('')).toBe(newText)
    expect(result.some((change) => change.removed)).toBe(true)
    expect(result.some((change) => change.added)).toBe(true)
  })
})

describe('text algorithm options', () => {
  it.each(['histogram', 'lcs'] as const)(
    'applies comparison normalization with %s',
    (algorithm) => {
      const result = diffLines('  ALPHA  ', 'alpha', {
        algorithm,
        ignoreCase: true,
        ignoreWhitespace: true,
      })

      expect(result).toEqual([{ value: '  ALPHA  ', count: 1 }])
    }
  )

  it('uses an explicit LCS implementation', () => {
    const result = diffChars('ABCABBA', 'CBABAC', { algorithm: 'lcs' })
    const editCount = result
      .filter((change) => change.added || change.removed)
      .reduce((total, change) => total + (change.count ?? 0), 0)

    expect(result.filter((change) => !change.added).map((change) => change.value).join('')).toBe('ABCABBA')
    expect(result.filter((change) => !change.removed).map((change) => change.value).join('')).toBe('CBABAC')
    expect(editCount).toBe(5)
  })

  it.each([diffLines, diffWords, diffChars, diffSentences])(
    'rejects useWorker instead of silently ignoring it',
    (diff) => {
      expect(() => diff('old', 'new', { useWorker: true })).toThrow(
        'useWorker is not supported by synchronous diff APIs'
      )
    }
  )

  it('preserves exact counts and Unicode parity across fast paths', () => {
    // Identical CRLF / CR / LF line counts without line-ending normalization
    expect(diffLines('a\r\nb\rc\nd', 'a\r\nb\rc\nd', { normalizeLineEndings: false })).toEqual([
      { value: 'a\r\nb\rc\nd', count: 4 },
    ])
    expect(diffLines('', '')).toEqual([])

    // Unicode whitespace in diffWords triggers regex fallback cleanly
    const wordResult = diffWords('foo\u00a0bar', 'foo\u00a0baz')
    expect(wordResult).toEqual([
      { value: 'foo\u00a0', count: 2 },
      { value: 'bar', removed: true, count: 1 },
      { value: 'baz', added: true, count: 1 },
    ])

    // Combining marks and non-ASCII boundaries in diffChars fall back to grapheme clusters
    const combining = diffChars('ab', 'ab\u0301')
    expect(combining).toEqual([
      { value: 'a', count: 1 },
      { value: 'b', removed: true, count: 1 },
      { value: 'b\u0301', added: true, count: 1 },
    ])

    // Null/undefined runtime inputs return empty tokens without throwing
    expect(tokenizeLines(undefined as unknown as string)).toEqual([])
    expect(tokenizeLines(null as unknown as string)).toEqual([])
    expect(tokenizeWords(undefined as unknown as string)).toEqual([])
    expect(tokenizeWords(null as unknown as string)).toEqual([])
    expect(tokenizeSentences(undefined as unknown as string)).toEqual([])
    expect(tokenizeSentences(null as unknown as string)).toEqual([])
    expect(diffWords(undefined as unknown as string, 'a')).toEqual([
      { value: 'a', added: true, count: 1 },
    ])
    expect(diffSentences(undefined as unknown as string, 'a.')).toEqual([
      { value: 'a.', added: true, count: 1 },
    ])
    expect(
      diffLines(undefined as unknown as string, 'a', { normalizeLineEndings: false })
    ).toEqual([{ value: 'a', added: true, count: 1 }])
    expect(
      diffLines(undefined as unknown as string, undefined as unknown as string, {
        normalizeLineEndings: false,
      })
    ).toEqual([])
    expect(
      diffLines(null as unknown as string, null as unknown as string, {
        normalizeLineEndings: false,
      })
    ).toEqual([])

    // Large line diffs exercise interned Int32Array Myers path with accurate reconstruction
    const oldLargeLines = Array.from({ length: 160 }, (_, i) => `line-${i}\n`)
    const newLargeLines = [...oldLargeLines]
    newLargeLines[10] = 'changed-10\n'
    newLargeLines.splice(80, 3, 'inserted-a\n', 'inserted-b\n')
    newLargeLines[140] = 'changed-140\n'
    const oldLarge = oldLargeLines.join('')
    const newLarge = newLargeLines.join('')
    const largeDiff = diffLines(oldLarge, newLarge)
    expect(largeDiff.filter((c) => !c.added).map((c) => c.value).join('')).toBe(oldLarge)
    expect(largeDiff.filter((c) => !c.removed).map((c) => c.value).join('')).toBe(newLarge)

    // Disjoint large line diff exercises full interned bisect without shared anchors
    const disjointOld = Array.from({ length: 80 }, (_, i) => `old-${i}\n`).join('')
    const disjointNew = Array.from({ length: 80 }, (_, i) => `new-${i}\n`).join('')
    const disjointDiff = diffLines(disjointOld, disjointNew, { timeout: 5000 })
    expect(disjointDiff.filter((c) => !c.added).map((c) => c.value).join('')).toBe(disjointOld)
    expect(disjointDiff.filter((c) => !c.removed).map((c) => c.value).join('')).toBe(disjointNew)
  })
})
