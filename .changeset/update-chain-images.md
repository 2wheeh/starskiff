---
'starskiff': patch
---

Update `Instance.evmd.defaultImage` to cosmos/evm v0.8.0 (Cosmos SDK v0.55.2, CometBFT v0.40.1, ibc-go v11.3.0), `Instance.seid.defaultImage` to Sei v6.8.1, and `Instance.thornode.defaultImage` to THORChain v3.22.4, align `Instance.evmd.defaultPrecompiles` with v0.8.0 `AvailableStaticPrecompiles` (removing P256 `0x0000000000000000000000000000000000000100`), and patch `staking.params.key_rotation_fee.denom` during genesis denom patching for Cosmos SDK v0.55+ validation.
