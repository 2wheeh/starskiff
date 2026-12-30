# starskiff

## 0.10.1

### Patch Changes

- [#93](https://github.com/2wheeh/starskiff/pull/93) [`c9c2ee6`](https://github.com/2wheeh/starskiff/commit/c9c2ee6a6b93cbec4a40067964e801d1c0fb2e7a) Thanks [@2wheeh](https://github.com/2wheeh)! - Updated `Instance.marood` documentation, JSDoc, and preinstall metadata references to target maroo v0.14.

## 0.10.0

### Minor Changes

- [#67](https://github.com/2wheeh/starskiff/pull/67) [`eb0ecc4`](https://github.com/2wheeh/starskiff/commit/eb0ecc4a04e41471f9abbc65ac900355aa7bb6b9) Thanks [@2wheeh](https://github.com/2wheeh)! - **Breaking:** Removed `findFreePorts` and `PortSet` from the package root export (omitted ports are auto-allocated on `start()`), and moved `hermes` and `HermesParameters` from `Instance` to the `starskiff/hermes` subpath export (alongside `generateHermesConfig`).
  
  ```diff
  -import { Instance } from 'starskiff'
  -const relayer = Instance.hermes({ channels: [[chainA, chainB]], mnemonic })
  +import { hermes } from 'starskiff/hermes'
  +const relayer = hermes({ channels: [[chainA, chainB]], mnemonic })
  ```
  
  **Breaking (`Instance.define`):** Changed low-level `Instance.define` `start` handlers from `(options, context)` to a single `context: Instance.StartContext` argument (`{ emitter, signal, setEndpoint, setStartDiagnostics, status }`), and removed `InstanceStartOptions`.
  
  ```diff
   const custom = Instance.define(() => ({
     name: 'custom',
     host: 'localhost',
     port: 3000,
  -  async start({ port }, { emitter, signal }) {
  +  async start({ emitter, signal, setEndpoint, setStartDiagnostics, status }) {
       // ...
     },
     async stop() {},
   }))
  ```
  
  **Breaking (types):** Cleaned up `Instance` namespace type names by dropping the redundant `Instance` prefix (`Instance.Instance` → `Instance.Base`, `Instance.InstanceOptions` → `Instance.Options`, `Instance.InstanceStatus` → `Instance.Status`, `Instance.InstanceDefinition` → `Instance.Definition`, `Instance.InstanceFactory` → `Instance.Factory`, `Instance.InstanceStartContext` → `Instance.StartContext`, `Instance.InstanceStopContext` → `Instance.StopContext`, `Instance.InstanceStartDiagnostics` → `Instance.StartDiagnostics`), moved root `EventTypes` (and `Instance.EventTypes`) to `Instance.Events`, moved `Instance.EvmPreinstall` to `Evm.Preinstall`, made `Evm.CosmosEvmParameters` non-generic (migrate `Evm.CosmosEvmParameters<false>` to `Omit<Evm.CosmosEvmParameters, 'evmChainId'>`), removed `displayDenom`, `currencySymbol`, and `currencyName` from `Cosmos.ChainDefaults` and `Cosmos.ChainContext` (migrate to `Evm.cosmos({ denomMetadata: { display, symbol, name } })`), and removed duplicate `Instance.*Source` aliases and unused internal helper type exports (`Cosmos.DeclarativeExtension`, `Cosmos.DeepPartial`, `Cosmos.DistributiveOmit`, `Evm.DefiniteChainIdOption`, `Evm.MaybeChainIdOption`).
  
  ```diff
  -import type { EventTypes, Evm, Instance } from 'starskiff'
  -type Opts = Instance.InstanceOptions
  -type State = Instance.InstanceStatus
  -type Preinstall = Instance.EvmPreinstall
  -type LockedEvmParams = Evm.CosmosEvmParameters<false>
  +import type { Evm, Instance } from 'starskiff'
  +type Events = Instance.Events
  +type Opts = Instance.Options
  +type State = Instance.Status
  +type Preinstall = Evm.Preinstall
  +type LockedEvmParams = Omit<Evm.CosmosEvmParameters, 'evmChainId'>
  ```
  
  **Breaking (`Cosmos` / `Evm` composition):** Unified declarative presets under `Cosmos.ChainConfig`, shrunk `ChainPlan` to 5 methods (`configure`, `addPort`, `requireUrl`, `context`, `validateStartArgs`), removed `.withMeta()`, `Cosmos.extension(configObject)`, 3-layer `plan.override`, and dynamic `OmitParams`/`__omitParams` on `Cosmos.Extension`/`Cosmos.extension`. Pass static `omit` and `meta` to `Cosmos.define({ omit, meta })`, pass plain config objects directly to `.extend(config)`, and pass a setup function to `Cosmos.extension(setup)` (non-function inputs now throw). Added `preinstalls` (cloned per genesis) and `denomMetadata` directly to `Evm.cosmos(...)`, removing `seedDenomMetadata`.
  
  ```diff
  -const chain = Cosmos.define({ name: 'demo', binary: 'demod' })
  -  .extend(Cosmos.extension({ configToml: { 'consensus.timeout_commit': '200ms' } }))
  -  .withMeta({ tag: 'v1' })
  +const chain = Cosmos.define({
  +  name: 'demo',
  +  binary: 'demod',
  +  omit: ['extraValidators'],
  +  meta: { tag: 'v1' },
  +}).extend({
  +  configToml: { 'consensus.timeout_commit': '200ms' },
  +})
  ```
  
  **Breaking (`marood`):** Clean-broke `Instance.marood` to maroo v0.12 by dropping the legacy `okrw.params.mint_denom` genesis fallback while preserving the split `bondDenom`/`feeDenom` model and presets.
  
  **Breaking (strict construction and start validation):**
  - Rejected duplicate extension instance properties at compile time and runtime (including `__proto__` and numeric/string key collisions), and prevented extension objects carrying `setup` from matching the declarative `.extend(config)` overload.
  - Rejected empty/whitespace, `'__proto__'`, and duplicate port names in `plan.addPort`.
  - Rejected `meta.defaultImage` and `meta.__proto__` shadowing (alongside `extend` and intrinsic `Function` keys) in `Cosmos.define({ meta })`.
  - Rejected user `patch.configToml` and `patch.appToml` overrides targeting managed port listener keys (`rpc.laddr`, `p2p.laddr`, `rpc.pprof_laddr`, `rpc.pprof-laddr`, `api.address`, `grpc.address`, `grpc-web.address`, `json-rpc.address`, `evm.http_port`, etc.) or their ancestor paths; configure `ports.<name>` instead.
  - Added `appTomlKeys` to `Evm.endpoint(...)` (and `configTomlKeys`/`appTomlKeys` options to `plan.addPort(...)`) so custom listener mappers declare their managed keys; `'json-rpc.address'` is always protected when `Evm.endpoint`'s `appToml` is omitted.
  - Eagerly validated `hermes()` `channels` (non-empty `[chainA, chainB]` pairs, no self-relay, non-empty/trimmed/unique `chainId`), `telemetryPort`, and `gasPrice` at construction time while keeping RPC and gRPC port validation deferred to config generation / `start()` for auto-allocated chains.
  - Switching from Cosmos derivation to a non-Cosmos derivation (such as `'ethermint'`) via `derivation: { type: ... }` now requires an explicit `hdPath` (previously defaulted to coin type 60).
  - A configured split `feeDenom` default now survives a caller's `denom` override (single-denom chains still follow `denom`).
  - Passing a parameter excluded via `Cosmos.define({ omit })`, registering multiple distinct `validators` hooks on one chain, or passing an explicit `evmChainId` when `allowChainIdOverride: false` now throws synchronously at construction time.
  - Conflicting extension `defaults` now throw synchronously at construction time for `Instance.thornode` (`denom`, `feeDenom`, `prefix`) and `Instance.marood` (`feeDenom`) instead of silently preserving forced chain constants.
  
  Fixes and behavioral updates:
  - Isolated stale/timed-out start attempts in `Instance.define` (per-attempt emitter, diagnostics, endpoint updates, and cleanup) and made `stop()` / `[Symbol.asyncDispose]()` idempotent on `idle` and `stopped` instances.
  - Widened `AccountDerivation` (`type: string`, optional `pkTypeUrl`), exposed `ChainContext.derivation`, and validated derivation type and non-blank `pkTypeUrl` in `Evm.cosmos`, `Evm.ethermint`, and `generateHermesConfig`.
  - Rejected conflicting `--evm.evm-chain-id` start args on `defaultChainId` chains and rejected `--evm.evm-chain-id` on `allowChainIdOverride: false` chains even when no chain ID is resolved, and parsed/validated `cronosd` EVM chain ID from Ethermint `chainId`.
  - Updated `patchDenom` to patch `gov.deposit_params` and `gov.params` independently, kept `xrplevm` `initial_height` string-encoded after user patches, removed duplicate `patch` from declarative configs, prevented void extensions from widening instance types, and explicitly unset `runtime.unsetEnvironment` keys against `tinyexec`'s `process.env` merge.

- [#91](https://github.com/2wheeh/starskiff/pull/91) [`411c517`](https://github.com/2wheeh/starskiff/commit/411c5176901aa2b43206d654f6f8138d4f342c7d) Thanks [@2wheeh](https://github.com/2wheeh)! - **Breaking:** Updated `Instance.marood` for maroo v0.13 and the `maroo-testnet-2` reset:
  
  - Updated `Instance.marood.networks.testnet` from `maroo_450815-1` / EVM chain ID `450815` to `maroo-testnet-2` / EVM chain ID `4100101`. Supply a fresh Privacy V4 `privacyGenesis` bound to `maroo-testnet-2` when running the default testnet preset.
  - Migrated Maroo precompile (`OKRW`, `PCL`, `EAS`, `Agent`, `Privacy`), Privacy contract-policy owner, and EAS preinstall/module addresses from the `0x1000…` prefix to `0x0410…`, and refreshed `Instance.marood.preinstalls` (recompiled EAS and ERC-4337 EntryPoint v0.6/v0.8/v0.9 runtimes).
  - `Instance.marood` targets maroo v0.13 and locks `evmChainId` per `network` preset, so callers still targeting maroo v0.12 (including testnet `450815`) should stay on `starskiff@0.9.x`.

### Patch Changes

- [#66](https://github.com/2wheeh/starskiff/pull/66) [`421a169`](https://github.com/2wheeh/starskiff/commit/421a169cf4b3a6971a4180866920332ec45a85a3) Thanks [@2wheeh](https://github.com/2wheeh)! - Made `hermes` (exported from `starskiff/hermes`) setup commands asynchronous, cancellable, and bounded by the instance timeout, with per-attempt cleanup isolation, inherited-pipe drain timeouts, and readiness exit handling. `hermes` now also serializes `config.toml` via `smol-toml` and validates `gasPrice` as a non-negative finite number.

- [#59](https://github.com/2wheeh/starskiff/pull/59) [`944e850`](https://github.com/2wheeh/starskiff/commit/944e850f116a789a291adef990fee66906f2aabe) Thanks [@2wheeh](https://github.com/2wheeh)! - Update `Instance.evmd.defaultImage` to cosmos/evm v0.8.0 (Cosmos SDK v0.55.2, CometBFT v0.40.1, ibc-go v11.3.0), `Instance.seid.defaultImage` to Sei v6.8.1, and `Instance.thornode.defaultImage` to THORChain v3.22.4, align `Instance.evmd.defaultPrecompiles` with v0.8.0 `AvailableStaticPrecompiles` (removing P256 `0x0000000000000000000000000000000000000100`), and patch `staking.params.key_rotation_fee.denom` during genesis denom patching for Cosmos SDK v0.55+ validation.

## 0.9.0

### Minor Changes

- [#60](https://github.com/2wheeh/starskiff/pull/60) [`bacdc47`](https://github.com/2wheeh/starskiff/commit/bacdc47772808866b5a1360bafc7189e529b77da) Thanks [@2wheeh](https://github.com/2wheeh)! - **Breaking:** Replaced `cosmosBase` and `cosmosEvmBase` with layered `Cosmos` and `Evm` namespaces, unified per-chain file patching under `patch`, switched omitted ports to auto-allocation on `start()`, replaced `relayerHints` with `derivation`, and moved chain constants onto their `Instance.*` factories.
  
  Migrate custom chain definitions from `cosmosBase` / `cosmosEvmBase` to `Cosmos.define(...)` and `.extend(Evm.*)`:
  
  ```diff
  -import { Instance, cosmosBase, cosmosEvmBase } from 'starskiff'
  -
  -const myevmd = Instance.define((params) =>
  -  cosmosEvmBase({ binary: 'myevmd', name: 'myevmd', ...params }),
  -)
  +import { Cosmos, Evm } from 'starskiff'
  +
  +const myevmd = Cosmos.define({
  +  name: 'myevmd',
  +  binary: 'myevmd',
  +  defaultImage: 'ghcr.io/org/myevmd:v1.0.0',
  +  defaults: { chainId: 'myevm_12345-1', denom: 'atoken', prefix: 'my', decimals: 18 },
  +}).extend(Evm.cosmos({ chainId: 12345 }))
  ```
  
  Migrate instance parameters (`*Port`, `relayerHints`, `patchGenesis`) to `ports`, `derivation`, and `patch`, and read URL getters (`rpcUrl`, `grpcUrl`, `apiUrl`, `evmUrl`) after `await instance.start()` unless explicit ports are passed:
  
  ```diff
   const chain = Instance.xplad({
  -  rpcPort: 26657,
  -  evmPort: 8545,
  -  relayerHints: { pkTypeUrl: '/ethermint.crypto.v1.ethsecp256k1.PubKey' },
  -  patchGenesis: (g) => {
  -    g.app_state.gov.params.voting_period = '5s'
  -    return g
  -  },
  +  ports: { rpc: 26657, evm: 8545 },
  +  derivation: { pkTypeUrl: '/ethermint.crypto.v1.ethsecp256k1.PubKey' },
  +  patch: {
  +    genesis: { app_state: { gov: { params: { voting_period: '5s' } } } },
  +    configToml: { 'consensus.timeout_commit': '500ms' },
  +  },
   })
  ```
  
  Migrate root chain constants and `findFreePorts()` keys (`rpcPort` → `rpc`, `evmPort` → `evm`, etc.) to factory metadata (`Instance.xplad.defaultImage`, `Instance.xplad.defaultPrecompiles`, `Instance.marood.networks`, `Instance.marood.preinstalls`). `patchMaroodGenesis` is no longer exported from the package root, and missing required TOML keys now throw instead of warning (`smol-toml` is added as a runtime dependency).

### Patch Changes

- [#71](https://github.com/2wheeh/starskiff/pull/71) [`8d85922`](https://github.com/2wheeh/starskiff/commit/8d859227a0ebabbbecf88819b59b6d1f548a4ad7) Thanks [@2wheeh](https://github.com/2wheeh)! - Updated `Instance.marood` for maroo v0.12: only patch `okrw.params.mint_denom` when present on legacy genesis (removed in maroo v0.12), remove Osaka-native P256 (`0x0100`) from `Instance.marood.defaultPrecompiles`, and refresh `Instance.marood.preinstalls` ERC-4337 EntryPoint runtimes.

## 0.8.3

### Patch Changes

- [#57](https://github.com/2wheeh/starskiff/pull/57) [`668630b`](https://github.com/2wheeh/starskiff/commit/668630b67b15fa39ff7dc318a373ca47b3f1f0e1) Thanks [@2wheeh](https://github.com/2wheeh)! - Update default official chain images to Gaia v29.2.0, Sei v6.8.0, XRPL EVM v11.5.0, MANTRA v8.9.0-pre.4, XPLA v1.15.0, and THORChain v3.21.5.

- [#55](https://github.com/2wheeh/starskiff/pull/55) [`a0542af`](https://github.com/2wheeh/starskiff/commit/a0542afaf3c7fbbc0cacd9c5b351070a54b4ab5c) Thanks [@2wheeh](https://github.com/2wheeh)! - Refresh the official THORChain v3.21.1 image digest so `Instance.thornode()` can pull and start its default image.

- [#58](https://github.com/2wheeh/starskiff/pull/58) [`bb76baf`](https://github.com/2wheeh/starskiff/commit/bb76baf02fdcb7a76fea8929540495f2c674ac73) Thanks [@2wheeh](https://github.com/2wheeh)! - Update default official chain images to wasmd v0.80.0, Gaia v29.2.1, Provenance v1.32.1, THORChain v3.22.3, MANTRA v8.10.1, and XPLA v1.16.0, and align `XPLA_DEFAULT_PRECOMPILES` with XPLA v1.16 mainnet.

## 0.8.2

### Patch Changes

- [#49](https://github.com/2wheeh/starskiff/pull/49) [`ce81b96`](https://github.com/2wheeh/starskiff/commit/ce81b964554e3a2f8ea4d02c19c4286d5801f134) Thanks [@2wheeh](https://github.com/2wheeh)! - Updated runtime dependencies to `@noble/hashes` 2.4.0 and `tinyexec` 1.3.1.

## 0.8.1

### Patch Changes

- [#47](https://github.com/2wheeh/starskiff/pull/47) [`ced0b74`](https://github.com/2wheeh/starskiff/commit/ced0b747a3cbb7441f6a3070e7249db63a970e3a) Thanks [@2wheeh](https://github.com/2wheeh)! - Update default images to Gaia v29.0.1, Sei v6.7.3, XRPL EVM v11.3.0, and THORChain v3.21.1.

## 0.8.0

### Minor Changes

- [#40](https://github.com/2wheeh/starskiff/pull/40) [`988315c`](https://github.com/2wheeh/starskiff/commit/988315cd67a099955d5b280e3aed8fd8af0e8a66) Thanks [@2wheeh](https://github.com/2wheeh)! - Add `Instance.provenanced`, `Instance.cronosd`, `Instance.dydxprotocold`, `Instance.seid`, and `Instance.thornode` with native account funding and managed node lifecycles. Provenance, Sei, and THORChain default to pinned official images; Cronos and dYdX require an explicit source. Cronos and Sei expose `evmUrl`.

  The default images run Provenance v1.31.0, Sei v6.7.2, and THORChain v3.21.0. Cronos v1.8.0 and dYdX v9.8.1 are supported via upstream binaries.

  ```ts
  import { Instance } from "starskiff";

  const chain = Instance.provenanced();
  await chain.start();
  // Use chain.rpcUrl and chain.apiUrl in your tests.
  await chain.stop();

  Instance.cronosd({ binary: "/path/to/cronos/bin/cronosd" });
  Instance.dydxprotocold({ binary: "/path/to/dydxprotocold" });
  Instance.seid(); // local EVM chain ID 713714
  Instance.thornode(); // amd64 image; single validator, no Bifrost
  ```

  dYdX runs with external daemons disabled. Sei rejects public-network chain IDs that load embedded genesis. THORChain does not provision external chains or vault signing.

  Custom `cosmosBase` definitions can select `genesisCommand`, replace gentxs with `setupValidators`, and derive `runtime` or `extraStartArgs` from the runtime's temporary home path. `cosmosEvmBase` accepts `extraAppToml` overrides.

- [#46](https://github.com/2wheeh/starskiff/pull/46) [`623a76f`](https://github.com/2wheeh/starskiff/commit/623a76fb0fc9d47f0abaf5d5651a571424c09cf1) Thanks [@2wheeh](https://github.com/2wheeh)! - **Breaking:** Updated `Instance.marood` for maroo v0.11 with required `privacyGenesis` input (also required by `patchMaroodGenesis`) and a directory-only `privacyZkArtifacts` option. Supply fresh public Privacy V4 JSON and a matching Clairveil v0.6.1 audit-field bundle. Updated precompiles, all 19 preinstalls, and the PCL EntryPoint allowlist; `policyAdmin` now creates the Privacy contract-policy owner when absent. Removed `MAROO_NATIVE_ERC20`.

  ```ts
  const maroo = Instance.marood({
    image: "ghcr.io/hashed-open-finance/maroo:v0.11.0",
    privacyGenesis: "/fixtures/privacy-genesis.json",
    privacyZkArtifacts: { directory: "/fixtures/clairveil-v0.6.1-artifacts" },
  });
  await maroo.start();
  ```

### Patch Changes

- [#38](https://github.com/2wheeh/starskiff/pull/38) [`da04abc`](https://github.com/2wheeh/starskiff/commit/da04abcdf0af24933686ce42d9570411eab51b41) Thanks [@2wheeh](https://github.com/2wheeh)! - Update the `Instance.mantra()` default image to v8.7.0-pre.1, the version running on MANTRA mainnet, and pin its multi-arch manifest digest.

- [#44](https://github.com/2wheeh/starskiff/pull/44) [`1d88d53`](https://github.com/2wheeh/starskiff/commit/1d88d53e271e64ceff40d3645c96af2e887a37e9) Thanks [@2wheeh](https://github.com/2wheeh)! - Update default images to Gaia v28.3.1, MANTRA v8.7.0-pre.1, XRPL EVM v11.2.0, cosmos/evm v0.7.3, simapp v0.55, and wasmd v0.70.5.

  Avoid spurious minimum-gas-price configuration warnings for chain templates that omit the setting; unsupported explicit overrides still warn.

- [#44](https://github.com/2wheeh/starskiff/pull/44) [`1d88d53`](https://github.com/2wheeh/starskiff/commit/1d88d53e271e64ceff40d3645c96af2e887a37e9) Thanks [@2wheeh](https://github.com/2wheeh)! - Update `Instance.xplad()` to the published official `ghcr.io/xpladev/xpla:v1.14.0-rc4` image and align its default precompiles with mainnet, enabling ICS20 and removing WasmDelegate.

## 0.7.1

### Patch Changes

- [#34](https://github.com/2wheeh/starskiff/pull/34) [`90d5e96`](https://github.com/2wheeh/starskiff/commit/90d5e96859924ade70e423f85a18cde5e6a80ee1) Thanks [@2wheeh](https://github.com/2wheeh)! - Fixed spurious `grpc-web.address` warnings on SDKs that share the API listener. Legacy listeners and warnings for missing explicit overrides remain supported.

- [#34](https://github.com/2wheeh/starskiff/pull/34) [`90d5e96`](https://github.com/2wheeh/starskiff/commit/90d5e96859924ade70e423f85a18cde5e6a80ee1) Thanks [@2wheeh](https://github.com/2wheeh)! - Fixed `Instance.marood({ policyAdmin })` leaving the Privacy contract-policy admin unchanged in maroo v0.8.0 genesis, while preserving existing policies.

## 0.7.0

### Minor Changes

- [#30](https://github.com/2wheeh/starskiff/pull/30) [`5096805`](https://github.com/2wheeh/starskiff/commit/5096805b772243a5850de2b65be0347ee2c56637) Thanks [@2wheeh](https://github.com/2wheeh)! - Make `Instance.start()` resolve with `void` instead of a redundant stop
  function, and add `Symbol.asyncDispose` for automatic cleanup with
  `await using`.

  The public lifecycle interface changes as follows:

  ```diff
  - start(): Promise<() => void>
  + start(): Promise<void>
  + [Symbol.asyncDispose](): Promise<void>
  ```

  Callers that used the returned stop function should migrate to the instance
  method:

  ```diff
  - const stop = await instance.start()
  - await stop()
  + await instance.start()
  + await instance.stop()
  ```

  Startup failures now retain the active phase, logical chain command, command
  failure details, and a bounded 50-line output tail even after automatic
  cleanup clears the public message buffer.

- [#23](https://github.com/2wheeh/starskiff/pull/23) [`9f1e702`](https://github.com/2wheeh/starskiff/commit/9f1e702a73286227a1b851a2f0a99be985d6503f) Thanks [@2wheeh](https://github.com/2wheeh)! - Make `Instance.define` factories treat the first argument strictly as definition parameters and the second as lifecycle options, removing key-based argument guessing. Parameterless definitions now pass `undefined` before lifecycle options.

### Patch Changes

- [#20](https://github.com/2wheeh/starskiff/pull/20) [`7a5246f`](https://github.com/2wheeh/starskiff/commit/7a5246fb40fc9dd56654ce324ab271ca22158f7c) Thanks [@2wheeh](https://github.com/2wheeh)! - Allow custom Cosmos EVM definitions to configure a validated `evmChainId`, and let XRPL EVM instances set and expose it independently of their Cosmos `chainId`.

- [#21](https://github.com/2wheeh/starskiff/pull/21) [`2a99348`](https://github.com/2wheeh/starskiff/commit/2a99348cb67525dd71ad14d4270fcb461a24650b) Thanks [@2wheeh](https://github.com/2wheeh)! - Replace the internal Cosmos execution helper with an optional `runtime` extension for custom chain definitions while keeping high-level Instance parameters domain-specific.

- [#14](https://github.com/2wheeh/starskiff/pull/14) [`813b3e8`](https://github.com/2wheeh/starskiff/commit/813b3e8e190356b6694e6470dbe702b74d0cf035) Thanks [@2wheeh](https://github.com/2wheeh)! - Prevent retries from racing with cleanup after an instance start timeout, expose the timeout abort signal to instance definitions, and preserve custom property descriptors.

- [#24](https://github.com/2wheeh/starskiff/pull/24) [`cead733`](https://github.com/2wheeh/starskiff/commit/cead7332a74bba38404430660e077df106b9324a) Thanks [@2wheeh](https://github.com/2wheeh)! - Upgrade the starskiff-published evmd image to cosmos/evm v0.7.1 and pin its multi-arch manifest digest.

- [#25](https://github.com/2wheeh/starskiff/pull/25) [`b534f46`](https://github.com/2wheeh/starskiff/commit/b534f4601d70517d878fcb5ccafe05ced6af6f60) Thanks [@2wheeh](https://github.com/2wheeh)! - Enable the maroo v0.8 Privacy precompile at `0x100000000000000000000000000000000000000b` in `Instance.marood()`'s default active static precompile set.

- [#18](https://github.com/2wheeh/starskiff/pull/18) [`598f9ab`](https://github.com/2wheeh/starskiff/commit/598f9abec62107db0b6d4de505b1953b400ec09d) Thanks [@2wheeh](https://github.com/2wheeh)! - Reject fractional, negative, non-finite, and unsafe `extraValidators` values when creating a Cosmos instance.

- [#31](https://github.com/2wheeh/starskiff/pull/31) [`4387f50`](https://github.com/2wheeh/starskiff/commit/4387f50edd11a0ce57f9b0212f4067dd35b7c2c4) Thanks [@2wheeh](https://github.com/2wheeh)! - Upgrade Cosmos EVM-backed default images to releases patched for GHSA-7g4w-cg88-2cq2: evmd v0.7.2, MANTRA v8.4.0, and XRPL EVM v10.2.0. Pin all three artifacts by immutable manifest digest.

- [#16](https://github.com/2wheeh/starskiff/pull/16) [`4c32e17`](https://github.com/2wheeh/starskiff/commit/4c32e17e3685d70370b0f4239b49479c5e83cf1b) Thanks [@2wheeh](https://github.com/2wheeh)! - Close already-reserved ports when allocating a later port fails, preventing test-process socket leaks.

- [#32](https://github.com/2wheeh/starskiff/pull/32) [`6ce767a`](https://github.com/2wheeh/starskiff/commit/6ce767ad21c3021c8d850831ed7cc46028cce6af) Thanks [@2wheeh](https://github.com/2wheeh)! - Update the XPLA default to the latest available official GHCR image, v1.11.4. The security-fixed v1.12.0 release image is temporarily unavailable because its upstream container build cannot access a private dependency.

- [#15](https://github.com/2wheeh/starskiff/pull/15) [`bb9f171`](https://github.com/2wheeh/starskiff/commit/bb9f171c60b4f8b05874f38eaedc7b4b0dcdb78f) Thanks [@2wheeh](https://github.com/2wheeh)! - Make Cosmos bootstrap commands cancellable across local-binary and Docker runtimes, replace blocking mnemonic recovery, and reject clean node exits that happen before readiness.

- [#26](https://github.com/2wheeh/starskiff/pull/26) [`086e987`](https://github.com/2wheeh/starskiff/commit/086e98791ef58e71541f65f36767977aee4c8d86) Thanks [@2wheeh](https://github.com/2wheeh)! - Make high-level chain instance parameters reject simultaneous `image` and `binary` sources in TypeScript, and require one source for `marood` while preserving runtime validation for JavaScript callers.

## 0.6.1

### Patch Changes

- [#12](https://github.com/2wheeh/starskiff/pull/12) [`4b5bb4f`](https://github.com/2wheeh/starskiff/commit/4b5bb4fb060de3587c18b19253682f3bab00dc91) Thanks [@2wheeh](https://github.com/2wheeh)! - Add `privacyZkArtifacts` to `Instance.marood()` so maroo v0.8+ can use generated-test or release Privacy ZK artifacts from a host directory across every Docker and local-binary lifecycle command.

## 0.6.0

### Minor Changes

- [#11](https://github.com/2wheeh/starskiff/pull/11) [`f1745a0`](https://github.com/2wheeh/starskiff/commit/f1745a0b86159710fc6dc5607c11721f62ce9b67) Thanks [@2wheeh](https://github.com/2wheeh)! - `activeStaticPrecompiles` entries are now stored in genesis in EIP-55
  checksum form (previously lowercased). cosmos/evm forks decide precompile
  activation by comparing the stored strings case-sensitively against
  `address.String()` — lowercasing silently disabled any precompile whose
  address contains a hex letter (empirically: maroo's agent precompile at
  `0x…000A` answered `eth_call` with bare `0x`). The stored list stays
  plain-string sorted, which is what the chain's genesis validation checks.
  The normalization is internal — callers keep passing addresses in any
  casing. `@noble/hashes` becomes a runtime dependency for the keccak-256
  the checksumming needs.

- [#9](https://github.com/2wheeh/starskiff/pull/9) [`65a3ad5`](https://github.com/2wheeh/starskiff/commit/65a3ad5739aa2b668db3aff692d1182e724541a4) Thanks [@2wheeh](https://github.com/2wheeh)! - `mantra` and `xrplevm` now activate their mainnet precompile sets by default.

  A fresh `init` on cosmos/evm chains leaves `active_static_precompiles` empty,
  so local `mantra`/`xrplevm` instances booted with every precompile disabled —
  unlike their mainnets. Both instances now default to the set active on the
  live network (queried from `mantra-1` / `xrplevm_1440000-1`), exported as
  `MANTRA_DEFAULT_PRECOMPILES` and `XRPLEVM_DEFAULT_PRECOMPILES`. The
  `activeStaticPrecompiles` parameter still overrides (same three-state
  semantics as evmd/xplad).

  Also fixes the docs build's twoslash support: the default ESNext target made
  `@typescript/vfs` request `lib.es2025.*` files that typescript 5.9 doesn't
  ship, failing every `ts twoslash` block; the docs site now pins the twoslash
  target to ES2024 and enables twoslash on the flagship snippets.

- [#11](https://github.com/2wheeh/starskiff/pull/11) [`f1745a0`](https://github.com/2wheeh/starskiff/commit/f1745a0b86159710fc6dc5607c11721f62ce9b67) Thanks [@2wheeh](https://github.com/2wheeh)! - `marood` now seeds the maroo module genesis params by default, mirroring the
  maroo repo's `local_node.sh`: the `agent` registry addresses, the `eas`
  contract addresses, `pcl.entrypoints` (the Entrypoint v8 preinstall, in
  bech32), and `okrw.mint_denom` per network preset. Previously a bare init
  genesis left these at Go defaults, so the maroo precompiles' constructors
  failed at startup and the precompiles were silently dropped from the EVM's
  available set — consumers had to reverse-engineer the seeding themselves.
  User-specific knobs are new parameters: `policyAdmin` (`pcl.policy_admin`),
  `minterAddress` (`okrw.minter_address`), and `entrypoints` to override the
  default.
  The patch logic is exported as `patchMaroodGenesis` for testing.

  Also:

  - Multi-coin `accounts[].coins` strings are now sorted by denom automatically
    (the SDK rejects unsorted denoms).
  - A failed image pull now throws an actionable error naming the image,
    including docker's stderr tail, and pointing out that locally-built images
    (e.g. a private node image) must be built/loaded before starting.

## 0.5.0

### Minor Changes

- [#3](https://github.com/2wheeh/starskiff/pull/3) [`258251f`](https://github.com/2wheeh/starskiff/commit/258251f6aea1b6962ad17989be0fd867675cab75) Thanks [@2wheeh](https://github.com/2wheeh)! - Publish our own chain images to GHCR, and make `evmd` container-first on one.

  Some cosmos-evm chains ship no usable image (cosmos/evm publishes none; others lag
  mainnet). For those, starskiff now builds a multi-arch (amd64 + arm64) image from a
  pinned upstream source and pushes it to its public GHCR namespace
  (`ghcr.io/2wheeh/starskiff/<chain>`), which is free to store and pull. What we publish
  is an explicit allowlist in `config/images.json` — the single source of truth for both
  the publish workflow and the instance default.

  `Instance.evmd()` is now container-first on `EVMD_DEFAULT_IMAGE`
  (`ghcr.io/2wheeh/starskiff/evmd`), so it needs no Go toolchain — just Docker. Escape
  hatches match every instance: `{ image }` to bind your own, `{ binary: 'evmd' }` for a
  local binary. Passing both `image` and `binary` now throws (they select mutually
  exclusive runtimes).

  **maroo is never published**: its node source is private. It stays local-only (inject
  your own image/binary), enforced by a CI guard that fails on any `maroo`/`marood`
  publish target.

  **Breaking for `evmd` users**: `Instance.evmd()` now requires Docker. Pass
  `binary: 'evmd'` to keep the previous behaviour.

  **Operational note**: the default image must be published (run the `publish-images`
  workflow) and its digest pinned in `config/images.json` + `EVMD_DEFAULT_IMAGE` before
  the default path works in a fresh environment. Until then, use `{ binary: 'evmd' }` or a
  locally-built image tag.

- [#8](https://github.com/2wheeh/starskiff/pull/8) [`716a3e5`](https://github.com/2wheeh/starskiff/commit/716a3e598b23cd3d919ee3894a9ccfea8203b290) Thanks [@2wheeh](https://github.com/2wheeh)! - `gaiad` is now container-first on the official Cosmos Hub image.

  `ghcr.io/cosmos/gaia` caught up with mainnet — its tags now track the live
  network exactly — so `Instance.gaiad()` runs `ghcr.io/cosmos/gaia:v27.5.0`
  (new `GAIAD_DEFAULT_IMAGE` export) out of the box, joining `simd`/`wasmd`/
  `xplad`/`evmd` as image-backed instances.

  **Breaking**: `Instance.gaiad()` now requires Docker by default. Pass
  `binary: 'gaiad'` to keep running a local binary from PATH.

- [#5](https://github.com/2wheeh/starskiff/pull/5) [`60c3ac5`](https://github.com/2wheeh/starskiff/commit/60c3ac5338ae4a6859d3f8d980df2c693c23970c) Thanks [@2wheeh](https://github.com/2wheeh)! - Image-first: `simd` and `wasmd` now run from an official container image by default.

  Following `xplad`/`evmd`, the policy is now image-first — an instance defaults to a
  container image wherever a usable, version-pinned one exists:

  - `simd` → `ghcr.io/cosmos/simapp:v0.53` (official; the image only tags minor lines,
    so it tracks the latest patch of that line)
  - `wasmd` → `cosmwasm/wasmd:v0.61.14` (official, exact version tags)

  Both take the shared escape hatches: pass `binary` to run a local executable, or
  `image` to bind your own. The exceptions are `hermes` (a relayer, run as a host
  process) and the private `marood` (no default image — inject a source).

  **Breaking**: `Instance.simd()` and `Instance.wasmd()` now require Docker by default.
  Pass `binary: 'simd'` / `binary: 'wasmd'` to keep the previous behaviour.

- [#2](https://github.com/2wheeh/starskiff/pull/2) [`cc3b61a`](https://github.com/2wheeh/starskiff/commit/cc3b61a2fc5d98dbb511829f03d06805bbfb13ef) Thanks [@2wheeh](https://github.com/2wheeh)! - Run instances from official chain container images.

  Chains that publish an image that tracks their live network are now
  container-first: `Instance.xplad()` boots `ghcr.io/xpladev/xpla` with no Go
  toolchain and nothing to install but Docker. The image is only where the node
  comes from — the chain CLI still runs against a host-mounted home directory,
  genesis is still patched host-side, and the node still runs as an attached child
  process under starskiff's own lifecycle, so logs, events, ports and URL getters
  are unchanged.

  Every instance accepts an `image` parameter, and container-first instances take
  a `binary` to opt back out:

  ```ts
  Instance.xplad(); // container (default)
  Instance.xplad({ image: "my/xpla:tag" }); // your image
  Instance.xplad({ binary: "xplad" }); // binary on PATH
  Instance.evmd({ image: "my/evmd:dev" }); // image for a binary-default instance
  ```

  **Breaking for `xplad` users**: `Instance.xplad()` now requires Docker. Pass
  `binary: 'xplad'` to keep the previous behaviour.

- [#8](https://github.com/2wheeh/starskiff/pull/8) [`716a3e5`](https://github.com/2wheeh/starskiff/commit/716a3e598b23cd3d919ee3894a9ccfea8203b290) Thanks [@2wheeh](https://github.com/2wheeh)! - New chain instances: `Instance.xrplevm()` and `Instance.mantra()`, both container-first on their official images.

  - `xrplevm` — XRPL EVM sidechain (cosmos/evm), official `peersyst/exrp` image pinned
    to the mainnet version. Defaults mirror mainnet: `xrplevm_1440000-1`, `eth_chainId`
    1440000, 18-decimal `axrp`, `ethm` prefix. The image is amd64-only; on arm64 hosts
    pre-pull with `docker pull --platform linux/amd64` or pass a `binary`.
  - `mantra` — MANTRA chain (cosmos/evm + CosmWasm), official multi-arch
    `ghcr.io/mantra-chain/mantrachain` image pinned to the mainnet version. Defaults
    mirror mainnet: `mantra-1`, `eth_chainId` 5888, 18-decimal `amantra`.

  Container runtime hardening that made these (and any future image) work:

  - `docker run` now pins `--entrypoint` to the chain binary, so images that wrap
    their binary in a shell entrypoint (e.g. `peersyst/exrp`'s `/bin/sh -ec`) no
    longer swallow CLI arguments.
  - Containers get `TMPDIR` pointed at the mounted home, so binaries that create
    temp dirs at startup (CosmWasm chains like `mantrachaind`) work under `--user`
    even when the image's `/tmp` isn't writable.
  - New internal `finalizeGenesis` hook (cosmosBase): patch genesis _after_
    `collect-gentxs`, for top-level fields the SDK re-marshals on every genesis
    command — used by `xrplevm` to string-encode `initial_height` for CometBFT's
    stricter parser.

- [#6](https://github.com/2wheeh/starskiff/pull/6) [`f65b60b`](https://github.com/2wheeh/starskiff/commit/f65b60bb3119a68b30e905c4d1f59a84e7f7cd22) Thanks [@2wheeh](https://github.com/2wheeh)! - Uniform default-artifact policy: instances without a default image now require injection.

  Every chain instance is image-first (the `hermes` relayer stays a host binary).
  Where a usable, version-pinned image exists we set it as the default; where none
  exists the node source is **required** — pass `image` (a container image ref) or
  `binary` (a local executable on PATH). Chain instances no longer have an
  implicit binary default.

  **Breaking**: `Instance.marood()` (private node source) now throws at
  construction unless `image` or `binary` is passed. Previously it silently
  defaulted to a `marood` binary on PATH. Migrate by making the old default
  explicit:

  ```ts
  Instance.marood({ binary: "marood" });
  ```

  Also hardened across every chain instance: an explicitly-undefined or empty
  `image` / `binary` (`{ binary: undefined }`, `{ image: '' }`, …) now throws
  instead of silently selecting a runtime.

### Patch Changes

- [#7](https://github.com/2wheeh/starskiff/pull/7) [`ad4e68e`](https://github.com/2wheeh/starskiff/commit/ad4e68eadc8977c78b66b7ee4642b9f215369830) Thanks [@2wheeh](https://github.com/2wheeh)! - evmd default image published and digest-pinned.

  `EVMD_DEFAULT_IMAGE` now points at the published multi-arch (amd64 + arm64)
  image by manifest digest —
  `ghcr.io/2wheeh/starskiff/evmd@sha256:609d198a…` (upstream cosmos/evm v0.7.0) —
  so `Instance.evmd()` works out of the box with just Docker: the image is pulled
  anonymously from GHCR on first use. Previously the default was an unpublished
  tag and required a `binary`/`image` escape hatch.
