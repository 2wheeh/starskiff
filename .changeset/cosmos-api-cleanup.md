---
"starskiff": minor
---

**Breaking:** Removed `findFreePorts` and `PortSet` from the package root export (omitted ports are auto-allocated on `start()`).

Follow-ups to the layered Cosmos/EVM API:
- Widened `AccountDerivation` (`type: string`, optional `pkTypeUrl`), exposed `ChainContext.derivation`, and validated derivation type and non-blank `pkTypeUrl` in `Evm.cosmos`, `Evm.ethermint`, and `generateHermesConfig`.
- Rejected conflicting `--evm.evm-chain-id` start args on `defaultChainId` and `allowChainIdOverride: false` chains (even with no resolved chain ID), and parsed/validated `cronosd` EVM chain ID from Ethermint `chainId`.
- Updated `patchDenom` to patch `gov.deposit_params` and `gov.params` independently, kept `xrplevm` `initial_height` string-encoded after user patches, dropped `marood`'s redundant `seedDenomMetadata: false` workaround, removed duplicate `patch` from `DeclarativeExtension`, and prevented void extensions from widening instance types.
