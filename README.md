# @lpm.dev/neo.diff

> Modern, fast, and tree-shakeable diff library for JavaScript & TypeScript

## Features

- 🚀 **Performance-focused**: Linear-space Myers and optimized Patience implementations
- 📦 **Zero runtime dependencies**: Dual ESM/CJS builds with declaration files
- 🌳 **Tree-shakeable**: Root and category-level exports
- 🎯 **TypeScript-first**: Full type safety with strict mode
- 🔋 **Zero dependencies**: No runtime dependencies
- 🎨 **Multiple algorithms**: Myers, Patience, Histogram, and explicit LCS
- 📝 **Text diffing**: Lines, words, characters, sentences
- 🏗️ **Structured diffing**: JSON, arrays, objects (microdiff-style)
- 🩹 **Patch support**: Generate, apply, and parse unified diff patches
- ⚡ **Modern**: ES2022, dual ESM/CJS builds

## Installation

```bash
lpm install @lpm.dev/neo.diff
```

## Quick Start

### Text Diffing

```typescript
import { diffLines, diffWords, diffChars } from "@lpm.dev/neo.diff";

// Line-by-line diff (most common)
const lineDiff = diffLines(
  "line 1\nline 2\nline 3",
  "line 1\nmodified\nline 3",
);
// => [
//   { value: 'line 1\n', count: 1 },
//   { value: 'line 2\n', removed: true, count: 1 },
//   { value: 'modified\n', added: true, count: 1 },
//   { value: 'line 3', count: 1 }
// ]

// Word-by-word diff
const wordDiff = diffWords("Hello world", "Hello there");

// Character-by-character diff
const charDiff = diffChars("abc", "adc");
```

### Patience Algorithm (Better for Code)

```typescript
import { diffLinesPatiently } from "@lpm.dev/neo.diff";

// Produces more readable diffs for code with moved blocks
const diff = diffLinesPatiently(oldCode, newCode);
```

### Structured Diffing

```typescript
import { diffJson, diffArrays, diffObjects } from "@lpm.dev/neo.diff";

// JSON diff (stringifies and diffs line-by-line)
const jsonDiff = diffJson({ name: "John", age: 30 }, { name: "John", age: 31 });

// Array diff
const arrayDiff = diffArrays([1, 2, 3], [1, 2, 4]);

// Object diff (microdiff-style with CREATE/REMOVE/CHANGE)
const objectDiff = diffObjects({ a: 1, b: 2 }, { a: 1, b: 20, c: 3 });
// => [
//   { type: 'CHANGE', path: ['b'], oldValue: 2, value: 20 },
//   { type: 'CREATE', path: ['c'], value: 3 }
// ]
```

### Patch Generation & Application

```typescript
import { createPatch, formatPatch, applyPatch } from "@lpm.dev/neo.diff";

const old = "line 1\nline 2\nline 3";
const newText = "line 1\nmodified\nline 3";

// Create patch
const patch = createPatch(old, newText, "file.txt", "file.txt");

// Format as unified diff
const formatted = formatPatch(patch);
// --- file.txt
// +++ file.txt
// @@ -1,3 +1,3 @@
//  line 1
// -line 2
// +modified
//  line 3

// Apply patch
const result = applyPatch(old, formatted);
// => { success: true, content: 'line 1\nmodified\nline 3', ... }
```

## API Documentation

### Text Diffing

#### `diffLines(oldText, newText, options?)`

Compare text line by line. Most commonly used diff function.

```typescript
diffLines("line 1\nline 2", "line 1\nline 3");
```

**Options:**

- `ignoreWhitespace`: Ignore whitespace differences
- `ignoreCase`: Ignore case differences
- `algorithm`: `myers` (default), `patience`, `histogram`, or `lcs`
- `timeout`: Maximum synchronous computation time in milliseconds (default: 5000)
- `normalizeLineEndings`: Normalize CRLF/CR to LF for line diffs (default: true)

`useWorker: true` is rejected by synchronous APIs. Worker execution requires a
future asynchronous API and is not silently simulated on the calling thread.

#### `diffLinesPatiently(oldText, newText, options?)`

Line diff using Patience algorithm. Better for code with moved sections.

#### `diffWords(oldText, newText, options?)`

Compare text word by word.

#### `diffChars(oldText, newText, options?)`

Compare text character by character.

#### `diffSentences(oldText, newText, options?)`

Compare text sentence by sentence.

### Structured Diffing

#### `diffJson(oldValue, newValue, options?)`

Diff JSON-serializable values. Stringifies with pretty-printing and diffs line-by-line.

```typescript
diffJson({ name: "John" }, { name: "Jane" });
```

#### `diffArrays(oldArray, newArray, equals?)`

Diff arrays element by element. Supports custom equality function.

```typescript
diffArrays([1, 2, 3], [1, 2, 4]);

// With custom equality
diffArrays(users, newUsers, (a, b) => a.id === b.id);
```

#### `diffObjects(oldObj, newObj)`

Diff objects with microdiff-style output (CREATE/REMOVE/CHANGE operations).

```typescript
diffObjects({ a: 1 }, { a: 2, b: 3 });
// => [
//   { type: 'CHANGE', path: ['a'], oldValue: 1, value: 2 },
//   { type: 'CREATE', path: ['b'], value: 3 }
// ]
```

#### `applyChanges(obj, changes)`

Apply structured changes to recreate an object.

```typescript
const changes = diffObjects(oldObj, newObj);
const result = applyChanges(oldObj, changes);
// result === newObj
```

### Patch Support

#### `createPatch(oldStr, newStr, oldFileName?, newFileName?, options?)`

Create a patch structure from two strings.

#### `formatPatch(patch, oldHeader?, newHeader?)`

Format a patch as unified diff string (compatible with `git diff` and `patch` command).

#### `createTwoFilesPatch(oldStr, newStr, oldPath, newPath, oldHeader?, newHeader?, options?)`

Create a formatted unified diff patch in one step.

#### `applyPatch(source, patch, options?)`

Apply a validated unified diff patch to source text. Returns a `PatchResult`
with the resulting content, applied-hunk count, and rejected-hunk diagnostics.
CRLF style and final-newline markers are preserved.

```typescript
applyPatch(source, patchString, { fuzzFactor: 2 });
```

#### `parsePatch(patchContent)`

Parse a unified diff patch string into structured format.

#### `validatePatch(patch)`

Validate a parsed patch structure.

### Algorithms

#### `myersDiff(oldSeq, newSeq, equals?)`

Myers diff algorithm for any sequence. Fast general-purpose algorithm.

#### `patienceDiff(oldSeq, newSeq, equals?)`

Patience diff algorithm. Better for code with moved sections.

#### `histogramDiff(oldSeq, newSeq, equals?, options?)`

Histogram-style diff using low-frequency anchors and a Myers fallback.

#### `lcsDiff(oldSeq, newSeq, equals?, options?)`

Explicit dynamic-programming longest-common-subsequence diff. Its quadratic
matrix is capped at 10,000,000 cells to avoid accidental memory exhaustion.

### Utilities

#### `computeLCS(oldSeq, newSeq, equals?)`

Compute Longest Common Subsequence.

#### `editDistance(str1, str2)`

Calculate Levenshtein edit distance.

#### `similarity(str1, str2)`

Calculate similarity score (0-1) between strings.

#### `normalizeText(text, ignoreWhitespace?, ignoreCase?)`

Normalize text for comparison.

## Performance

The checked-in Vitest benchmarks compare line/word operations with `diff`,
object operations with `microdiff`, and all four built-in algorithms on the
same inputs. Results vary by runtime and hardware, so this README does not
embed unrepeatable throughput or bundle-size claims. See [BENCHMARKS.md](./BENCHMARKS.md)
for the benchmark matrix and exact commands.

## Tree-Shaking

Import only what you need:

```typescript
// Full public API
import * as diff from "@lpm.dev/neo.diff";

// Named import (available for bundler tree-shaking)
import { diffLines } from "@lpm.dev/neo.diff";

// Category import
import { diffLines, diffWords } from "@lpm.dev/neo.diff/text";
import { diffJson, diffObjects } from "@lpm.dev/neo.diff/structured";
```

## Options

### DiffOptions

```typescript
interface DiffOptions {
  ignoreWhitespace?: boolean; // Ignore whitespace (default: false)
  ignoreCase?: boolean; // Ignore case (default: false)
  algorithm?: "myers" | "patience" | "histogram" | "lcs";
  timeout?: number; // Maximum synchronous computation time (default: 5000ms)
  useWorker?: boolean; // true throws in synchronous APIs (reserved for async)
  normalizeLineEndings?: boolean; // CRLF/CR to LF in diffLines (default: true)
}
```

### PatchOptions

```typescript
interface PatchOptions {
  context?: number; // Context lines (default: 3)
  newlineAtEnd?: boolean; // Add newline at end (default: true)
  ignoreWhitespace?: boolean; // Ignore whitespace (default: false)
}
```

## Real-World Examples

### Git-style Diff

```typescript
import { createTwoFilesPatch } from "@lpm.dev/neo.diff";

const patch = createTwoFilesPatch(
  oldContent,
  newContent,
  "a/src/file.ts",
  "b/src/file.ts",
  "Original",
  "Modified",
);

console.log(patch);
// --- a/src/file.ts  Original
// +++ b/src/file.ts  Modified
// @@ -1,5 +1,5 @@
// ...
```

### Testing Framework

```typescript
import { diffLines } from "@lpm.dev/neo.diff";

function assertTextEquals(expected: string, actual: string) {
  if (expected === actual) return;

  const diff = diffLines(expected, actual);
  const message = diff
    .map((change) => {
      if (change.added) return `+ ${change.value}`;
      if (change.removed) return `- ${change.value}`;
      return `  ${change.value}`;
    })
    .join("\n");

  throw new Error(`Text mismatch:\n${message}`);
}
```

### API Response Validation

```typescript
import { diffObjects } from "@lpm.dev/neo.diff";

const expected = { status: 200, data: { id: 1, name: "Test" } };
const actual = { status: 200, data: { id: 1, name: "Production" } };

const changes = diffObjects(expected, actual);
// => [{ type: 'CHANGE', path: ['data', 'name'], oldValue: 'Test', value: 'Production' }]
```

### Configuration Diff

```typescript
import { diffJson } from "@lpm.dev/neo.diff";

const oldConfig = { port: 3000, host: "localhost" };
const newConfig = { port: 8080, host: "localhost", ssl: true };

const diff = diffJson(oldConfig, newConfig);
// See exactly what changed in config
```

## TypeScript

Full TypeScript support with strict mode:

```typescript
import type {
  DiffResult,
  DiffChange,
  StructuredDiffChange,
} from "@lpm.dev/neo.diff";

const changes: DiffResult = diffLines(old, newText);
const change: DiffChange = changes[0];

if (change.added) {
  console.log("Added:", change.value);
}
```

## Requirements

- Node.js 18+ or modern browsers
- TypeScript 5.0+ (for TypeScript users)

## License

MIT
