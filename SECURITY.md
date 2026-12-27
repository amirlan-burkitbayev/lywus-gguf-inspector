# Security

## Scope

This experimental inspector reads untrusted GGUF header structures and optionally streams the file for a SHA-256 hash. It cannot establish the safety, provenance, authenticity, or full structural validity of a model. It does not execute model code or use the network.

Run it on stable local files, in a suitably restricted environment when the input is untrusted. Never use `HEADER_INSPECTED` as an authorization to import or run a model. There is no production support SLA.

## Reporting

If GitHub private vulnerability reporting is available for this repository, use that channel for sensitive reports. Otherwise open a non-sensitive issue describing the affected version and request a private contact method before posting exploit details. Do not include secrets, proprietary model weights, personal information or confidential paths.

Include the platform, Node version, expected versus actual behavior, and a minimal synthetic fixture where practical. Maintainers prioritize crash, resource exhaustion, misleading verification and out-of-bounds parsing defects.
