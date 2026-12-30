---
"starskiff": minor
---

**Breaking:** Updated `Instance.marood` for maroo v0.13 and the `maroo-testnet-2` reset:

- Updated `Instance.marood.networks.testnet` from `maroo_450815-1` / EVM chain ID `450815` to `maroo-testnet-2` / EVM chain ID `4100101`. Supply a fresh Privacy V4 `privacyGenesis` bound to `maroo-testnet-2` when running the default testnet preset.
- Migrated Maroo precompile (`OKRW`, `PCL`, `EAS`, `Agent`, `Privacy`), Privacy contract-policy owner, and EAS preinstall/module addresses from the `0x1000…` prefix to `0x0410…`, and refreshed `Instance.marood.preinstalls` (recompiled EAS and ERC-4337 EntryPoint v0.6/v0.8/v0.9 runtimes).
- `Instance.marood` targets maroo v0.13 and locks `evmChainId` per `network` preset, so callers still targeting maroo v0.12 (including testnet `450815`) should stay on `starskiff@0.9.x`.
