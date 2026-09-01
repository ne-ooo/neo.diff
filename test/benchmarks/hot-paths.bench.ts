/** Regression benchmarks for previously pathological hot paths. */

import { bench, describe } from 'vitest'
import {
  applyChanges,
  applyPatch,
  backtrackLCS,
  computeLCS,
  createTwoFilesPatch,
  diffLines,
  diffObjects,
  editDistance,
  parsePatch,
  patienceDiff,
  tokenizeLines,
  tokenizeSentences,
} from '../../src/index.js'

describe('Patch hot paths', () => {
  const oldLines = Array.from({ length: 100_000 }, (_, index) => `line-${index}`)
  const newLines = oldLines.map((line, index) =>
    index % 10 === 0 ? `${line}-changed` : line
  )
  const oldText = oldLines.join('\n')
  const newText = newLines.join('\n')
  const parsedPatch = parsePatch(
    createTwoFilesPatch(oldText, newText, 'old', 'new', undefined, undefined, {
      context: 1,
    }),
    { strict: true }
  )[0]!

  bench('generate 10k sparse hunks across 100k lines', () => {
    createTwoFilesPatch(oldText, newText, 'old', 'new', undefined, undefined, {
      context: 1,
    })
  })

  bench('apply 10k sparse hunks across 100k lines', () => {
    applyPatch(oldText, parsedPatch)
  })
})

describe('Common utility hot paths', () => {
  const sequence = Array.from({ length: 800 }, (_, index) => `value-${index}`)
  const matrix = computeLCS(sequence, sequence)

  bench('backtrack 800 LCS matches', () => {
    backtrackLCS(matrix, sequence, sequence)
  })

  bench('edit distance with one million compared cells', () => {
    editDistance('a'.repeat(1_000), 'b'.repeat(1_000))
  })
})

describe('Normalized text and tokenizer hot paths', () => {
  const upper = Array.from({ length: 4_000 }, (_, index) => `VALUE-${index}`).join(
    '\n'
  )
  const lower = upper.toLowerCase()
  const identityValues = Array.from({ length: 4_000 }, (_, index) => index)
  const largeIdentityValues = Array.from(
    { length: 100_000 },
    (_, index) => index
  )
  const longToken = 'x'.repeat(1_000_000)

  bench('patience diff with cached case normalization', () => {
    diffLines(upper, lower, { algorithm: 'patience', ignoreCase: true })
  })

  bench('patience diff with a keyless custom comparator', () => {
    patienceDiff(identityValues, identityValues, (left, right) => left === right)
  })

  bench('build one 100k-element Patience match run', () => {
    patienceDiff(largeIdentityValues, largeIdentityValues)
  })

  bench('tokenize a 1MB delimiter-free line', () => {
    tokenizeLines(longToken)
  })

  bench('tokenize a 1MB delimiter-free sentence', () => {
    tokenizeSentences(longToken)
  })
})

describe('Structured apply hot paths', () => {
  const base = Array.from({ length: 20_000 }, (_, index) => index)
  const target = [
    ...Array.from({ length: 2_000 }, (_, index) => -index),
    ...base,
  ]
  const source = { items: base }
  const changes = diffObjects(source, { items: target })

  bench('apply 2k contiguous array insertions', () => {
    applyChanges(source, changes)
  })

  const dense = Array.from({ length: 200_000 }, (_, index) => index)
  const denseObject = { items: dense }
  const denseTarget = { items: [...dense, -1] }
  const typedObject = { items: new Uint8Array(800_000) }
  const sparseOld = Array<unknown>(800_000)
  const sparseNew = Array<unknown>(800_000)
  sparseOld[799_999] = 1
  sparseNew[799_999] = 2
  const equalObjectTreeOld = {
    items: Array.from({ length: 160_000 }, (_, index) => ({ value: index })),
  }
  const equalObjectTreeNew = {
    items: Array.from({ length: 160_000 }, (_, index) => ({ value: index })),
  }

  bench('clone an unchanged 200k-element dense array', () => {
    applyChanges(denseObject, [])
  })

  bench('clone an unchanged 800k-byte typed array', () => {
    applyChanges(typedObject, [])
  })

  bench('diff a dense 200k-element primitive array', () => {
    diffObjects(denseObject, denseTarget)
  })

  bench('diff sparse 800k-slot arrays with one changed value', () => {
    diffObjects({ items: sparseOld }, { items: sparseNew })
  })

  bench('diff 160k equal object-tree leaves', () => {
    diffObjects(equalObjectTreeOld, equalObjectTreeNew)
  })
})
