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
  let result: string[] = [...sourceText.lines]
  const rejected: string[] = []
  const appliedHunkValues: Hunk[] = []
  let appliedHunks = 0
  const totalHunks = parsedPatch.hunks.length

  // Apply hunks in reverse order (to preserve line numbers)
  const hunks = [...parsedPatch.hunks].reverse()

  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i]!
    const hunkIndex = totalHunks - i // Original order index (1-based)
    const applied = applyHunk(result, hunk, maxOffset, maxContextMismatch)
    if (!applied) {
      rejected.push(
        `Hunk ${hunkIndex} (line ${hunk.oldStart}): could not find matching position`
      )
    } else {
      result = applied
      appliedHunkValues.push(hunk)
      appliedHunks++
    }
  }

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
 * Apply a single hunk to source lines
 */
function applyHunk(
  sourceLines: string[],
  hunk: Hunk,
  maxOffset: number,
  maxContextMismatch: number
): string[] | null {
  const position = findHunkPosition(sourceLines, hunk, maxOffset, maxContextMismatch)

  if (position === null) {
    return null
  }

  const result: string[] = []
  let sourceIndex = 0

  while (sourceIndex < position) {
    result.push(sourceLines[sourceIndex]!)
    sourceIndex++
  }

  for (const line of hunk.lines) {
    const operation = line[0]
    const content = line.slice(1)

    if (operation === ' ') {
      result.push(sourceLines[sourceIndex]!)
      sourceIndex++
    } else if (operation === '-') {
      if (sourceLines[sourceIndex] !== content) {
        return null
      }
      sourceIndex++
    } else if (operation === '+') {
      result.push(content)
    }
  }

  while (sourceIndex < sourceLines.length) {
    result.push(sourceLines[sourceIndex]!)
    sourceIndex++
  }

  return result
}

/**
 * Find the position where a hunk should be applied
 */
function findHunkPosition(
  sourceLines: string[],
  hunk: Hunk,
  maxOffset: number,
  maxContextMismatch: number
): number | null {
  const targetLine = hunkPosition(hunk.oldStart, hunk.oldLines)

  if (matchesAtPosition(sourceLines, hunk, targetLine, maxContextMismatch)) {
    return targetLine
  }

  if (maxOffset > 0) {
    for (let offset = 1; offset <= maxOffset; offset++) {
      if (matchesAtPosition(sourceLines, hunk, targetLine - offset, maxContextMismatch)) {
        return targetLine - offset
      }
      if (matchesAtPosition(sourceLines, hunk, targetLine + offset, maxContextMismatch)) {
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

  for (const line of hunk.lines) {
    const operation = line[0]
    const content = line.slice(1)

    if (operation === ' ' || operation === '-') {
      if (sourceIndex >= sourceLines.length) {
        return false
      }

      if (operation === '-' && sourceLines[sourceIndex] !== content) {
        return false
      }
      if (operation === ' ' && sourceLines[sourceIndex] !== content) {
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
  const eol = source.match(/\r\n|\n|\r/)?.[0] ?? '\n'
  const normalized = source.replace(/\r\n|\r|\n/g, '\n')

  if (normalized === '') {
    return { lines: [], eol, trailingNewline: false }
  }

  const trailingNewline = normalized.endsWith('\n')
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
  appliedHunks: Hunk[]
): boolean {
  let trailingNewline = original

  for (const hunk of appliedHunks) {
    const newEnd = hunkPosition(hunk.newStart, hunk.newLines) + hunk.newLines
    if (newEnd === resultLength) {
      if (hunk.newNoNewlineAtEnd) {
        trailingNewline = false
      } else {
        trailingNewline = resultLength > 0
      }
    }
  }

  return trailingNewline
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
