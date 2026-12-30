---
"starskiff": minor
---

**Breaking:** Removed `findFreePorts` and `PortSet` from the package root export (omitted ports are auto-allocated on `start()`), and moved `hermes` and `HermesParameters` from `Instance` to the `starskiff/hermes` subpath export (alongside `generateHermesConfig`).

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
