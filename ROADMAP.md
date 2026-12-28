# Roadmap

This is a proposed engineering backlog, not a delivery guarantee. Contributions and real-world bug reports are welcome.

## Completed scope

- Bounded offline GGUF v3 little-endian header inspection.
- Selected metadata, raw tensor type counts, offset checks and optional SHA-256.
- Synthetic malformed-input and CLI regression tests.
- Explicit split-set checks and per-file digests tested with synthetic Windows fixtures.

## Open work

- Qualify supported Node versions on Windows, Linux and macOS with repeatable evidence.
- Test authorized real-world GGUF artifacts and report exact file revision and limitations without distributing model weights.
- Extend checks to full tensor byte ranges only where precise type layouts are verified; preserve explicit unknown states for unsupported types.
- Check interoperability with upstream split files and evaluate trusted shard identity/manifests without claiming inference readiness.
- Keep parser resource bounds, error reporting and security guidance current as the public GGUF specification evolves.

The open-source tool will remain independently functional for file inspection. It is not an AI coding agent and does not include a proprietary model, agent orchestration, remote execution or an integrated editor.
