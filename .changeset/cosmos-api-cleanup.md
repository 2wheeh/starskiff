---
"starskiff": minor
---

**Breaking:** Removed `findFreePorts` and `PortSet` from the package root export (omitted ports are auto-allocated on `start()`), and moved `hermes`, `generateHermesConfig`, and `HermesParameters` to the `starskiff/hermes` subpath export.

Migrate `Instance.hermes` imports to `starskiff/hermes`:

```diff
-import { Instance } from 'starskiff'
-const relayer = Instance.hermes({ channels: [[chainA, chainB]], mnemonic })
+import { hermes } from 'starskiff/hermes'
+const relayer = hermes({ channels: [[chainA, chainB]], mnemonic })
```

Follow-ups to the layered Cosmos/EVM API:
- Widened `AccountDerivation` (`type: string`, optional `pkTypeUrl`), exposed `ChainContext.derivation`, and validated derivation type and non-blank `pkTypeUrl` in `Evm.cosmos`, `Evm.ethermint`, and `generateHermesConfig`.
- Rejected conflicting `--evm.evm-chain-id` start args on `defaultChainId` and `allowChainIdOverride: false` chains (even with no resolved chain ID), and parsed/validated `cronosd` EVM chain ID from Ethermint `chainId`.
- Updated `patchDenom` to patch `gov.deposit_params` and `gov.params` independently, kept `xrplevm` `initial_height` string-encoded after user patches, dropped `marood`'s redundant `seedDenomMetadata: false` workaround, removed duplicate `patch` from `DeclarativeExtension`, and prevented void extensions from widening instance types.

API simplification:
- Unified `ChainConfig` (passing plain config objects or dynamic extensions to `.extend(configOrExtension)`), shrunk `ChainPlan` to 5 methods (`configure`, `addPort`, `requireUrl`, `context`, `validateStartArgs`), and replaced 3-layer overrides and `.withMeta()` with `Cosmos.define({ omit, meta })`.
- Added `preinstalls` (cloned per genesis) and `denomMetadata` directly to `Evm.cosmos` (removing `seedDenomMetadata`), removed unused `InstanceStartOptions` and duplicate `*Source` type aliases, and explicitly unset `runtime.unsetEnvironment` keys against `tinyexec`'s `process.env` merge.
- **Breaking (`marood`):** Clean-broke `Instance.marood` to maroo v0.12 by dropping the legacy `okrw.params.mint_denom` genesis fallback while preserving the split `bondDenom`/`feeDenom` model and presets.
