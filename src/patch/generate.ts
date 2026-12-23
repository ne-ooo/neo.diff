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
  lines.push(formatFileHeader('---', patch.oldFileName, oldHeader ?? patch.oldHeader))
  lines.push(formatFileHeader('+++', patch.newFileName, newHeader ?? patch.newHeader))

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
const OP_KEEP = 0
const OP_REMOVE = 1
const OP_ADD = 2
const OP_PREFIX = [' ', '-', '+'] as const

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

  const ops: number[] = []
  const texts: string[] = []
  const changedIndices: number[] = []
  let totalOldLines = 0
  let totalNewLines = 0

  for (let c = 0; c < changes.length; c++) {
    const change = changes[c]!
    const op = change.removed ? OP_REMOVE : change.added ? OP_ADD : OP_KEEP
    const value = change.value
    const len = value.length
    if (len === 0) continue

    let lineStart = 0
    while (lineStart < len) {
      const nl = value.indexOf('\n', lineStart)
      const lineEnd = nl === -1 ? len : nl
      const idx = ops.length
      ops.push(op)
      texts.push(value.slice(lineStart, lineEnd))
      if (op !== OP_KEEP) changedIndices.push(idx)
      if (op !== OP_ADD) totalOldLines++
      if (op !== OP_REMOVE) totalNewLines++
      if (nl === -1) break
      lineStart = nl + 1
    }
  }

  if (changedIndices.length === 0) return []

  const entryCount = ops.length
  const ranges: HunkRange[] = []
  for (let i = 0; i < changedIndices.length; i++) {
    const index = changedIndices[i]!
    const start = index > context ? index - context : 0
    const end = index + context < entryCount - 1 ? index + context : entryCount - 1
    const previous = ranges[ranges.length - 1]
    if (previous && start <= previous.end + 1) {
      if (end > previous.end) previous.end = end
    } else {
      ranges.push({ start, end })
    }
  }

  let cursor = 0
  let oldSeen = 0
  let newSeen = 0
  const hunks: Hunk[] = new Array(ranges.length)

  for (let r = 0; r < ranges.length; r++) {
    const { start, end } = ranges[r]!
    while (cursor < start) {
      const op = ops[cursor]!
      if (op !== OP_ADD) oldSeen++
      if (op !== OP_REMOVE) newSeen++
      cursor++
    }

    const oldBefore = oldSeen
    const newBefore = newSeen
    let oldLines = 0
    let newLines = 0
    const lines: string[] = new Array(end - cursor + 1)
    let lineIdx = 0

    while (cursor <= end) {
      const op = ops[cursor]!
      if (op !== OP_ADD) {
        oldSeen++
        oldLines++
      }
      if (op !== OP_REMOVE) {
        newSeen++
        newLines++
      }
      lines[lineIdx++] = OP_PREFIX[op]! + texts[cursor]!
      cursor++
    }

    const oldEnd = oldBefore + oldLines
    const newEnd = newBefore + newLines

    hunks[r] = {
      oldStart: oldLines === 0 ? oldBefore : oldBefore + 1,
      newStart: newLines === 0 ? newBefore : newBefore + 1,
      oldLines,
      newLines,
      lines,
      oldNoNewlineAtEnd:
        oldNoNewlineAtEnd && oldLines > 0 && oldEnd === totalOldLines
          ? true
          : undefined,
      newNoNewlineAtEnd:
        newNoNewlineAtEnd && newLines > 0 && newEnd === totalNewLines
          ? true
          : undefined,
    }
  }

  return hunks
}

function formatFileHeader(
  prefix: '---' | '+++',
  fileName: string,
  header: string | undefined
): string {
  if (/[\r\n\t]/.test(fileName)) {
    throw new TypeError('Patch file names must not contain tabs or newlines')
  }
  if (header !== undefined && /[\r\n]/.test(header)) {
    throw new TypeError('Patch headers must not contain newlines')
  }

  return `${prefix} ${fileName}${header === undefined ? '' : `\t${header}`}`
}

function hasUnterminatedFinalLine(value: string): boolean {
  const len = value.length
  if (len === 0) return false
  const last = value.charCodeAt(len - 1)
  return last !== 10 && last !== 13
}

function findLastHunkLine(lines: string[], side: 'old' | 'new'): number {
  for (let i = lines.length - 1; i >= 0; i--) {
    const operation = lines[i]![0]
    if (side === 'old' ? operation !== '+' : operation !== '-') return i
  }
  return -1
}
