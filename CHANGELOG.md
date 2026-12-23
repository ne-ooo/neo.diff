# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

### Added

- Added real Histogram and explicit LCS algorithms, including public exports and text-API dispatch.
- Added comparative Vitest benchmarks against `diff` and `microdiff`.

### Changed

- **Myers core (`src/core/myers-internal.ts`, `src/core/myers.ts`)**: Added reusable scratch bisect vectors with bounded window reset, strict-equality specialization, dense `Int32Array` ID interning for large tokenized string sequences, direct UTF-16 code-unit Myers for surrogate-free strings, and zero-intermediate-array string materialization.
- **Patience, Histogram, LCS & common (`src/core/patience.ts`, `src/core/histogram.ts`, `src/core/lcs.ts`, `src/core/common.ts`)**: Reused a single Myers execution context across gaps (reporting the configured timeout in `DiffTimeoutError`), coalesced contiguous anchor runs, used parallel `Int32Array` anchor buffers, and read each old element and Histogram `key` once per anchor scan.
- **Text tokenizers & diff APIs (`src/text/tokenize.ts`, `src/text/line.ts`, `src/text/character.ts`)**: Switched `tokenizeLines` and `tokenizeSentences` to `indexOf`-jumping loops, skipped line-ending regex normalization when no `\r` is present, added single-pass ASCII prefix/suffix validation for `diffChars`, and added an identical-text fast path in `diffLines`.
- **Structured & patch hot paths (`src/structured/object.ts`, `src/patch/generate.ts`, `src/patch/apply.ts`)**: Added lazy `DiffContext` / `WeakMap` initialization, mutable path stacks copied only on emitted changes, `Object.keys` indexed traversal with primitive short-circuits, prefix/suffix stripping for dense primitive arrays, flat parallel arrays in `createHunks`, and allocation-free line comparison in `applyPatch`.
- Reduced default Patience anchor discovery to O(n) and its anchor LIS to O(n log n); custom comparators retain a compatibility scan.
- Reduced Patience allocation and sampled timeout checks in long scans.
- Replaced Histogram's repeated recursive position maps with one low-frequency anchor chain.
- Reduced LCS storage to a byte-per-cell direction matrix plus two rolling score rows.
- Made every character-diff algorithm operate on the same grapheme tokens.
- Reused a cached `Intl.Segmenter` for grapheme tokenization.
- Added ASCII and shared-prefix/suffix fast paths for character diffs.
- Streamlined structured diffs with delayed path creation, one change accumulator, and allocation-light circular-pair tracking.
- Synchronous APIs now reject `useWorker: true` instead of silently ignoring it.
- Removed stale size/performance claims and aligned publish metadata with files that exist.

### Fixed

- Prevented prototype pollution through structured change paths.
- Made primitive-array and Map changes round-trip through `applyChanges()`.
- Replaced object-level cycle tracking with pairwise circular-reference tracking.
- Preserved CRLF and final-newline state in unified patch generation/application.
- Rejected malformed hunk counts before patch application and merged nearby context hunks.
- Replaced Myers trace retention with linear-space bisect reconstruction and enforced timeouts.
- Restored strict type-checking and declaration generation.

## [1.0.0] - 2026-03-09

### Added

- **Myers algorithm** — `myersDiff()`, `myersDiffString()` — O(ND) optimal diff algorithm
- **Patience algorithm** — `patienceDiff()`, `patienceDiffString()` — produces more readable diffs for code with moved blocks
- **Text diffing** — `diffLines()`, `diffWords()`, `diffChars()`, `diffSentences()`, `diffLinesPatiently()`, `diffLinesHistogram()`
- **Structured diffing** — `diffJson()`, `diffJsonString()`, `diffArrays()`, `diffPrimitiveArrays()`, `diffObjects()`, `applyChanges()`
- **Patch support** — `createPatch()`, `createTwoFilesPatch()`, `formatPatch()`, `applyPatch()`, `applyPatches()`, `parsePatch()`, `parseMultiplePatches()`, `validatePatch()`
- **Core utilities** — `computeLCS()`, `backtrackLCS()`, `buildChangesFromMatches()`, `editDistance()`, `similarity()`, `normalizeText()`, `mergeConsecutiveChanges()`
- Full TypeScript types: `DiffChange`, `DiffResult`, `DiffOptions`, `PatchOptions`, `PatchResult`, `ParsedPatch`, `Hunk`, `EqualityFn`, `StructuredDiffChange`
- Multiple sub-path exports for tree-shaking: `@lpm.dev/neo.diff/myers`, `/patience`, `/text`, `/structured`, `/patch`
- Zero runtime dependencies.
- Unit coverage across Myers, Patience, patch, structured, text, and common utilities.
- ESM + CJS dual output with full TypeScript declaration files
