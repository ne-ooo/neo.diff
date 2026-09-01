# Benchmarks

The benchmark suite measures competitors and neo.diff in the same Vitest
process, using the same inputs. Throughput is intentionally not copied into
this file because results depend on the CPU, Node.js version, power mode, and
other processes running on the host.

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
