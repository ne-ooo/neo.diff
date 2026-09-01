/**
 * @lpm.dev/neo.diff - Modern, tree-shakeable diff library
 *
 * Multiple algorithms, structured diffs, unified patches, and TypeScript types
 *
 * @example
 * ```typescript
 * import { diffLines } from '@lpm.dev/neo.diff'
 *
 * const diff = diffLines('old text\nline 2', 'new text\nline 2')
 * // => [
 * //   { value: 'old text\n', removed: true },
 * //   { value: 'new text\n', added: true },
 * //   { value: 'line 2', count: 1 }
 * // ]
 * ```
 */

// Core algorithm exports
export { myersDiff, myersDiffString, DiffTimeoutError } from './core/myers.js'
export type { MyersDiffOptions } from './core/myers.js'
export { patienceDiff, patienceDiffString } from './core/patience.js'
export type { PatienceDiffOptions } from './core/patience.js'
export { histogramDiff } from './core/histogram.js'
export type { HistogramDiffOptions } from './core/histogram.js'
export { lcsDiff, lcsDiffString } from './core/lcs.js'

// Text diffing functions
export {
  diffLines,
  diffLinesPatiently,
  diffLinesHistogram,
  diffWords,
  diffChars,
  diffSentences,
  tokenizeLines,
  tokenizeWords,
  tokenizeChars,
  tokenizeSentences,
  stripNewline,
  joinTokens,
} from './text/index.js'

// Common utilities
export {
  computeLCS,
  backtrackLCS,
  buildChangesFromMatches,
  editDistance,
  similarity,
  normalizeText,
  mergeConsecutiveChanges,
} from './core/common.js'

// Structured diffing functions
export {
  diffJson,
  diffJsonString,
  diffArrays,
  diffPrimitiveArrays,
  diffObjects,
  applyChanges,
} from './structured/index.js'

// Patch support
export {
  createPatch,
  createTwoFilesPatch,
  formatPatch,
  applyPatch,
  applyPatches,
  parsePatch,
  parseMultiplePatches,
  validatePatch,
} from './patch/index.js'

// Types
export type {
  DiffChange,
  DiffResult,
  DiffOptions,
  PatchOptions,
  PatchResult,
  ParsedPatch,
  Hunk,
  EqualityFn,
  StructuredDiffChange,
} from './types.js'
