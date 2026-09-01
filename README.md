# @lpm.dev/neo.diff

`@lpm.dev/neo.diff` compares text, arrays, and objects, and it creates and
applies unified patches.

## Features

- **Text comparison:** Compares lines, words, characters, and sentences.
- **Structured comparison:** Compares JSON values, arrays, and objects.
- **Algorithms:** Provides Myers, Patience, Histogram, and explicit LCS
  implementations.
- **Patch support:** Creates, formats, parses, validates, and applies unified
  patches.
- **Module formats:** Provides ESM, CommonJS, TypeScript declarations, and
  category entry points.
- **Dependency surface:** Has no runtime dependencies.

## Install

Install the package with LPM:

```bash
lpm install @lpm.dev/neo.diff
```

## Quick start

### Text comparison

```typescript
import { diffChars, diffLines, diffWords } from "@lpm.dev/neo.diff";

// Line-by-line diff (most common)
const lineDiff = diffLines(
  "line 1\nline 2\nline 3",
  "line 1\nmodified\nline 3",
);
// => [
//   { value: "line 1\n", count: 1 },
//   { value: "line 2\n", removed: true, count: 1 },
//   { value: "modified\n", added: true, count: 1 },
//   { value: "line 3", count: 1 }
// ]

// Word-by-word diff
const wordDiff = diffWords("Hello world", "Hello there");

// Character-by-character diff
const charDiff = diffChars("abc", "adc");
```

### Patience algorithm

```typescript
import { diffLinesPatiently } from "@lpm.dev/neo.diff";

// Use the Patience algorithm for code with moved blocks.
const diff = diffLinesPatiently(oldCode, newCode);
```

### Structured comparison

```typescript
import { diffArrays, diffJson, diffObjects } from "@lpm.dev/neo.diff";

// JSON diff (stringifies and diffs line-by-line)
const jsonDiff = diffJson({ name: "John", age: 30 }, { name: "John", age: 31 });

// Array diff
const arrayDiff = diffArrays([1, 2, 3], [1, 2, 4]);

// Object diff (microdiff-style with CREATE/REMOVE/CHANGE)
const objectDiff = diffObjects({ a: 1, b: 2 }, { a: 1, b: 20, c: 3 });
// => [
//   { type: "CHANGE", path: ["b"], oldValue: 2, value: 20 },
//   { type: "CREATE", path: ["c"], value: 3 }
// ]
```

### Patch creation and application

```typescript
import { applyPatch, createPatch, formatPatch } from "@lpm.dev/neo.diff";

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
// => { success: true, content: "line 1\nmodified\nline 3", ... }
```

## API

### Text comparison

#### `diffLines(oldText, newText, options?)`

Compares text line by line.

```typescript
diffLines("line 1\nline 2", "line 1\nline 3");
```

**Options:**

- `ignoreWhitespace`: Ignore whitespace differences
- `ignoreCase`: Ignore case differences
- `algorithm`: `myers` (default), `patience`, `histogram`, or `lcs`
- `timeout`: Maximum synchronous computation time in milliseconds
  (default: 5000)
- `normalizeLineEndings`: Normalize CRLF/CR to LF for line diffs (default: true)

Synchronous APIs reject `useWorker: true`. The package does not simulate worker
execution on the calling thread.

#### `diffLinesPatiently(oldText, newText, options?)`

Compares lines with the Patience algorithm.

#### `diffWords(oldText, newText, options?)`

Compares text word by word.

#### `diffChars(oldText, newText, options?)`

Compares text character by character.

#### `diffSentences(oldText, newText, options?)`

Compares text sentence by sentence.

### Structured comparison

#### `diffJson(oldValue, newValue, options?)`

Formats JSON-serializable values and compares them line by line.

```typescript
diffJson({ name: "John" }, { name: "Jane" });
```

#### `diffArrays(oldArray, newArray, equals?)`

Compares arrays element by element. An optional function controls equality.

```typescript
diffArrays([1, 2, 3], [1, 2, 4]);

// With custom equality
diffArrays(users, newUsers, (a, b) => a.id === b.id);
```

#### `diffObjects(oldObj, newObj)`

Compares objects and returns `CREATE`, `REMOVE`, and `CHANGE` operations.

Structured traversal and cloning stop at 512 nested container levels. Deeper
input throws a `RangeError`.

```typescript
diffObjects({ a: 1 }, { a: 2, b: 3 });
// => [
//   { type: "CHANGE", path: ["a"], oldValue: 1, value: 2 },
//   { type: "CREATE", path: ["b"], value: 3 }
// ]
```

#### `applyChanges(obj, changes)`

Applies structured changes to recreate an object.

```typescript
const changes = diffObjects(oldObj, newObj);
const result = applyChanges(oldObj, changes);
// result === newObj
```

`diffJson` uses the same 512-level nesting limit. It also caps projected
serialized input at 4 MiB and traversal at 100,000 containers. Excessive input
throws a controlled `RangeError`.

### Patch support

#### `createPatch(oldStr, newStr, oldFileName?, newFileName?, options?)`

Creates a patch structure from two strings.

#### `formatPatch(patch, oldHeader?, newHeader?)`

Formats a patch as a unified diff string for `git diff` and `patch` consumers.

#### `createTwoFilesPatch(oldStr, newStr, oldPath, newPath, oldHeader?, newHeader?, options?)`

Creates a formatted unified patch in one operation.

#### `applyPatch(source, patch, options?)`

Applies a validated unified patch to source text. The `PatchResult` includes the
content, applied-hunk count, and rejected-hunk diagnostics.

The function preserves CRLF style and final-newline markers.

```typescript
applyPatch(source, patchString, { fuzzFactor: 2 });
```

#### `parsePatch(patchContent)`

Parses a unified patch string into a structure.

#### `validatePatch(patch)`

Validates a parsed patch structure.

### Algorithms

#### `myersDiff(oldSeq, newSeq, equals?)`

Compares any sequence with the Myers algorithm.

#### `patienceDiff(oldSeq, newSeq, equals?)`

Compares any sequence with the Patience algorithm.

#### `histogramDiff(oldSeq, newSeq, equals?, options?)`

Compares sequences with low-frequency anchors and a Myers fallback.

#### `lcsDiff(oldSeq, newSeq, equals?, options?)`

Compares sequences with a dynamic-programming longest-common-subsequence
algorithm. The quadratic matrix has a limit of 10,000,000 cells.

### Utilities

#### `computeLCS(oldSeq, newSeq, equals?)`

Computes the longest-common-subsequence matrix. The JavaScript matrix has a
limit of 1,000,000 cells.

Use `lcsDiff` for larger comparisons that do not require direct matrix access.

#### `editDistance(str1, str2)`

Calculates Levenshtein edit distance with linear memory. After prefix and suffix
removal, the comparison has a limit of 10,000,000 cells.

#### `similarity(str1, str2)`

Calculates a string similarity score from `0` through `1`.

#### `normalizeText(text, ignoreWhitespace?, ignoreCase?)`

Normalizes text for comparison.

## Performance

The repository includes Vitest benchmarks for line, word, and object operations.
The benchmarks also compare all four built-in algorithms on the same inputs.

Results vary by runtime and hardware. See [BENCHMARKS.md](./BENCHMARKS.md) for
the benchmark matrix and exact commands.

Run the benchmark suite:

```bash
lpm run bench
```

## Package entry points

| Import                         | Purpose                                       |
| ------------------------------ | --------------------------------------------- |
| `@lpm.dev/neo.diff`            | Complete public API.                          |
| `@lpm.dev/neo.diff/text`       | Text comparison functions.                    |
| `@lpm.dev/neo.diff/structured` | JSON, array, and object comparison functions. |
| `@lpm.dev/neo.diff/patch`      | Unified patch functions.                      |

Bundlers can remove unused named exports:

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

## Behavior and limits

### `DiffOptions`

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

### `PatchOptions`

```typescript
interface PatchOptions {
  context?: number; // Context lines (default: 3)
  newlineAtEnd?: boolean; // Add newline at end (default: true)
  ignoreWhitespace?: boolean; // Ignore whitespace (default: false)
}
```

## Examples

### Git-style diff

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

### Test failure output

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

### API response comparison

```typescript
import { diffObjects } from "@lpm.dev/neo.diff";

const expected = { status: 200, data: { id: 1, name: "Test" } };
const actual = { status: 200, data: { id: 1, name: "Production" } };

const changes = diffObjects(expected, actual);
// => [{ type: "CHANGE", path: ["data", "name"], oldValue: "Test", value: "Production" }]
```

### Configuration comparison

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
  DiffChange,
  DiffResult,
  StructuredDiffChange,
} from "@lpm.dev/neo.diff";

const changes: DiffResult = diffLines(old, newText);
const change: DiffChange = changes[0];

if (change.added) {
  console.log("Added:", change.value);
}
```

## Runtime support

- **Node.js:** 18 or later
- **Browsers:** Modern browsers with ES2022 support
- **Module formats:** ESM and CommonJS
- **TypeScript:** 5.0 or later, with declaration files included

## License

MIT. See [LICENSE](./LICENSE).
