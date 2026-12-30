# starskiff

> [!WARNING]
> This project is under active development. APIs may change without notice until v1.0.

Real Cosmos SDK nodes as ephemeral test instances — run from a local binary or an official chain image, no Kubernetes.

starskiff is the lightweight skiff to [Starship](https://github.com/cosmology-tech/starship)'s heavy vessel: where Starship stands up multi-chain environments on Kubernetes, starskiff boots a single real chain node in seconds — for integration tests and CI. Not a mock; the actual node. Each instance runs as a child process, sourced either from a binary on `PATH` or a container image (`docker run`, still a plain child process — no orchestrator).

Inspired by [prool](https://github.com/wevm/prool) (test instances for Ethereum).

## Features

- Spawn real Cosmos SDK nodes as child processes — from a binary or a container image
- No Kubernetes, no orchestration — just a process
- Auto-allocated ports on `start()`, with optional explicit overrides under `ports`
- Genesis account injection with mnemonic recovery and per-instance `patch` overrides (`genesis`, `configToml`, `appToml`)
- Full lifecycle management (`start`, `stop`, `restart`, `Symbol.asyncDispose`)
- Compatible with [@cosmjs/stargate](https://github.com/cosmos/cosmjs), [@cosmjs/cosmwasm-stargate](https://github.com/cosmos/cosmjs), and viem for EVM chains
- Composable chain definitions via `Cosmos.define(...)`, `.extend(...)`, and `Evm` (`Evm.cosmos`, `Evm.ethermint`, `Evm.endpoint`)
- Host-binary IBC relaying via the `starskiff/hermes` subpath export

## Instances

| Instance | Source (default) | Modules | Use case |
| --- | --- | --- | --- |
| `Instance.wasmd()` | image `cosmwasm/wasmd:v0.80.0` | bank, staking, gov, mint, **IBC**, **CosmWasm** | Contract deploy/execute, IBC |
| `Instance.simd()` | image `ghcr.io/cosmos/simapp:v0.55` | bank, staking, gov, mint | Lightweight Cosmos SDK testing |
| `Instance.gaiad()` | image `ghcr.io/cosmos/gaia:v29.2.1` (amd64-only) | Cosmos Hub (**IBC**, CosmWasm) | IBC counterparty chain |
| `Instance.provenanced()` | image `provenanceio/provenance` (v1.32.1 digest) | Provenance SDK + CosmWasm (`nhash`, 9 dec) | HASH and Provenance module testing |
| `Instance.cronosd()` | **required** — `image` or `binary` | Cronos SDK + **EVM** (Ethermint, eth 25) | Cronos testing |
| `Instance.dydxprotocold()` | **required** — `image` or `binary` | dYdX v4 SDK | SDK APIs and genesis fixtures |
| `Instance.seid()` | image `ghcr.io/sei-protocol/sei` (v6.8.0 digest) | Sei SDK + **EVM** + CosmWasm (local eth 713714) | Sei testing |
| `Instance.thornode()` | image `registry.gitlab.com/thorchain/thornode` (v3.22.3 digest, amd64-only) | THORChain SDK | Single-validator THORChain testing |
| `Instance.xplad()` | image `ghcr.io/xpladev/xpla:v1.16.0` | Cosmos SDK + **EVM** (`cosmos/evm`, eth 37) + CosmWasm | XPLA testing, EVM JSON-RPC |
| `Instance.mantra()` | image `ghcr.io/mantra-chain/mantrachain` (v8.10.1 digest) | Cosmos SDK + **EVM** (`cosmos/evm`, eth 5888) + CosmWasm | MANTRA testing |
| `Instance.xrplevm()` | image `peersyst/exrp` (v11.5.0 digest, amd64-only) | Cosmos SDK + **EVM** (`cosmos/evm`, eth 1440000) | XRPL EVM testing |
| `Instance.evmd()` | image `ghcr.io/2wheeh/starskiff/evmd` (v0.7.3 digest) | Cosmos SDK + **EVM** (`cosmos/evm` reference, eth 262144) | Canonical cosmos-evm precompiles |
| `Instance.marood()` | **required** — `image` or `binary` (private) | Cosmos SDK + **EVM** (`cosmos/evm`) + maroo v0.13 modules | maroo chain (mainnet 815 / testnet 4100101) |

For IBC relaying between running chains, import `hermes` from `starskiff/hermes` (runs the host `hermes` binary outside the container runtime).

Every chain instance is **image-first**: where a usable, version-pinned image exists it's the default (Docker required); pass `binary` to run a local executable, or `image` to bind your own. The two overrides are mutually exclusive in TypeScript and at runtime. Where none exists (`cronosd`, `dydxprotocold`, and the private `marood` node) exactly one source is **required** by its TypeScript signature (`InstanceSource`), with runtime validation retained for JavaScript callers. See the docs [container runtime guide](./../docs/src/pages/docs/guides/docker.mdx).

> `evmd`'s default image is built from cosmos/evm source by the `publish-images` workflow and pinned by multi-arch manifest **digest** — `Instance.evmd.defaultImage` always resolves to the exact published artifact.

## Install

```bash
pnpm add -D starskiff
```

starskiff is ESM-only and supports Node.js 22 or newer.

### Prerequisites

Image-backed instances (`wasmd`, `simd`, `gaiad`, `provenanced`, `seid`, `thornode`, `xplad`, `mantra`, `xrplevm`, `evmd`) need a running **Docker** — the image is pulled on first use. `gaiad`, `thornode`, and `xrplevm` images are amd64-only; arm64 hosts need emulation or a local `binary`. The `hermes` relayer (`starskiff/hermes`) needs its binary on `PATH` (official releases at [informalsystems/hermes](https://github.com/informalsystems/hermes/releases)); `cronosd`, `dydxprotocold`, and `marood` need an injected `image` or `binary`.

Cronos is tested with [v1.8.2](https://github.com/crypto-org-chain/cronos/releases/tag/v1.8.2). dYdX is tested with [v9.11.1](https://github.com/dydxprotocol/v4-chain/releases/tag/protocol/v9.11.1), available as Linux binaries; its external price, bridge, liquidation, and oracle daemons are disabled and trading markets are not provisioned. THORChain boots a single unbonded validator without Bifrost or vault signing. Sei uses local chain ID `starskiff-sei-1` (EVM 713714); public-network IDs are rejected to avoid loading embedded mainnet/testnet genesis. See [Chains](./../docs/src/pages/docs/chains.mdx) for chain-specific behavior.

Any chain instance also accepts a `binary` (local executable) or `image` (custom tag) override — the [escape hatch](./../docs/src/pages/docs/guides/docker.mdx#escape-hatches) for local development, e.g. running an image-backed chain from a source build without Docker.

See the [CI guide](./../docs/src/pages/docs/guides/ci.mdx) for provisioning binaries on GitHub Actions.

`Instance.marood` targets maroo v0.13 and requires `privacyGenesis` (an absolute host path to a fresh Privacy V4 JSON file). Pass `privacyZkArtifacts: { directory }` (absolute host directory containing a Clairveil v0.6.1 audit-field bundle) when using a node image or binary that does not bundle the artifacts; omit it for self-contained images. See [Chains](./../docs/src/pages/docs/chains.mdx) for an example.

## Usage

### Basic (simd)

```ts
import { Instance, testAccounts } from 'starskiff';
import { StargateClient } from '@cosmjs/stargate';

const [alice] = testAccounts;

const instance = Instance.simd({
  chainId: 'test-1',
  denom: 'stake',
  accounts: [
    {
      mnemonic: alice.mnemonic,
      coins: '1000000000stake',
      name: alice.name,
    },
  ],
});

await instance.start();

// Connect with cosmjs (read URL getters after start() unless explicit ports are passed)
const client = await StargateClient.connect(instance.rpcUrl);
const balance = await client.getBalance(alice.address, 'stake');

await instance.stop();
```

### Test accounts

Skip deriving your own dev mnemonic — `testAccounts` ships a handful of
well-known, publicly-documented BIP39 mnemonics with addresses pre-derived
for the `cosmos` bech32 prefix:

```ts
import { Instance, testAccounts } from 'starskiff';

const [alice] = testAccounts;

const instance = Instance.simd({
  chainId: 'test-1',
  accounts: [{ mnemonic: alice.mnemonic, coins: '1000000000stake', name: alice.name }],
});
```

These mnemonics are public — never fund them with real value. Addresses
assume the `cosmos` prefix; chains configured with a different `prefix`
(e.g. `osmo`, `xpla`) need addresses re-derived from the same mnemonic.

### CosmWasm (wasmd)

```ts
import { Instance } from 'starskiff';
import { SigningCosmWasmClient } from '@cosmjs/cosmwasm-stargate';
import { GasPrice } from '@cosmjs/stargate';

const instance = Instance.wasmd({
  chainId: 'wasm-test-1',
  accounts: [{ mnemonic: '...', coins: '1000000000stake', name: 'alice' }],
});
await instance.start();

const client = await SigningCosmWasmClient.connectWithSigner(instance.rpcUrl, wallet, {
  gasPrice: GasPrice.fromString('0stake'),
});

// Upload, instantiate, execute
const { codeId } = await client.upload(address, wasmBytecode, 'auto');
const { contractAddress } = await client.instantiate(address, codeId, initMsg, 'label', 'auto');
const result = await client.execute(address, contractAddress, executeMsg, 'auto');
```

### vitest globalSetup (provide/inject)

```ts
// test/global-setup.ts
import type { TestProject } from 'vitest/node';
import { Instance } from 'starskiff';

export default async function setup({ provide }: TestProject) {
  const instance = Instance.wasmd({
    chainId: 'test-1',
    accounts: [{ mnemonic: '...', coins: '1000000000stake' }],
  });
  await instance.start();

  provide('rpcUrl', instance.rpcUrl);

  return () => instance.stop();
}

declare module 'vitest' {
  export interface ProvidedContext {
    rpcUrl: string;
  }
}
```

```ts
// vitest.config.ts
export default defineConfig({
  test: {
    globalSetup: './test/global-setup.ts',
  },
});
```

```ts
// test/bank.test.ts
import { inject } from 'vitest';

const rpcUrl = inject('rpcUrl');

it('queries balance', async () => {
  const client = await StargateClient.connect(rpcUrl);
  const balance = await client.getBalance(address, 'stake');
  // ...
});
```

### Multi-chain & IBC relaying

Omitted ports are auto-allocated on `start()`, so running multiple chains
concurrently requires no manual port assignment. Pair running chains with
`hermes` from `starskiff/hermes` to relay IBC packets:

```ts
import { Instance, testAccounts } from 'starskiff';
import { hermes } from 'starskiff/hermes';

const [relayerAccount] = testAccounts;

const chainA = Instance.wasmd({
  chainId: 'wasm-1',
  prefix: 'wasm',
  accounts: [{ mnemonic: relayerAccount.mnemonic, coins: '1000000000stake', name: 'relayer' }],
});
const chainB = Instance.wasmd({
  chainId: 'wasm-2',
  prefix: 'wasm',
  accounts: [{ mnemonic: relayerAccount.mnemonic, coins: '1000000000stake', name: 'relayer' }],
});

await Promise.all([chainA.start(), chainB.start()]);

const relayer = hermes({
  channels: [[chainA, chainB]],
  mnemonic: relayerAccount.mnemonic,
});
await relayer.start();
```

Pass `ports` (for example `ports: { rpc: 26657, grpc: 9090 }` or
`ports: { evm: 8545 }`) whenever you need deterministic ports.

### Custom chains & composition

Define new chains with `Cosmos.define(...)` and compose EVM support or reusable
declarative presets via `.extend(...)`:

```ts
import { Cosmos, Evm, Instance } from 'starskiff';

// Custom Cosmos + cosmos/evm chain
const myevmd = Cosmos.define({
  name: 'myevmd',
  binary: 'myevmd',
  defaultImage: 'ghcr.io/org/myevmd:v1.0.0',
  defaults: {
    chainId: 'myevm_12345-1',
    denom: 'atoken',
    prefix: 'my',
    decimals: 18,
  },
}).extend(Evm.cosmos({ chainId: 12345 }));

// Declarative preset on an existing chain (preserves typed metadata like defaultImage)
const fastWasmd = Instance.wasmd.extend({
  genesis: {
    afterGentx: {
      app_state: { gov: { params: { voting_period: '5s' } } },
    },
  },
  configToml: { 'consensus.timeout_commit': '200ms' },
});
```

For chains that expose an EVM JSON-RPC listener outside `cosmos/evm` or
Ethermint (such as Sei), use `Evm.endpoint(...)` and declare managed
`app.toml` listener keys via `appTomlKeys` so user `patch.appToml` overrides
cannot conflict with `ports.evm` (when `appToml` is omitted, `'json-rpc.address'`
is always protected automatically):

```ts
import { Cosmos, Evm } from 'starskiff';

const customEvm = Cosmos.define({
  name: 'custom-evm',
  binary: 'customd',
}).extend(
  Evm.endpoint({
    chainId: 713714,
    appToml: (port) => ({ 'evm.http_enabled': true, 'evm.http_port': port }),
    appTomlKeys: ['evm.http_port'],
  }),
);
```

## API

### Built-in chain factories

Each chain factory has signature `(parameters?, options?)` when a `defaultImage`
is pinned (`Instance.wasmd`, `Instance.simd`, `Instance.gaiad`, `Instance.provenanced`,
`Instance.seid`, `Instance.thornode`, `Instance.xplad`, `Instance.mantra`,
`Instance.xrplevm`, `Instance.evmd`), or `(parameters, options?)` when a runtime
source is required (`Instance.cronosd`, `Instance.dydxprotocold`, `Instance.marood`).

### Parameters (`Cosmos.BaseParameters`)

Shared by Cosmos chain instances (combined with `OptionalInstanceSource` or `InstanceSource`; `Instance.thornode` omits `denom`, `prefix`, `validatorStake`, and `extraValidators` at compile time and runtime):

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `image` | `string` | chain `defaultImage` | Container image reference (mutually exclusive with `binary`) |
| `binary` | `string` | — | Local executable name or path (mutually exclusive with `image`) |
| `chainId` | `string` | `"starskiff-1"` (or chain default) | Chain ID |
| `denom` | `string` | `"stake"` (or chain default) | Native staking/bond denom |
| `prefix` | `string` | `"cosmos"` (or chain default) | Bech32 address prefix |
| `accounts` | `Cosmos.Account[]` | `[]` | Genesis accounts (`{ mnemonic, coins, name? }`) |
| `minimumGasPrices` | `string` | `"0{feeDenom}"` | Minimum gas prices |
| `validatorBalance` | `string` | decimal-scaled | Primary validator initial balance (amount only) |
| `validatorStake` | `string` | decimal-scaled | Primary validator self-delegation amount |
| `extraValidators` | `number` | `0` | Additional bonded genesis validators (`validator-1`, …) |
| `ports` | `Cosmos.Ports` (`Cosmos.Ports & Evm.Ports` on EVM chains) | auto-allocated | Optional overrides: `rpc`, `grpc`, `api`, `p2p`, `grpcWeb`, `pprof` (plus `evm` on EVM chains) |
| `derivation` | `Cosmos.DerivationOverride` | chain default | Override key derivation metadata (`type`, `hdPath`, `pkTypeUrl`) |
| `patch` | `Cosmos.Patch` | — | Per-instance `{ genesis?, configToml?, appToml? }` overrides |

Managed TOML port listener keys (and their ancestor paths) are rejected in
`patch.configToml` and `patch.appToml`; configure `ports` instead.

Chains extended with `Evm.cosmos(...)` (`evmd`, `xplad`, `xrplevm`, `mantra`,
and `marood` without `evmChainId`) also accept `Evm.CosmosEvmParameters`:

- `ports.evm?: number` — EVM JSON-RPC listen port (auto-allocated when omitted).
- `evmChainId?: number` — Override EIP-155 EVM chain ID (excluded when `allowChainIdOverride: false`, e.g. `marood`).
- `activeStaticPrecompiles?: readonly string[] | undefined` — Override `evm.params.active_static_precompiles` (omitted = chain default, explicit `undefined` = binary default, `[]` = disabled, `[...]` = exact list).

### Factory metadata

Chain constants live directly on their factories (and are preserved across `.extend(...)`):

- `Instance.<chain>.defaultImage` — pinned container image on default-image chains (e.g. `Instance.wasmd.defaultImage`, `Instance.evmd.defaultImage`).
- `Instance.<chain>.defaultPrecompiles` — default active static precompiles on `xplad`, `xrplevm`, `mantra`, `evmd`, and `marood`.
- `Instance.marood.networks` — `mainnet` (`815`) and `testnet` (`4100101` / `maroo-testnet-2`) preset metadata.
- `Instance.marood.preinstalls` — default `readonly Evm.Preinstall[]` contracts.
- `Instance.marood.defaultPclEntrypoints` — default ERC-4337 entrypoint addresses.

### Instance options (`Instance.Options`)

Passed as the second argument to any instance factory:

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `messageBuffer` | `number` | `20` | Max messages to store in-memory |
| `timeout` | `number` | `60000` | Start/stop timeout in milliseconds |

```ts
const instance = Instance.wasmd({ chainId: 'test-1' }, { timeout: 30_000 });
```

### Instance methods (`Instance.Base`)

| Method | Description |
| --- | --- |
| `start()` | Start the instance; resolves when it is ready. |
| `stop()` | Stop the instance and clean up temp resources (idempotent on `idle`/`stopped`). |
| `restart()` | Stop then start. |
| `on(event, handler)` | Subscribe to `Instance.Events` (`message`, `stdout`, `stderr`, `listening`, `exit`). |
| `off(event, handler)` | Unsubscribe an event listener. |

Instances also implement `Symbol.asyncDispose`, so `await using` scopes stop
them automatically:

```ts
await using instance = Instance.wasmd();
await instance.start();
```

### Instance properties (`Instance.Base` & `Cosmos.Instance`)

| Property | Type | Description |
| --- | --- | --- |
| `status` | `Instance.Status` | `'idle' \| 'starting' \| 'started' \| 'stopping' \| 'stopped' \| 'restarting'` |
| `host` | `string` | Host (default: `'localhost'`) |
| `port` | `number` | CometBFT RPC port (`0` before `start()` when auto-assigned) |
| `grpcPort` | `number` | gRPC port (`0` before `start()` when auto-assigned) |
| `apiPort` | `number` | REST API port (`0` before `start()` when auto-assigned) |
| `evmPort` | `number` | EVM JSON-RPC port (`0` before `start()` when auto-assigned; EVM instances only) |
| `name` | `string` | Instance name |
| `messages` | `{ get(): string[]; clear(): void }` | In-memory buffered output |
| `chainId` | `string` | Resolved Cosmos chain ID |
| `denom` | `string` | Native staking/bond denom |
| `feeDenom` | `string` | Fee and governance denom (equals `denom` unless split) |
| `prefix` | `string` | Bech32 address prefix |
| `decimals` | `number` | Native token decimals |
| `derivation` | `Cosmos.AccountDerivation` | Resolved account derivation metadata |
| `evmChainId` | `number \| undefined` | EIP-155 EVM chain ID (EVM instances only) |

### URL getters

Cosmos instances expose HTTP endpoint URLs formatted from their allocated
ports. Read them after `await instance.start()` unless explicit `ports` were
passed (reading an unassigned URL before `start()` throws). Chains whose
binary omits a native gRPC listener (such as Sei v6.8+) still expose
`grpcUrl`, even though no native gRPC server is bound:

| Property | Type | Description |
| --- | --- | --- |
| `rpcUrl` | `string` | CometBFT RPC endpoint (`http://{host}:<rpc>`) |
| `grpcUrl` | `string` | gRPC endpoint (`http://{host}:<grpc>`) |
| `apiUrl` | `string` | REST (Cosmos SDK API) endpoint (`http://{host}:<api>`) |
| `evmUrl` | `string` | EVM JSON-RPC endpoint (`http://{host}:<evm>`, EVM instances only) |

```ts
const client = await StargateClient.connect(instance.rpcUrl);
```

### Key exported types

- `Instance.Base`, `Instance.Options`, `Instance.Status`, `Instance.Events`, `Instance.Definition`, `Instance.Factory`, `Instance.StartContext`, `Instance.StopContext`, `Instance.StartDiagnostics`
- `Cosmos.BaseParameters`, `Cosmos.Instance`, `Cosmos.Ports`, `Cosmos.Patch`, `Cosmos.ChainConfig`, `Cosmos.Extension`
- `Evm.Preinstall`, `Evm.Ports`, `Evm.EndpointOptions`, `Evm.CosmosEvmOptions`, `Evm.EthermintOptions`
- `InstanceSource`, `OptionalInstanceSource`, `ImageInstanceSource`, `BinaryInstanceSource`

## Testing strategies

| Strategy | Isolation | Speed | Use case |
| --- | --- | --- | --- |
| **Account isolation** | Practical | Fast | Most tests — each test uses unique accounts |
| **Suite-level instance** | Full | ~5s setup | Tests that modify chain-wide state |
| **Shared instance** | None | Fastest | Read-only queries, smoke tests |

Recommended: fund multiple accounts in genesis, assign each test its own account(s).

## Why not Starship?

| | Starship | starskiff |
| --- | --- | --- |
| Infra | Kubernetes + Helm + Docker | None — child process (binary or `docker run`) |
| Startup | 2-5 min | 3-5 sec |
| Dependencies | K8s cluster | A binary or Docker |
| State reset | Helm redeploy (minutes) | kill + restart (~3s) |
| Best for | Production simulation | Dev/test |

## Roadmap

See the [roadmap to v1.0](https://github.com/2wheeh/starskiff/blob/main/ROADMAP.md) for planned API, runtime, artifact, and integration work.

## License

MIT
