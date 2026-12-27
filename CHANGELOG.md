# Changelog

## 0.2.0-dev (unqualified)

- Proposed explicit split-set metadata consistency check, duplicate tensor detection across shards and optional per-file hashing.
- Added synthetic integration and CLI tests, not yet executed. The stable version remains 0.1.1 until qualification.

## 0.1.1

- Added synthetic regressions for truncated headers, nested-array limits, split metadata, multi-buffer hashing and invalid inputs.
- Added security and contribution documentation and a public engineering roadmap.
- No runtime or model compatibility claims added; the inspector still only assesses a bounded subset of header structure.

## 0.1.0

- First experimental source version: offline GGUF header inspection, selected metadata, tensor offset checks and optional streaming SHA-256.
- Initial 12 synthetic regression cases passed on Windows with Node.js 26.13.1.
