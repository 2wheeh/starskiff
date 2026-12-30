---
"starskiff": patch
---

Made `Instance.hermes` setup commands asynchronous, cancellable, and bounded by the instance timeout, with per-attempt cleanup isolation and readiness exit handling. `Instance.hermes` now also serializes `config.toml` via `smol-toml` and validates `gasPrice` as a non-negative finite number.
