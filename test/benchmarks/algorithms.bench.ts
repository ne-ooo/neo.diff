/**
 * Performance benchmarks comparing different algorithms
 *
 * Myers, Patience, Histogram, and LCS for representative use cases.
 */

import { bench, describe } from 'vitest'
import { diffLines } from '../../src/index.js'

// Test data
const smallText = Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join('\n')
const smallTextModified = Array.from({ length: 10 }, (_, i) =>
  i === 5 ? 'MODIFIED' : `line ${i + 1}`
).join('\n')

const mediumText = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join('\n')
const mediumTextModified = Array.from({ length: 100 }, (_, i) =>
  i % 10 === 0 ? 'MODIFIED' : `line ${i + 1}`
).join('\n')

const largeText = Array.from({ length: 1000 }, (_, i) => `line ${i + 1}`).join('\n')
const largeTextModified = Array.from({ length: 1000 }, (_, i) =>
  i % 50 === 0 ? 'MODIFIED' : `line ${i + 1}`
).join('\n')

// Code with moved blocks (where Patience excels)
const codeWithMoves = `import A from 'a'
import B from 'b'

function test() {
  return 42
}

export { test }`

const codeWithMovesReordered = `function test() {
  return 42
}

import A from 'a'
import B from 'b'

export { test }`

describe('Algorithm comparison - Small text (10 lines)', () => {
  bench('Myers algorithm', () => {
    diffLines(smallText, smallTextModified)
  })

  bench('Patience algorithm', () => {
    diffLines(smallText, smallTextModified, { algorithm: 'patience' })
  })

  bench('Histogram algorithm', () => {
    diffLines(smallText, smallTextModified, { algorithm: 'histogram' })
  })

  bench('LCS algorithm', () => {
    diffLines(smallText, smallTextModified, { algorithm: 'lcs' })
  })
})

describe('Algorithm comparison - Medium text (100 lines)', () => {
  bench('Myers algorithm', () => {
    diffLines(mediumText, mediumTextModified)
  })

  bench('Patience algorithm', () => {
    diffLines(mediumText, mediumTextModified, { algorithm: 'patience' })
  })

  bench('Histogram algorithm', () => {
    diffLines(mediumText, mediumTextModified, { algorithm: 'histogram' })
  })

  bench('LCS algorithm', () => {
    diffLines(mediumText, mediumTextModified, { algorithm: 'lcs' })
  })
})

describe('Algorithm comparison - Large text (1000 lines)', () => {
  bench('Myers algorithm', () => {
    diffLines(largeText, largeTextModified)
  })

  bench('Patience algorithm', () => {
    diffLines(largeText, largeTextModified, { algorithm: 'patience' })
  })

  bench('Histogram algorithm', () => {
    diffLines(largeText, largeTextModified, { algorithm: 'histogram' })
  })

  bench('LCS algorithm', () => {
    diffLines(largeText, largeTextModified, { algorithm: 'lcs' })
  })
})

describe('Algorithm comparison - Code with moved blocks', () => {
  bench('Myers algorithm', () => {
    diffLines(codeWithMoves, codeWithMovesReordered)
  })

  bench('Patience algorithm', () => {
    diffLines(codeWithMoves, codeWithMovesReordered, { algorithm: 'patience' })
  })

  bench('Histogram algorithm', () => {
    diffLines(codeWithMoves, codeWithMovesReordered, { algorithm: 'histogram' })
  })

  bench('LCS algorithm', () => {
    diffLines(codeWithMoves, codeWithMovesReordered, { algorithm: 'lcs' })
  })
})

describe('Identical text (shared-prefix case)', () => {
  const identical = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n')

  bench('Myers - identical text', () => {
    diffLines(identical, identical)
  })

  bench('Patience - identical text', () => {
    diffLines(identical, identical, { algorithm: 'patience' })
  })

  bench('Histogram - identical text', () => {
    diffLines(identical, identical, { algorithm: 'histogram' })
  })

  bench('LCS - identical text', () => {
    diffLines(identical, identical, { algorithm: 'lcs' })
  })
})

describe('Completely different text (high edit distance)', () => {
  const text1 = Array.from({ length: 100 }, (_, i) => `old ${i}`).join('\n')
  const text2 = Array.from({ length: 100 }, (_, i) => `new ${i}`).join('\n')

  bench('Myers - completely different', () => {
    diffLines(text1, text2)
  })

  bench('Patience - completely different', () => {
    diffLines(text1, text2, { algorithm: 'patience' })
  })

  bench('Histogram - completely different', () => {
    diffLines(text1, text2, { algorithm: 'histogram' })
  })

  bench('LCS - completely different', () => {
    diffLines(text1, text2, { algorithm: 'lcs' })
  })
})
