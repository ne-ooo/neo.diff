/**
 * Patch parsing
 *
 * Parse unified diff format patches
 */

import type { ParsedPatch, Hunk } from '../types.js'

/**
 * Parse a unified diff patch string
 *
 * Parses patches in unified diff format (git diff output).
 *
 * @param patchContent - Patch string
 * @returns Array of parsed patches
 *
 * @example
 * ```typescript
 * const patch = `
 * --- file.txt
 * +++ file.txt
 * @@ -1,3 +1,3 @@
 *  line 1
 * -line 2
 * +modified
 *  line 3
 * `
 * const parsed = parsePatch(patch)
 * // => [{ oldFileName: 'file.txt', newFileName: 'file.txt', hunks: [...] }]
 * ```
 */
export interface ParsePatchOptions {
  /**
   * When true, throw on unexpected line formats inside hunks (default: false)
   */
  strict?: boolean
}

export function parsePatch(patchContent: string, options?: ParsePatchOptions): ParsedPatch[] {
  const lines = patchContent.split(/\r\n|\n|\r/)
  const patches: ParsedPatch[] = []

  let currentPatch: ParsedPatch | null = null
  let currentHunk: Hunk | null = null
  let consumedOldLines = 0
  let consumedNewLines = 0
  let lastHunkOperation: ' ' | '-' | '+' | null = null

  const finishHunk = (): void => {
    if (!currentHunk) return
    if (options?.strict && !isHunkComplete(currentHunk, consumedOldLines, consumedNewLines)) {
      throw new Error(
        `Hunk line counts do not match header: expected ${currentHunk.oldLines}/${currentHunk.newLines}, ` +
        `received ${consumedOldLines}/${consumedNewLines}`
      )
    }
    if (currentPatch) currentPatch.hunks.push(currentHunk)
    currentHunk = null
    consumedOldLines = 0
    consumedNewLines = 0
    lastHunkOperation = null
  }

  const finishPatch = (): void => {
    finishHunk()
    if (currentPatch) patches.push(currentPatch)
    currentPatch = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!

    if (currentHunk && line.startsWith('\\')) {
      if (line !== '\\ No newline at end of file' || !lastHunkOperation) {
        if (options?.strict) {
          throw new Error(`Unexpected newline marker at line ${i + 1}: "${line}"`)
        }
        continue
      }

      if (lastHunkOperation === '-' || lastHunkOperation === ' ') {
        currentHunk.oldNoNewlineAtEnd = true
      }
      if (lastHunkOperation === '+' || lastHunkOperation === ' ') {
        currentHunk.newNoNewlineAtEnd = true
      }
      continue
    }

    if (
      currentHunk &&
      !isHunkComplete(currentHunk, consumedOldLines, consumedNewLines)
    ) {
      const operation = line[0]
      if (operation === '-' || operation === '+' || operation === ' ') {
        currentHunk.lines.push(line)
        lastHunkOperation = operation
        if (operation !== '+') consumedOldLines++
        if (operation !== '-') consumedNewLines++

        if (
          consumedOldLines > currentHunk.oldLines ||
          consumedNewLines > currentHunk.newLines
        ) {
          throw new Error(`Hunk contains more lines than declared at line ${i + 1}`)
        }
        continue
      }

      // A final split artifact is not part of the hunk, but strict parsing
      // will still reject the resulting count mismatch in finishHunk().
      if (line === '' && i === lines.length - 1) continue

      if (options?.strict) {
        throw new Error(
          `Unexpected line format at line ${i + 1}: "${line}". ` +
          `Expected line to start with ' ', '-', '+', or '\\'.`
        )
      }
      continue
    }

    if (currentHunk) finishHunk()

    if (line.startsWith('--- ')) {
      // Start of new patch - old file header
      if (currentPatch) finishPatch()

      const oldHeader = parseFileHeader(line.slice(4))
      currentPatch = {
        oldFileName: oldHeader.fileName,
        newFileName: '',
        oldHeader: oldHeader.header,
        hunks: [],
        newlineAtEnd: /(?:\r\n|\r|\n)$/.test(patchContent),
      }
    } else if (line.startsWith('+++ ')) {
      // New file header
      if (currentPatch) {
        const newHeader = parseFileHeader(line.slice(4))
        currentPatch.newFileName = newHeader.fileName
        currentPatch.newHeader = newHeader.header
      } else if (options?.strict) {
        throw new Error(`New file header without old file header at line ${i + 1}`)
      }
    } else if (line.startsWith('@@')) {
      // Hunk header
      if (!currentPatch && options?.strict) {
        throw new Error(`Hunk without file headers at line ${i + 1}`)
      }
      currentHunk = parseHunkHeader(line)
      consumedOldLines = 0
      consumedNewLines = 0
      lastHunkOperation = null
    } else if (
      options?.strict &&
      (line.startsWith('-') || line.startsWith('+') || line.startsWith(' '))
    ) {
      if (line !== '' || i !== lines.length - 1) {
        throw new Error(`Unexpected patch content at line ${i + 1}: "${line}"`)
      }
    }
  }

  finishPatch()

  return patches
}

/**
 * Parse a hunk header line
 *
 * Parses lines like "@@ -1,3 +1,3 @@" or "@@ -1,3 +1,3 @@ function name"
 *
 * @param line - Hunk header line
 * @returns Parsed hunk
 */
function parseHunkHeader(line: string): Hunk {
  // Format: @@ -oldStart,oldLines +newStart,newLines @@ [context]
  const match = line.match(
    /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?:.*)?$/
  )

  if (!match) {
    throw new Error(`Invalid hunk header: ${line}`)
  }

  const oldStart = parseInt(match[1]!, 10)
  const oldLines = match[2] ? parseInt(match[2], 10) : 1
  const newStart = parseInt(match[3]!, 10)
  const newLines = match[4] ? parseInt(match[4], 10) : 1

  if (![oldStart, oldLines, newStart, newLines].every(Number.isSafeInteger)) {
    throw new Error(`Hunk header contains unsafe integer values: ${line}`)
  }

  return {
    oldStart,
    oldLines,
    newStart,
    newLines,
    lines: [],
  }
}

/**
 * Parse multiple patch files
 *
 * Parses a string containing multiple patch files.
 *
 * @param content - Content with multiple patches
 * @returns Array of parsed patches
 */
export function parseMultiplePatches(content: string): ParsedPatch[] {
  return parsePatch(content)
}

/**
 * Validate a parsed patch
 *
 * Checks if a patch is valid and can be applied.
 *
 * @param patch - Parsed patch
 * @returns true if valid
 */
export function validatePatch(patch: ParsedPatch): boolean {
  if (!patch.oldFileName || !patch.newFileName) {
    return false
  }

  let previousOldEnd = 0
  let previousNewEnd = 0

  for (const hunk of patch.hunks) {
    if (
      ![hunk.oldStart, hunk.oldLines, hunk.newStart, hunk.newLines].every(
        Number.isSafeInteger
      )
    ) {
      return false
    }

    if (
      hunk.oldStart < 0 ||
      hunk.newStart < 0 ||
      hunk.oldLines < 0 ||
      hunk.newLines < 0 ||
      (hunk.oldStart === 0 && hunk.oldLines !== 0) ||
      (hunk.newStart === 0 && hunk.newLines !== 0) ||
      (hunk.oldLines > 0 && hunk.oldStart < 1) ||
      (hunk.newLines > 0 && hunk.newStart < 1) ||
      (hunk.oldLines === 0 && hunk.newLines === 0)
    ) {
      return false
    }

    const oldIndex = hunk.oldLines === 0 ? hunk.oldStart : hunk.oldStart - 1
    const newIndex = hunk.newLines === 0 ? hunk.newStart : hunk.newStart - 1
    if (oldIndex < previousOldEnd || newIndex < previousNewEnd) return false
    previousOldEnd = oldIndex + hunk.oldLines
    previousNewEnd = newIndex + hunk.newLines

    // Count actual lines in hunk
    let removedCount = 0
    let addedCount = 0
    let contextCount = 0

    for (const line of hunk.lines) {
      const op = line[0]
      if (op === '-') removedCount++
      else if (op === '+') addedCount++
      else if (op === ' ') contextCount++
      else return false
    }

    // Verify line counts match
    const expectedOldLines = removedCount + contextCount
    const expectedNewLines = addedCount + contextCount

    if (expectedOldLines !== hunk.oldLines || expectedNewLines !== hunk.newLines) {
      return false
    }
  }

  return true
}

function parseFileHeader(value: string): {
  fileName: string
  header?: string
} {
  const separator = value.indexOf('\t')
  if (separator === -1) return { fileName: value.trim() }

  const fileName = value.slice(0, separator).trim()
  const header = value.slice(separator + 1).trim()
  return { fileName, header: header === '' ? undefined : header }
}

function isHunkComplete(
  hunk: Hunk,
  consumedOldLines: number,
  consumedNewLines: number
): boolean {
  return (
    consumedOldLines === hunk.oldLines && consumedNewLines === hunk.newLines
  )
}
