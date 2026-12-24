---
"starskiff": patch
---

Updated `Instance.marood` for maroo v0.12: only patch `okrw.params.mint_denom` when present on legacy genesis (removed in maroo v0.12), remove Osaka-native P256 (`0x0100`) from `Instance.marood.defaultPrecompiles`, and refresh `Instance.marood.preinstalls` ERC-4337 EntryPoint runtimes.
