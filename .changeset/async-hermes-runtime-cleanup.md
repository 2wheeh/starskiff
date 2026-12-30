---
"starskiff": patch
---

Made `hermes` (exported from `starskiff/hermes`) setup commands asynchronous, cancellable, and bounded by the instance timeout, with per-attempt cleanup isolation, inherited-pipe drain timeouts, and readiness exit handling. `hermes` now also serializes `config.toml` via `smol-toml` and validates `gasPrice` as a non-negative finite number.
