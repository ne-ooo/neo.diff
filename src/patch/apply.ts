/**
 * Patch application
 *
 * Apply unified diff patches to strings
 */

import type { ParsedPatch, PatchResult, Hunk } from '../types.js'
import { parsePatch, validatePatch } from './parse.js'

/**
 * Options for patch application
 */
export interface ApplyPatchOptions {
  /**
   * Fuzz factor — shorthand for both maxOffset and maxContextMismatch (default: 0)
   */
  fuzzFactor?: number

  /**
   * Maximum line offset to search for hunk position (default: fuzzFactor)
   */
  maxOffset?: number

  /**
   * Maximum number of context line mismatches to tolerate (default: fuzzFactor)
   */
  maxContextMismatch?: number
}

/**
 * Apply patch to a string, returning diagnostic result
 *
 * @param source - Original string
 * @param patch - Parsed patch or patch string
 * @param options - Application options
 * @returns PatchResult with success/failure info and diagnostics
 *
 * @example
 * ```typescript
 * const original = 'line 1\nline 2\nline 3'
 * const patch = '--- file.txt\n+++ file.txt\n@@ -1,3 +1,3 @@\n line 1\n-line 2\n+modified\n line 3'
 * const result = applyPatch(original, patch)
 * // => { success: true, content: 'line 1\nmodified\nline 3', appliedHunks: 1, totalHunks: 1 }
 * ```
 */
export function applyPatch(
  source: string,
  patch: ParsedPatch | string,
  options?: ApplyPatchOptions
): PatchResult {
  const fuzz = validateApplyLimit(options?.fuzzFactor ?? 0, 'fuzzFactor')
  const maxOffset = validateApplyLimit(options?.maxOffset ?? fuzz, 'maxOffset')
  const maxContextMismatch = validateApplyLimit(
    options?.maxContextMismatch ?? fuzz,
    'maxContextMismatch'
  )

  // Parse patch if it's a string
  let parsedPatch: ParsedPatch | undefined
  if (typeof patch === 'string') {
    try {
      const parsed = parsePatch(patch, { strict: true })
      if (parsed.length !== 1) {
        return failedPatchResult(
          source,
          parsed.length === 0
            ? 'No valid patch found'
            : 'Expected exactly one patch'
        )
      }
      parsedPatch = parsed[0]
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      return failedPatchResult(source, `Invalid patch: ${message}`)
    }
  } else {
    parsedPatch = patch
  }

  if (!parsedPatch) {
    return failedPatchResult(source, 'No valid patch found')
  }

  if (!validatePatch(parsedPatch)) {
    return failedPatchResult(
      source,
      'Patch failed structural validation',
      parsedPatch.hunks.length
    )
  }

  const sourceText = splitSourceText(source)
  const totalHunks = parsedPatch.hunks.length
  const { result, rejected, appliedHunkValues, appliedHunks } = applyHunks(
    sourceText.lines,
    parsedPatch.hunks,
    maxOffset,
    maxContextMismatch
  )

  const trailingNewline = resolveTrailingNewline(
    sourceText.trailingNewline,
    result.length,
    appliedHunkValues
  )
  const content = joinSourceText(result, sourceText.eol, trailingNewline)

  if (rejected.length > 0) {
    return {
      success: false,
      content,
      rejected,
      appliedHunks,
      totalHunks,
    }
  }

  return {
    success: true,
    content,
    appliedHunks,
    totalHunks,
  }
}

/**
 * Apply all hunks in one forward pass over the original source.
 */
function applyHunks(
  sourceLines: string[],
  hunks: Hunk[],
  maxOffset: number,
  maxContextMismatch: number
): {
  result: string[]
  rejected: string[]
  appliedHunkValues: AppliedHunk[]
  appliedHunks: number
} {
  const result: string[] = []
  const rejected: string[] = []
  const appliedHunkValues: AppliedHunk[] = []
  let sourceCursor = 0

  for (let index = 0; index < hunks.length; index++) {
    const hunk = hunks[index]!
    const position = findHunkPosition(
      sourceLines,
      hunk,
      maxOffset,
      maxContextMismatch,
      sourceCursor
    )

    if (position === null) {
      rejected.push(
        `Hunk ${index + 1} (line ${hunk.oldStart}): could not find matching position`
      )
      continue
    }

    while (sourceCursor < position) {
      result.push(sourceLines[sourceCursor]!)
      sourceCursor++
    }

    let hunkSourceIndex = position
    for (const line of hunk.lines) {
      const operation = line[0]
      if (operation === ' ') {
        result.push(sourceLines[hunkSourceIndex]!)
        hunkSourceIndex++
      } else if (operation === '-') {
        hunkSourceIndex++
      } else if (operation === '+') {
        result.push(line.slice(1))
      }
    }

    sourceCursor = position + hunk.oldLines
    appliedHunkValues.push({
      hunk,
      touchesEnd: sourceCursor === sourceLines.length,
    })
  }

  while (sourceCursor < sourceLines.length) {
    result.push(sourceLines[sourceCursor]!)
    sourceCursor++
  }

  return {
    result,
    rejected,
    appliedHunkValues,
    appliedHunks: appliedHunkValues.length,
  }
}

/**
 * Find the position where a hunk should be applied
 */
function findHunkPosition(
  sourceLines: string[],
  hunk: Hunk,
  maxOffset: number,
  maxContextMismatch: number,
  minimumPosition: number = 0
): number | null {
  const targetLine = hunkPosition(hunk.oldStart, hunk.oldLines)

  if (
    targetLine >= minimumPosition &&
    matchesAtPosition(sourceLines, hunk, targetLine, maxContextMismatch)
  ) {
    return targetLine
  }

  if (maxOffset > 0) {
    const maximumPosition = sourceLines.length - hunk.oldLines
    if (maximumPosition < minimumPosition) return null
    const firstUsefulOffset = Math.max(
      1,
      targetLine > maximumPosition
        ? targetLine - maximumPosition
        : targetLine < minimumPosition
          ? minimumPosition - targetLine
          : 1
    )
    const lastUsefulOffset = Math.min(
      maxOffset,
      Math.max(
        Math.abs(targetLine - minimumPosition),
        Math.abs(maximumPosition - targetLine)
      )
    )

    for (let offset = firstUsefulOffset; offset <= lastUsefulOffset; offset++) {
      if (
        targetLine - offset >= minimumPosition &&
        targetLine - offset <= maximumPosition &&
        matchesAtPosition(
          sourceLines,
          hunk,
          targetLine - offset,
          maxContextMismatch
        )
      ) {
        return targetLine - offset
      }
      if (
        targetLine + offset >= minimumPosition &&
        targetLine + offset <= maximumPosition &&
        matchesAtPosition(
          sourceLines,
          hunk,
          targetLine + offset,
          maxContextMismatch
        )
      ) {
        return targetLine + offset
      }
    }
  }

  return null
}

/**
 * Check if hunk matches at a given position
 */
function matchesAtPosition(
  sourceLines: string[],
  hunk: Hunk,
  position: number,
  maxContextMismatch: number
): boolean {
  if (position < 0 || position > sourceLines.length) {
    return false
  }

  let sourceIndex = position
  let contextMismatches = 0

  const hunkLines = hunk.lines
  for (let i = 0; i < hunkLines.length; i++) {
    const line = hunkLines[i]!
    const op = line.charCodeAt(0)

    if (op === 32 || op === 45) {
      if (sourceIndex >= sourceLines.length) {
        return false
      }

      const srcLine = sourceLines[sourceIndex]!
      const equal =
        srcLine.length === line.length - 1 && line.startsWith(srcLine, 1)
      if (!equal) {
        if (op === 45) return false
        contextMismatches++
        if (contextMismatches > maxContextMismatch) return false
      }

      sourceIndex++
    }
  }

  return true
}

/**
 * Apply multiple patches to a source
 */
export function applyPatches(
  source: string,
  patches: (ParsedPatch | string)[],
  options?: ApplyPatchOptions
): PatchResult {
  let result = source
  let totalApplied = 0
  let totalHunks = 0
  const allRejected: string[] = []

  for (let i = 0; i < patches.length; i++) {
    const patchResult = applyPatch(result, patches[i]!, options)
    totalApplied += patchResult.appliedHunks ?? 0
    totalHunks += patchResult.totalHunks ?? 0

    if (!patchResult.success) {
      allRejected.push(
        ...(patchResult.rejected ?? []).map((r) => `Patch ${i + 1}: ${r}`)
      )
    }
    result = patchResult.content
  }

  return {
    success: allRejected.length === 0,
    content: result,
    rejected: allRejected.length > 0 ? allRejected : undefined,
    appliedHunks: totalApplied,
    totalHunks,
  }
}

interface SourceText {
  lines: string[]
  eol: string
  trailingNewline: boolean
}

function splitSourceText(source: string): SourceText {
  if (source.length === 0) {
    return { lines: [], eol: '\n', trailingNewline: false }
  }

  const crIdx = source.indexOf('\r')
  let eol = '\n'
  let normalized = source
  if (crIdx !== -1) {
    const lfIdx = source.indexOf('\n')
    if (lfIdx === -1 || crIdx < lfIdx) {
      eol = source.charCodeAt(crIdx + 1) === 10 ? '\r\n' : '\r'
    }
    normalized = source.replace(/\r\n|\r/g, '\n')
  }

  const trailingNewline = normalized.charCodeAt(normalized.length - 1) === 10
  const lines = normalized.split('\n')
  if (trailingNewline) lines.pop()
  return { lines, eol, trailingNewline }
}

function joinSourceText(
  lines: string[],
  eol: string,
  trailingNewline: boolean
): string {
  if (lines.length === 0) return ''
  const content = lines.join(eol)
  return trailingNewline ? `${content}${eol}` : content
}

function resolveTrailingNewline(
  original: boolean,
  resultLength: number,
  appliedHunks: AppliedHunk[]
): boolean {
  let trailingNewline = original

  for (const { hunk, touchesEnd } of appliedHunks) {
    if (touchesEnd) {
      if (hunk.newNoNewlineAtEnd) {
        trailingNewline = false
      } else {
        trailingNewline = resultLength > 0
      }
    }
  }

  return trailingNewline
}

interface AppliedHunk {
  hunk: Hunk
  touchesEnd: boolean
}

function hunkPosition(start: number, lines: number): number {
  return lines === 0 ? start : start - 1
}

function validateApplyLimit(value: number, name: string): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`)
  }
  return value
}

function failedPatchResult(
  source: string,
  reason: string,
  totalHunks: number = 0
): PatchResult {
  return {
    success: false,
    content: source,
    rejected: [reason],
    appliedHunks: 0,
    totalHunks,
  }
}
