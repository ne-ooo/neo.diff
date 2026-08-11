/**
 * Patch generation in unified diff format
 *
 * Generates patches compatible with git diff and patch command
 */

import { diffLines } from '../text/line.js'
import type { DiffResult, PatchOptions, ParsedPatch, Hunk } from '../types.js'

/**
 * Create a patch from two strings
 *
 * Generates a unified diff patch that can be applied with `patch` command.
 *
 * @param oldStr - Original string
 * @param newStr - New string
 * @param oldFileName - Optional old file name
 * @param newFileName - Optional new file name
 * @param options - Patch options
 * @returns Parsed patch with hunks
 *
 * @example
 * ```typescript
 * const patch = createPatch(
 *   'line 1\nline 2\nline 3',
 *   'line 1\nmodified\nline 3',
 *   'file.txt',
 *   'file.txt'
 * )
 * console.log(formatPatch(patch))
 * // --- file.txt
 * // +++ file.txt
 * // @@ -1,3 +1,3 @@
 * //  line 1
 * // -line 2
 * // +modified
 * //  line 3
 * ```
 */
export function createPatch(
  oldStr: string,
  newStr: string,
  oldFileName?: string,
  newFileName?: string,
  options?: PatchOptions
): ParsedPatch {
  const context = options?.context ?? 3

  // Diff the strings line by line
  const changes = diffLines(oldStr, newStr, options)

  // Convert to hunks
  const hunks = createHunks(
    changes,
    context,
    hasUnterminatedFinalLine(oldStr),
    hasUnterminatedFinalLine(newStr)
  )

  return {
    oldFileName: oldFileName ?? 'a',
    newFileName: newFileName ?? 'b',
    hunks,
    newlineAtEnd: options?.newlineAtEnd !== false,
  }
}

/**
 * Create a two-file patch (with file headers)
 *
 * @param oldStr - Original string
 * @param newStr - New string
 * @param oldPath - Old file path
 * @param newPath - New file path
 * @param oldHeader - Optional old file header
 * @param newHeader - Optional new file header
 * @param options - Patch options
 * @returns Formatted patch string
 */
export function createTwoFilesPatch(
  oldStr: string,
  newStr: string,
  oldPath: string,
  newPath: string,
  oldHeader?: string,
  newHeader?: string,
  options?: PatchOptions
): string {
  const patch = createPatch(oldStr, newStr, oldPath, newPath, options)

  // Format the patch
  return formatPatch(patch, oldHeader, newHeader)
}

/**
 * Format a parsed patch as unified diff string
 *
 * @param patch - Parsed patch
 * @param oldHeader - Optional old file header
 * @param newHeader - Optional new file header
 * @returns Formatted unified diff string
 */
export function formatPatch(
  patch: ParsedPatch,
  oldHeader?: string,
  newHeader?: string
): string {
  const lines: string[] = []

  // File headers
  lines.push(`--- ${oldHeader ?? patch.oldFileName}`)
  lines.push(`+++ ${newHeader ?? patch.newFileName}`)

  // Hunks
  for (const hunk of patch.hunks) {
    lines.push(formatHunk(hunk))
  }

  const formatted = lines.join('\n')
  return patch.newlineAtEnd === false ? formatted : `${formatted}\n`
}

/**
 * Format a single hunk
 *
 * @param hunk - Hunk to format
 * @returns Formatted hunk string
 */
function formatHunk(hunk: Hunk): string {
  const lines: string[] = []

  // Hunk header
  lines.push(
    `@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`
  )

  const lastOldLine = findLastHunkLine(hunk.lines, 'old')
  const lastNewLine = findLastHunkLine(hunk.lines, 'new')

  for (let i = 0; i < hunk.lines.length; i++) {
    lines.push(hunk.lines[i]!)
    if (hunk.oldNoNewlineAtEnd && i === lastOldLine) {
      lines.push('\\ No newline at end of file')
    }
    if (
      hunk.newNoNewlineAtEnd &&
      i === lastNewLine &&
      !(hunk.oldNoNewlineAtEnd && i === lastOldLine)
    ) {
      lines.push('\\ No newline at end of file')
    }
  }

  return lines.join('\n')
}

/**
 * Create hunks from diff changes
 *
 * Groups changes into hunks with context lines.
 *
 * @param changes - Diff changes
 * @param context - Number of context lines
 * @returns Array of hunks
 */
interface HunkEntry {
  operation: ' ' | '-' | '+'
  text: string
}

interface HunkRange {
  start: number
  end: number
}

function createHunks(
  changes: DiffResult,
  context: number,
  oldNoNewlineAtEnd: boolean,
  newNoNewlineAtEnd: boolean
): Hunk[] {
  if (!Number.isSafeInteger(context) || context < 0) {
    throw new RangeError('Patch context must be a non-negative safe integer')
  }

  const entries = changes.flatMap<HunkEntry>((change) => {
    const operation = change.removed ? '-' : change.added ? '+' : ' '
    return splitDiffLines(change.value).map((text) => ({ operation, text }))
  })
  const changedIndices = entries.flatMap((entry, index) =>
    entry.operation === ' ' ? [] : [index]
  )

  if (changedIndices.length === 0) return []

  const ranges: HunkRange[] = []
  for (const index of changedIndices) {
    const nextRange = {
      start: Math.max(0, index - context),
      end: Math.min(entries.length - 1, index + context),
    }
    const previous = ranges[ranges.length - 1]
    if (previous && nextRange.start <= previous.end + 1) {
      previous.end = Math.max(previous.end, nextRange.end)
    } else {
      ranges.push(nextRange)
    }
  }

  const totalOldLines = entries.filter((entry) => entry.operation !== '+').length
  const totalNewLines = entries.filter((entry) => entry.operation !== '-').length

  return ranges.map(({ start, end }) => {
    const before = entries.slice(0, start)
    const selected = entries.slice(start, end + 1)
    const oldBefore = before.filter((entry) => entry.operation !== '+').length
    const newBefore = before.filter((entry) => entry.operation !== '-').length
    const oldLines = selected.filter((entry) => entry.operation !== '+').length
    const newLines = selected.filter((entry) => entry.operation !== '-').length
    const oldEnd = oldBefore + oldLines
    const newEnd = newBefore + newLines

    return {
      oldStart: oldLines === 0 ? oldBefore : oldBefore + 1,
      newStart: newLines === 0 ? newBefore : newBefore + 1,
      oldLines,
      newLines,
      lines: selected.map((entry) => `${entry.operation}${entry.text}`),
      oldNoNewlineAtEnd:
        oldNoNewlineAtEnd && oldLines > 0 && oldEnd === totalOldLines
          ? true
          : undefined,
      newNoNewlineAtEnd:
        newNoNewlineAtEnd && newLines > 0 && newEnd === totalNewLines
          ? true
          : undefined,
    }
  })
}

function splitDiffLines(value: string): string[] {
  if (value === '') return []
  const lines = value.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

function hasUnterminatedFinalLine(value: string): boolean {
  return value.length > 0 && !/(?:\r\n|\r|\n)$/.test(value)
}

function findLastHunkLine(lines: string[], side: 'old' | 'new'): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const operation = lines[i]![0]
    if (side === 'old' ? operation !== '+' : operation !== '-') return i
  }
  return -1
}
