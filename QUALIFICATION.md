# Advanced inspector qualification

Development baseline `079c169a0f7056613c2ade480bdb44ce4d02eeae`. The package version remains unchanged. This is an unreleased source candidate. See [layout sources and profile](LAYOUTS.md) for the pinned GGML definitions at `96585a55b40f7262bffabb0093e13ed3de24f4e7` and GGUF specification at `1b7fc2e968acd728a254926a97e673ce375e0942`.

## Reproduction

From the source root on each installed runtime, run

```sh
node -p "process.platform + ' ' + process.arch + ' ' + process.version"
node --test
node cli.mjs --help
```

The following results were observed on Windows x64 with local synthetic fixtures. No skipped tests.

| Source | Node 24.22.3 | Node 26.13.1 |
| --- | --- | --- |
| Baseline, this run | Not rerun | 33/33 |
| Range gate [96287a3](https://github.com/amirlan-burkitbayev/lywus-gguf-inspector/commit/96287a3ff213ac560f0966af306c5039e369c31e) | 42/42 | 42/42 |
| Comparison gate, this revision | 48/48 | 48/48 |

The [original 33 tests](test/inspect.test.mjs) remained unchanged. [Range regressions](test/ranges.test.mjs) use independent byte expectations for 37 layouts, exact EOF and one byte short, invalid rows, overflow, overlap, profile boundaries and unknown codes. [Comparison regressions](test/diff.test.mjs) cover metadata encoding, ordering, type and shape changes, array contents, output caps, terminal safety, exit codes and errors. During development a test compared a nested Error with a plain object. Its assertion now checks the actual cause code.

## Independent review

Correctness and defensive security reviewers passed the range gate before comparison work began. Reviewers reported 3,840 two-tensor boundary cases and 2,000 seeded mixed-layout directories against independent in-memory checks. A source reviewer checked C and Python storage definitions. The second review passed for header comparison, including all 13 metadata value types, large arrays, output bounds, invalid inputs and sequential file handling. These additional reviewer checks are separate from the reproducible suite totals.

Some Windows tool invocations exited with `0xC0000005` without diagnostic output, including a documentation write and a reviewer invocation. Retries succeeded. Cause unknown. No crash was observed in the final two suite runs. No CI, native loader, model files, performance qualification, Node 22 or other platforms were tested. Declared extent checks do not verify payloads. Matching header comparisons cannot establish file identity.

---

# v0.2.0-rc.1 synthetic qualification

The public development branch started at `6eb1aaf7ff60aef2c923a8cb8870aab4eea65028`. Run the following from the root of the candidate revision using an existing Node installation. No install, network, model or CI service is needed. The suite creates and removes temporary synthetic files.

```sh
git rev-parse HEAD
node -p "process.platform + ' ' + process.arch + ' ' + process.version"
node --test
node cli.mjs --help
```

## Observed results

Windows x64, Node.js 26.13.1 and 24.22.3. Baseline and pre-fix checks used 26.13.1. The original 21 tests passed. Before fixes, 6 of 29 tests failed with the first eight additional cases. The final suite passed 33 of 33 with no skips on both runtimes at f16c7f3328e91fa94e527bdb036938a25256f48a. This evidence update changes documentation only. The test file is [test/inspect.test.mjs](test/inspect.test.mjs).

| Area | Evidence |
| --- | --- |
| Split checks | Out-of-order input, metadata-only first shard, missing paths, declared count gaps, invalid and repeated ordinals, duplicate names, architecture and type conflicts, inconsistent totals |
| Binary parsing | Truncation at each byte inside a synthetic header, unsupported byte order, boolean and UTF-8 failures, exact BOM handling, nesting, alignment and offset errors |
| Limits | 256 real synthetic files and rejection of 257 inputs, 200,000 aggregate names and one over using in-memory reports, 2,000,000 array items across keys and one over, metadata count and selected output budget |
| Hash and I/O | One-shot reference versus streamed SHA-256 across the 1 MiB boundary, uppercase expectation, exit 3 mismatch, per-input digests after sorting, bytes and mtime unchanged, CLI hashing with Node filesystem writes denied |
| CLI | JSON on separate streams, exit 2 errors, input positions, mutually exclusive options, escaped controls |

Independent correctness, security and reliability reviews identified BOM normalization, skipped malformed strings, excessive JSON expansion, terminal controls, network path prefixes, digest coercion and ambiguous diagnostics. Regression cases cover these findings. Explicit path prefix tests use incomplete prefixes, without contacting a server.

## Scope

Synthetic Windows evidence only. No Linux, macOS, other Node versions, real model interoperability, performance, adversarial concurrent rewrites or exhaustive memory testing. The 128 MiB header bound is a parsing limit, not a process memory cap. Hashing reads every byte and the set is inspected sequentially. No trusted manifest, shared identity, tensor payload or inference readiness is verified.
