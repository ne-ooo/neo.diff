# Benchmarks

The benchmark suite measures competitors and neo.diff in the same Vitest
process, using the same inputs. Throughput depends on CPU, Node.js version,
power mode, and host load; the tables below record local measurements for
reference rather than universal claims.

## Environment

Recorded on macOS (Apple M5 Pro), Node.js `v24.22.1`, `vitest@3.2.6`,
`diff@8.0.4`, `fast-diff@1.3.0`, and `microdiff@1.6.0`, comparing baseline
commit `6626e44` with the current optimized build.

## Local measurements

### Text diff vs `diff` and `fast-diff` (`vs-diff.bench.ts`, ops/sec)

| Benchmark | Baseline `6626e44` | Current `neo.diff` | Competitor | vs Baseline | vs Competitor |
| --- | ---: | ---: | ---: | ---: | ---: |
| Line small (3 lines) | 1,810,400 | 3,494,097 | `diff`: 883,888 | 1.93× | 3.95× |
| Line medium (100 lines) | 172,616 | 328,106 | `diff`: 148,328 | 1.90× | 2.21× |
| Line large (1,000 lines) | 3,499 | 5,008 | `diff`: 709 | 1.43× | 7.06× |
| Word small (9 words) | 427,608 | 963,275 | `diff`: 197,865 | 2.25× | 4.87× |
| Word medium (100 words) | 176,773 | 258,050 | `diff`: 59,615 | 1.46× | 4.33× |
| Character small (19 chars) | 810,409 | 2,379,494 | `fast-diff`: 1,549,039 | 2.94× | 1.54× |
| Character medium (~170 chars) | 421,966 | 959,506 | `fast-diff`: 1,096,616 | 2.27× | 0.87× |
| Real-world code diff | 368,726 | 986,383 | `diff`: 227,764 | 2.68× | 4.33× |
| Real-world config diff | 416,384 | 938,193 | `diff`: 241,851 | 2.25× | 3.88× |

Note: `diffChars` validates ASCII / grapheme boundaries on every call, whereas `fast-diff` operates directly on raw UTF-16 code units.

### Object diff vs `microdiff` (`structured.bench.ts`, ops/sec)

| Benchmark | Baseline `6626e44` | Current `neo.diff` | `microdiff` `1.6.0` | vs Baseline | vs `microdiff` |
| --- | ---: | ---: | ---: | ---: | ---: |
| Small object (3 keys) | 6,904,165 | 9,928,176 | 7,672,975 | 1.44× | 1.29× |
| Nested object (2 levels) | 2,519,533 | 2,885,981 | 2,460,309 | 1.15× | 1.17× |
| Deeply nested (5 levels) | 2,114,731 | 2,931,840 | 2,343,019 | 1.39× | 1.25× |
| API response diff | 295,161 | 326,625 | 165,773 | 1.11× | 1.97× |
| Config object diff | 2,308,457 | 2,750,683 | 937,805 | 1.19× | 2.93× |

Small margins on tiny objects (such as 3-key objects) are within normal run-to-run variance.

### Scaling & hot-path regressions (`hot-paths.bench.ts`)

| Benchmark | Baseline `6626e44` | Current | Speedup |
| --- | ---: | ---: | ---: |
| Generate 10k sparse hunks across 100k lines (mean ms) | 1,203.44 ms | 670.50 ms | 1.79× |
| Apply 10k sparse hunks across 100k lines (ops/sec) | 168.63 | 222.62 | 1.32× |
| Backtrack 800 LCS matches (ops/sec) | 215,621 | 345,002 | 1.60× |
| Build one 100k-element Patience match run (ops/sec) | 72.19 | 105.58 | 1.46× |
| Tokenize 1 MB delimiter-free line (ops/sec) | 644.13 | 33,383 | 51.83× |
| Tokenize 1 MB delimiter-free sentence (ops/sec) | 577.69 | 22,206 | 38.44× |
| Diff dense 200k-element primitive array (ops/sec) | 297.61 | 682.64 | 2.29× |
| Diff 160k equal object-tree leaves (ops/sec) | 53.50 | 67.96 | 1.27× |

### Minified ESM entry sizes (`lpm run build`, raw / gzip)

| Entry | Baseline `6626e44` | Current | Gzip delta |
| --- | ---: | ---: | ---: |
| `dist/index.js` | 38,564 B / 12,717 B | 50,819 B / 16,526 B | +3,809 B |
| `dist/core/myers.js` | 2,517 B / 1,248 B | 9,628 B / 3,223 B | +1,975 B |
| `dist/core/patience.js` | 4,949 B / 2,034 B | 9,882 B / 3,701 B | +1,667 B |
| `dist/text/index.js` | 12,622 B / 4,308 B | 22,402 B / 7,421 B | +3,113 B |
| `dist/structured/index.js` | 24,838 B / 8,184 B | 33,530 B / 11,138 B | +2,954 B |
| `dist/patch/index.js` | 18,681 B / 6,699 B | 25,555 B / 9,359 B | +2,660 B |

## Run

```bash
lpm install
lpm run bench
```

For a less noisy comparison, run one benchmark file at a time:

```bash
./node_modules/.bin/vitest bench test/benchmarks/vs-diff.bench.ts --run
./node_modules/.bin/vitest bench test/benchmarks/structured.bench.ts --run
./node_modules/.bin/vitest bench test/benchmarks/algorithms.bench.ts --run
./node_modules/.bin/vitest bench test/benchmarks/hot-paths.bench.ts --run
```

Record the commit, Node.js version, operating system, CPU, and power mode when
publishing results. Compare the `hz`, `mean`, and sample-count columns emitted
by Vitest instead of combining measurements from different machines.

## Comparative matrix

| Benchmark file | neo.diff operation | Comparison |
| --- | --- | --- |
| `vs-diff.bench.ts` | Line diffs at 3, 100, and 1,000 lines | `diff.diffLines` |
| `vs-diff.bench.ts` | Word diffs at 9 and 100 words | `diff.diffWords` |
| `vs-diff.bench.ts` | Character diffs at two input sizes | `fast-diff` |
| `vs-diff.bench.ts` | Code and JSON-config line diffs | `diff.diffLines` |
| `structured.bench.ts` | Small, nested, and deeply nested object diffs | `microdiff` |
| `structured.bench.ts` | API-response and configuration object diffs | `microdiff` |
| `algorithms.bench.ts` | Myers, Patience, Histogram, and LCS | Other neo.diff algorithms |
| `hot-paths.bench.ts` | Sparse patch generation/application, common utilities, normalized Patience, tokenizers, and contiguous structured edits | Scaling regression baselines |

JSON serialization and array scenarios in `structured.bench.ts` remain
neo.diff-only because `microdiff` is an object diff and does not provide an
equivalent pretty-printed JSON or sequence-edit API.

## Interpreting results

- Myers is the default general-purpose algorithm and uses linear-space bisect
  reconstruction.
- Patience uses compact identity maps plus an O(n log n) anchor LIS, followed
  by Myers in unmatched regions. Custom comparators can provide a stable
  `key` option for linear-time unique matching. Comparators without a key
  fall back directly to Myers because arbitrary equality cannot safely key a
  Map without a quadratic uniqueness scan.
- Histogram builds one ordered chain of low-frequency anchors, then applies
  Myers only in gaps without anchors.
- LCS stores one byte of backtracking direction per quadratic cell and keeps
  only two rolling score rows. It is capped at 10,000,000 cells and should not
  be treated as the large-input default.

Benchmark speed does not establish diff quality or API equivalence. Validate
output reconstruction and edit semantics separately with the unit test suite.
