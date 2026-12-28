# Changelog

## Unreleased

- Compare typed metadata and tensor directories with `--diff`, deterministic JSON and bounded change details.
- Check declared tensor extents with pinned GGML layouts. Reject truncated, overlapping and overflowing ranges. Classify unknown and unsupported inputs separately.
- Restrict alignment and tensor names to the documented profile and recognize hyphenated architecture keys.

## 0.2.0-rc.1

- Inspect explicitly listed shards, check split fields and unique tensor names, and optionally hash each file.
- Preserve leading BOM characters, check discarded strings for UTF-8, bound selected metadata and escape terminal controls.
- Identify failing inputs, reject conflicting hash options, non-string expectations and explicit UNC/device prefixes.
- Added Windows synthetic [qualification evidence](QUALIFICATION.md). Stable release remains 0.1.1.

## 0.1.1

- Added synthetic regressions for truncated headers, nested-array limits, split metadata, multi-buffer hashing and invalid inputs.
- Added security and contribution documentation and a public engineering roadmap.
- No runtime or model compatibility claims added; the inspector still only assesses a bounded subset of header structure.

## 0.1.0

- First experimental source version: offline GGUF header inspection, selected metadata, tensor offset checks and optional streaming SHA-256.
- Initial 12 synthetic regression cases passed on Windows with Node.js 26.13.1.
