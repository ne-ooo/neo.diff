import { describe, expect, it } from 'vitest'
import { histogramDiff } from '../../src/core/histogram.js'
import { lcsDiff } from '../../src/core/lcs.js'

function reconstructOld(changes: ReturnType<typeof lcsDiff>): string {
  return changes
    .filter((change) => !change.added)
    .map((change) => change.value)
    .join('')
}

function reconstructNew(changes: ReturnType<typeof lcsDiff>): string {
  return changes
    .filter((change) => !change.removed)
    .map((change) => change.value)
    .join('')
}

describe('lcsDiff', () => {
  it('returns a minimal edit script and reconstructs both sequences', () => {
    const result = lcsDiff([...('ABCABBA')], [...('CBABAC')])
    const editCount = result
      .filter((change) => change.added || change.removed)
      .reduce((total, change) => total + (change.count ?? 0), 0)

    expect(reconstructOld(result)).toBe('ABCABBA')
    expect(reconstructNew(result)).toBe('CBABAC')
    expect(editCount).toBe(5)
  })

  it('enforces timeout and matrix safety limits', () => {
    expect(() => lcsDiff(['a'], ['b'], undefined, { timeout: 0 })).toThrow(
      'Diff computation exceeded timeout of 0ms'
    )
    expect(() => lcsDiff(new Array(4000), new Array(4000))).toThrow(
      'LCS matrix exceeds safety limit'
    )
  })
})

describe('histogramDiff', () => {
  it('uses low-frequency anchors and reconstructs both sequences', () => {
    const oldValue = ['repeat', 'anchor', 'old', 'repeat']
    const newValue = ['repeat', 'anchor', 'new', 'repeat']
    const result = histogramDiff(oldValue, newValue)

    expect(reconstructOld(result)).toBe(oldValue.join(''))
    expect(reconstructNew(result)).toBe(newValue.join(''))
    expect(
      result.some(
        (change) =>
          !change.added && !change.removed && change.value.includes('anchor')
      )
    ).toBe(true)
  })

  it('validates histogram options and timeout', () => {
    expect(() => histogramDiff(['a'], ['b'], undefined, { maxFrequency: 0 })).toThrow(
      'Histogram maxFrequency must be a positive safe integer'
    )
    expect(() => histogramDiff(['a'], ['b'], undefined, { timeout: 0 })).toThrow(
      'Diff computation exceeded timeout of 0ms'
    )
  })
})
