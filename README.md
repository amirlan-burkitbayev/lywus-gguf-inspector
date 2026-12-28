# Lywus GGUF Inspector

An experimental, dependency-free, local command-line utility for inspecting GGUF files before attempting to use them. It does not load models, execute inference, access the network, or modify input files. Designed as a standalone project, with no dependency on the Lywus application.

## Quick start

Requires Node.js 22 or later. No npm install is needed.

```sh
node cli.mjs -- model.gguf
node cli.mjs --sha256 -- model.gguf
node cli.mjs --expect-sha256 YOUR_64_HEX_DIGIT_HASH -- model.gguf
node cli.mjs --split-set -- model-00001-of-00002.gguf model-00002-of-00002.gguf
node --test
```

Use `--` before paths, especially filenames beginning with a dash. Use `--help` for a short summary. Reports go to stdout as JSON. Input errors go to stderr as a JSON object with an `error` field. A digest mismatch still prints the report with `hashMatches: false`. The two hash flags are mutually exclusive. Exit status: `0` inspected successfully (or expected hash matched); `2` malformed, unsupported, unreadable, or outside documented bounds; `3` expected hash mismatch.

## What it reports

- GGUF version 3 (little-endian), file size, metadata/tensor counts, alignment, and tensor data start.
- Selected architecture, model name, context and attention configuration, file-type code, and split metadata when present.
- Numeric type histogram and `tensorBytesChecked`, the decimal sum of declared storage bytes excluding padding. See the [37 pinned GGML layouts and formulas](LAYOUTS.md).
- Optional streaming SHA-256 and exact comparison to a caller-supplied digest. A matching digest does not establish origin, license, safety, or authenticity unless the reference itself is trustworthy.

## Reading range diagnostics

The inspector uses BigInt for shapes, products, offsets and exclusive ends. It limits the element count to signed 64 bits and byte counts and absolute ends to unsigned 64 bits. Files must fit in JavaScript's safe integer range. Tensor positions in errors are one-based directory indices. Ranges are sorted by start for overlap checks. Adjacent ranges, aligned gaps, out-of-order entries and an unpadded final tensor are accepted. The reference reader can require tighter packing and final padding.

Exit 2 includes a JSON `code`. The first failed check stops inspection.

| Code | Interpretation |
| --- | --- |
| `TRUNCATED_TENSOR` | A start or exclusive end exceeds the available data. Check file length. |
| `OVERLAPPING_TENSORS` | Two declared storage intervals intersect, including equal starts. |
| `RANGE_OVERFLOW` | Shape, byte count or absolute end exceeds the arithmetic profile. |
| `MALFORMED_GGUF` | Structural error such as a partial quantization row or unaligned offset. |
| `UNKNOWN_TENSOR_TYPE`, `UNKNOWN_METADATA_TYPE` | No definition at the pinned revision. Never guess a size from adjacent offsets. |
| `UNSUPPORTED_LAYOUT`, `UNSUPPORTED_FORMAT` | Removed layout or unsupported profile, version or byte order. This alone does not establish corruption. |
| `INSPECTION_LIMIT` | A resource bound was reached. |

Other input and filesystem errors can carry `INPUT_ERROR`, `INPUT_CHANGED` or a Node error code.

## Deliberate limitations

`HEADER_INSPECTED` is not a GGUF conformance certificate. The inspector checks declared byte extents against the observed file size. It cannot detect wrong weights, missing data masked by padding, sparse holes or substituted contents. `tensorPayloadVerified` stays false. Metadata is untrusted and may be false. All strings are checked for UTF-8. Values longer than 4,096 UTF-16 code units are summarized. Numeric array values are skipped without semantic checks. Selected metadata has a per-file 1 MiB budget counting twice the key bytes, 128 bytes per entry and the UTF-8 bytes of displayed strings. Escaped JSON can be larger. Do not use the result as a model admission or execution gate.

The inspector may refuse otherwise valid files outside its conservative profile: unsupported versions/byte order, headers over 128 MiB, more than 100,000 metadata entries or tensors, more than 2,000,000 aggregate array elements, strings over 4 MiB, nested arrays deeper than 12, alignments other than powers of two from 8 through 65,536, or duplicate tensor offsets. Reads are bounded, but the tool is not a sandbox. Optional hashing reads the complete file and can take substantial time; ordinary inspection may read ahead up to 64 KiB. Modification checks detect common concurrent changes, not adversarial coordinated rewrites. Inspect stable local regular files only and handle untrusted input in a suitable isolated environment.

## Development

Run `node --test`. Tests create synthetic GGUF byte fixtures; no model weights are included or downloaded. Windows and Linux/macOS qualification is tracked separately; do not assume support on platforms not actually tested.

See the [pinned specification and implementation differences](LAYOUTS.md#inspection-profile). Independent implementation, not affiliated with ggml or llama.cpp.

## Project status

v0.2.0-rc.1 passed 33 synthetic tests on Windows x64 with Node.js 24.22.3 and 26.13.1. See [qualification evidence](QUALIFICATION.md) for reproduction steps and remaining gaps. Stable version 0.1.1 remains unchanged. Source is available under the [MIT License](LICENSE). The package is intentionally marked private in `package.json` to prevent accidental npm publication; run it directly from source.

For the current scope and open engineering work, see [ROADMAP.md](ROADMAP.md), [CHANGELOG.md](CHANGELOG.md), and [SECURITY.md](SECURITY.md). Real-world feedback and reproducible, non-sensitive fixtures are welcome. No adoption numbers or production deployment claims are asserted.

## Checking a split set

Each shard passes the same extent checks before split metadata is combined. Supply all standard split GGUF shards explicitly. The inspector checks zero-based shard ordinals, exact shard count, declared total tensor count, unique tensor names and consistency of architecture metadata when present. The profile expects uint16 split.no/count and int32 split.tensors.count, as written by the public llama.cpp splitter. At most 256 shards and 200,000 aggregate tensors are supported. Unordered paths are accepted. `--sha256` optionally hashes each input; it does not verify hashes against a trusted manifest. Single-file `--expect-sha256` is not accepted in this mode.

`SPLIT_METADATA_CONSISTENT` is not proof of shared origin, authenticity, or runtime compatibility. Distinct model sets with matching metadata and nonoverlapping tensor names could still appear consistent; files are inspected separately, not atomically. No shard discovery, merging, launch, or authoritative manifest verification is performed.

Reference: [llama.cpp gguf-split](https://github.com/ggml-org/llama.cpp/tree/master/tools/gguf-split).

For example, to check two local files in reverse order and record both digests, run

```sh
node cli.mjs --split-set --sha256 -- second.gguf first.gguf
```

Look for `parts` sorted by zero-based `ordinal`. The first part in this example has `inputIndex: 1` if the second argument declares ordinal 0. Errors use one-based positions, so `Input 2` refers to that same argument. `totalFileBytes` is a decimal string to preserve precision.

A count mismatch means you should check the supplied list against the declared count. A duplicate ordinal can mean you passed the same file twice. A metadata-only first shard is accepted. Architecture may be absent, in which case only supplied values are compared. Other descriptive metadata, including model names, is outside the comparison. Never infer common origin from a passing report.
