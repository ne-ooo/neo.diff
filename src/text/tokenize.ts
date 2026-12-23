/**
 * Text tokenization utilities
 *
 * Functions for splitting text into lines, words, characters, and sentences
 */

const graphemeSegmenter =
  typeof Intl !== 'undefined' && Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : undefined

export function isAsciiText(text: string): boolean {
  const len = text.length
  for (let i = 0; i < len; i++) {
    if (text.charCodeAt(i) > 127) return false
  }
  return true
}

/**
 * Tokenize text into lines
 *
 * Preserves line endings in the tokens for accurate reconstruction
 *
 * @param text - Text to tokenize
 * @returns Array of lines (with line endings)
 *
 * @example
 * ```typescript
 * tokenizeLines('line 1\nline 2\nline 3')
 * // => ['line 1\n', 'line 2\n', 'line 3']
 * ```
 */
export function tokenizeLines(text: string): string[] {
  if (!text) return []
  const len = text.length

  let nextLf = text.indexOf('\n', 0)
  let nextCr = text.indexOf('\r', 0)

  if (nextLf === -1 && nextCr === -1) return [text]

  const lines: string[] = []
  let lineStart = 0

  if (nextCr === -1) {
    // LF-only fast path
    while (nextLf !== -1) {
      lines.push(text.slice(lineStart, nextLf + 1))
      lineStart = nextLf + 1
      nextLf = text.indexOf('\n', lineStart)
    }
  } else {
    while (lineStart < len) {
      if (nextLf === -1 && nextCr === -1) break
      if (nextLf !== -1 && (nextCr === -1 || nextLf < nextCr)) {
        lines.push(text.slice(lineStart, nextLf + 1))
        lineStart = nextLf + 1
        nextLf = text.indexOf('\n', lineStart)
      } else {
        const end =
          nextCr + 1 < len && text.charCodeAt(nextCr + 1) === 10
            ? nextCr + 2
            : nextCr + 1
        lines.push(text.slice(lineStart, end))
        lineStart = end
        if (nextLf !== -1 && nextLf < lineStart) {
          nextLf = text.indexOf('\n', lineStart)
        }
        nextCr = text.indexOf('\r', lineStart)
      }
    }
  }

  // Don't forget the last line (if no trailing newline)
  if (lineStart < len) {
    lines.push(text.slice(lineStart))
  }

  return lines
}

/**
 * Tokenize text into words
 *
 * Preserves whitespace as separate tokens for accurate reconstruction
 *
 * @param text - Text to tokenize
 * @returns Array of words and whitespace
 *
 * @example
 * ```typescript
 * tokenizeWords('Hello world')
 * // => ['Hello', ' ', 'world']
 * ```
 */
export function tokenizeWords(text: string): string[] {
  if (!text) return []

  // Match words (non-whitespace) and whitespace separately
  // This preserves the exact spacing
  return text.match(/\S+|\s+/g) || []
}

/**
 * Tokenize text into characters
 *
 * Handles Unicode properly using spread operator
 *
 * @param text - Text to tokenize
 * @returns Array of characters (including multi-byte Unicode)
 *
 * @example
 * ```typescript
 * tokenizeChars('abc')
 * // => ['a', 'b', 'c']
 *
 * tokenizeChars('👍🏻')
 * // => ['👍🏻'] when Intl.Segmenter is available
 * ```
 */
export function tokenizeChars(text: string): string[] {
  if (!text) return []

  // ASCII code units are already complete grapheme clusters. Avoiding
  // Intl.Segmenter here is substantially faster for the common source-code
  // and English-text case without changing Unicode behavior.
  if (isAsciiText(text)) return text.split('')

  // Use Intl.Segmenter for proper grapheme cluster splitting (Node 16+)
  // This correctly handles emoji with skin tones, ZWJ sequences, combining accents
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
  }

  // Fallback: spread operator handles surrogate pairs but not grapheme clusters
  return [...text]
}

/**
 * Tokenize text into sentences
 *
 * Splits on sentence-ending punctuation (., !, ?)
 *
 * @param text - Text to tokenize
 * @returns Array of sentences
 *
 * @example
 * ```typescript
 * tokenizeSentences('Hello. How are you?')
 * // => ['Hello.', ' How are you?']
 * ```
 */
export function tokenizeSentences(text: string): string[] {
  if (!text) return []
  const len = text.length

  let nextDot = text.indexOf('.', 0)
  let nextBang = text.indexOf('!', 0)
  let nextQ = text.indexOf('?', 0)

  if (nextDot === -1 && nextBang === -1 && nextQ === -1) return [text]

  // Split on sentence boundaries (. ! ?) followed by space, newline, or end
  // Keep the punctuation with the sentence
  const sentences: string[] = []
  let sentenceStart = 0

  while (true) {
    let i = len
    let which = 0
    if (nextDot !== -1 && nextDot < i) {
      i = nextDot
      which = 1
    }
    if (nextBang !== -1 && nextBang < i) {
      i = nextBang
      which = 2
    }
    if (nextQ !== -1 && nextQ < i) {
      i = nextQ
      which = 3
    }
    if (which === 0) break

    const nextIdx = i + 1
    if (
      nextIdx === len ||
      text.charCodeAt(nextIdx) === 32 ||
      text.charCodeAt(nextIdx) === 10
    ) {
      sentences.push(text.slice(sentenceStart, nextIdx))
      sentenceStart = nextIdx
    }

    if (which === 1) nextDot = text.indexOf('.', nextIdx)
    else if (which === 2) nextBang = text.indexOf('!', nextIdx)
    else nextQ = text.indexOf('?', nextIdx)
  }

  // Don't forget remaining text
  if (sentenceStart < len) {
    sentences.push(text.slice(sentenceStart))
  }

  return sentences.length > 0 ? sentences : [text]
}

/**
 * Remove trailing newline from a line
 *
 * Useful when you want to compare line content without line endings
 *
 * @param line - Line with possible newline
 * @returns Line without newline
 */
export function stripNewline(line: string): string {
  const len = line.length
  if (len === 0) return line
  const last = line.charCodeAt(len - 1)
  if (last === 10) {
    return len >= 2 && line.charCodeAt(len - 2) === 13
      ? line.slice(0, len - 2)
      : line.slice(0, len - 1)
  }
  if (last === 13) {
    return line.slice(0, len - 1)
  }
  return line
}

/**
 * Join tokens back into text
 *
 * Simple utility to reconstruct text from tokens
 *
 * @param tokens - Array of tokens
 * @returns Joined text
 */
export function joinTokens(tokens: string[]): string {
  return tokens.join('')
}
