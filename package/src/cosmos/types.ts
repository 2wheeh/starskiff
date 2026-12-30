import type { Instance as BaseInstance, InstanceOptions } from '../instance/types.js'
import type { RuntimeOptions } from '../runtime/types.js'

type DeepPartialValue<T> =
  T extends readonly (infer U)[]
    ? readonly U[]
    : T extends Record<string, unknown>
      ? DeepPartial<T>
      : T

export type DeepPartial<T> = {
  [K in keyof T]?: DeepPartialValue<NonNullable<T[K]>>
}

/** Distributive Omit that preserves union branches (e.g. InstanceSource). */
export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

/**
 * Known Cosmos SDK `genesis.json` app_state modules, with an index signature
 * allowing direct access to chain-specific custom modules without casts.
 *
 * Field names follow cosmos-sdk proto JSON representation (snake_case).
 */
export type GenesisAppState = {
  staking?: {
    params?: {
      bond_denom: string
      key_rotation_fee?: { denom: string; [k: string]: any }
      [k: string]: any
    }
    [k: string]: any
  }
  mint?: { params?: { mint_denom: string; [k: string]: any }; [k: string]: any }
  crisis?: { constant_fee?: { denom: string; [k: string]: any }; [k: string]: any }
  gov?: {
    deposit_params?: { min_deposit?: { denom: string; amount?: string }[]; [k: string]: any }
    params?: {
      min_deposit?: { denom: string; amount?: string }[]
      expedited_min_deposit?: { denom: string; amount?: string }[]
      [k: string]: any
    }
    [k: string]: any
  }
  bank?: {
    denom_metadata?: Record<string, any>[]
    params?: Record<string, any>
    [k: string]: any
  }
  feemarket?: {
    params: { fee_denom: string; min_base_gas_price: string; [k: string]: any }
    state: { base_gas_price: string; [k: string]: any }
    [k: string]: any
  }
  genutil?: {
    gen_txs?: any[]
    [k: string]: any
  }
  [module: string]: Record<string, any> | undefined
}

/** Genesis JSON structure following raw cosmos-sdk proto JSON (snake_case). */
export type Genesis = {
  chain_id?: string
  initial_height?: string | number
  genesis_time?: string
  consensus?: Record<string, any>
  validators?: Record<string, any>[]
  app_state: GenesisAppState
  [key: string]: any
}

/** Declarative partial genesis object (deep-merged) or mutating/returning callback. */
export type GenesisPatch =
  | DeepPartial<Genesis>
  | ((genesis: Genesis) => Genesis | void)

/** Scalar TOML value supported by the typed config patcher. */
export type TomlPrimitive = string | number | boolean

/** TOML value supported in `configToml` / `appToml` patches. */
export type TomlValue = TomlPrimitive | readonly TomlPrimitive[]

/** Dotted-path TOML patch map (e.g. `{ 'consensus.timeout_commit': '500ms' }`). */
export type TomlPatch = Readonly<Record<string, TomlValue>>

/** End-user file patches matching a Cosmos node's three config/state files. */
export type Patch = {
  /** Applied after `collect-gentxs` / validator setup so both `app_state` and top-level fields stick. */
  genesis?: GenesisPatch
  /** Patches applied to `config/config.toml`. */
  configToml?: TomlPatch
  /** Patches applied to `config/app.toml`. */
  appToml?: TomlPatch
}

export type Account = {
  /** BIP39 mnemonic for key derivation. */
  mnemonic: string
  /**
   * Coins to fund (e.g. "1000000000stake"). Multi-coin strings are allowed;
   * denoms are sorted automatically (the SDK requires ascending order).
   */
  coins: string
  /** Account name for keyring. @default "test-{index}" */
  name?: string
}

/** Resolved key derivation metadata advertised by a chain instance (e.g. for Hermes). */
export type AccountDerivation = {
  /** Key derivation scheme identifier (e.g. `'cosmos'`, or extension-supplied schemes). */
  type: string
  /** BIP-44 HD path used for key derivation. */
  hdPath: string
  /** Optional proto Any type URL for custom public key types. */
  pkTypeUrl?: string
}

/** Partial derivation override accepted on chain parameters. */
export type DerivationOverride = Partial<AccountDerivation>

/** Explicit port overrides for a Cosmos SDK chain. Any omitted port is auto-allocated on `start()`. */
export type Ports = {
  /** CometBFT RPC port. Omit to auto-assign on start(). */
  rpc?: number
  /** gRPC listen port. Omit to auto-assign on start(). */
  grpc?: number
  /** REST API listen port. Omit to auto-assign on start(). */
  api?: number
  /** P2P listen port. Omit to auto-assign on start(). */
  p2p?: number
  /** Legacy gRPC-Web listen port. Omit to auto-assign on start(). */
  grpcWeb?: number
  /** pprof listen port. Omit to auto-assign on start(). */
  pprof?: number
}

/** Common parameters shared by every Cosmos chain instance (excluding runtime source). */
export type BaseParameters = {
  /** Chain ID. @default "starskiff-1" */
  chainId?: string
  /** Native staking/bond denom. @default "stake" */
  denom?: string
  /** Bech32 address prefix. @default "cosmos" */
  prefix?: string
  /** Accounts to fund in genesis. */
  accounts?: Account[]
  /** Minimum gas prices. @default "0{feeDenom}" */
  minimumGasPrices?: string
  /** Validator account initial balance (amount only, denom appended). */
  validatorBalance?: string
  /** Validator self-delegation amount (amount only, denom appended). */
  validatorStake?: string
  /**
   * Number of additional bonded validators to create at genesis (`validator-1`, …).
   * Each gets a distinct consensus key while keeping primary voting power > 2/3.
   * @default 0
   */
  extraValidators?: number
  /** Explicit port overrides. Any omitted port is auto-allocated on `start()`. */
  ports?: Ports
  /** Override account derivation metadata (used by relayers such as Hermes). */
  derivation?: DerivationOverride
  /** Patch `genesis.json`, `config.toml`, or `app.toml` for this instance. */
  patch?: Patch
}

/** A running or configurable Cosmos chain instance. */
export type Instance = BaseInstance & {
  chainId: string
  /** Native staking/bond denom. */
  denom: string
  /** Fee and governance denom (equals `denom` unless split by the chain). */
  feeDenom: string
  prefix: string
  decimals: number
  /** gRPC port (`0` before `start()` when auto-assigned). */
  grpcPort: number
  /** REST API port (`0` before `start()` when auto-assigned). */
  apiPort: number
  /** Account derivation metadata for relayers and wallets. */
  derivation: AccountDerivation
  /** `http://{host}:{port}` — CometBFT RPC endpoint. */
  rpcUrl: string
  /** `http://{host}:{grpcPort}` — gRPC endpoint. */
  grpcUrl: string
  /** `http://{host}:{apiPort}` — REST (Cosmos SDK API) endpoint. */
  apiUrl: string
}

/** Resolved chain identity values available to hooks during setup and start. */
export type ChainContext = {
  name: string
  binary: string
  image: string | undefined
  chainId: string
  denom: string
  feeDenom: string
  prefix: string
  decimals: number
  derivation: AccountDerivation
  validatorBalance: string
  validatorStake: string
  minimumGasPrices: string | undefined
}

/** Context passed to runtime/startArgs callbacks at start time. */
export type RuntimeContext = ChainContext & {
  /** Home directory path inside the active runtime (`/chain` in Docker, host temp dir for binary). */
  homeDir: string
  /** Whether the instance is executing inside a container image. */
  isContainer: boolean
  /** Resolved concrete ports for this start. */
  ports: Readonly<Record<string, number>>
}

/** Context passed to TOML patch callbacks after ports are allocated. */
export type TomlContext = ChainContext & {
  ports: Readonly<Record<string, number>>
}

/** Context passed to readiness checks during startup polling. */
export type ReadinessContext = {
  host: string
  ports: Readonly<Record<string, number>>
  signal: AbortSignal
}

/** Context passed to custom validator registration hooks (e.g. THORChain). */
export type ValidatorSetupContext = {
  genesis: Genesis
  genesisPath: string
  /** Aborted when the managed start operation times out. */
  signal: AbortSignal
  run: (args: string[], options?: { input?: string }) => Promise<{ stdout: string; stderr: string }>
}

export type ValidatorSetupHook = (context: ValidatorSetupContext) => Promise<void>

export type GenesisHook =
  | DeepPartial<Genesis>
  | ((genesis: Genesis, context: ChainContext) => Genesis | void)

/** Chain identity and denomination defaults provided by `Cosmos.define` or extensions. */
export type ChainDefaults = {
  chainId?: string
  denom?: string
  feeDenom?: string
  prefix?: string
  decimals?: number
  validatorBalance?: string
  validatorStake?: string
  minimumGasPrices?: string
  derivation?: AccountDerivation
}

/** Shared declarative configuration accepted by `Cosmos.define`, `.extend(...)`, and `plan.configure(...)`. */
export type ChainConfig = {
  /** Default chain identity, denom, decimals, and derivation. */
  defaults?: ChainDefaults
  /** CLI path for genesis subcommands. Use `[]` for SDK forks with root commands. @default ['genesis'] */
  genesisCommand?: string[]
  /** Chain-level genesis hooks. */
  genesis?: {
    /** Runs after default denom patching, before `add-genesis-account` / `gentx`. */
    beforeGentx?: GenesisHook
    /** Runs after `collect-gentxs` / validator setup, before user `patch.genesis`. */
    afterGentx?: GenesisHook
    /** Runs after user `patch.genesis` (e.g. normalizers such as `xrplevm` `initial_height`). */
    finalize?: GenesisHook
  }
  /** Replaces default staking gentxs for chains with a custom validator registry. */
  validators?: ValidatorSetupHook
  /** Required `config.toml` patches (throws if a target key is missing). */
  configToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  /** Optional `config.toml` patches (applied only when the target key exists). */
  optionalConfigToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  /** Required `app.toml` patches (throws if a target key is missing). */
  appToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  /** Optional `app.toml` patches (applied only when the target key exists). */
  optionalAppToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  /** Extra CLI flags appended to `<binary> start`. */
  startArgs?: string[] | ((context: RuntimeContext) => string[])
  /** Runtime environment and read-only container mounts. */
  runtime?: RuntimeOptions | ((context: RuntimeContext) => RuntimeOptions)
  /** Extra readiness check ANDed with CometBFT height > 0. */
  readiness?: (context: ReadinessContext) => Promise<boolean>
  /** Synchronous parameter/config validation executed when constructing the instance. */
  validate?: (context: ChainContext) => void
}

/** Options accepted by `Cosmos.define`. */
export type DefineOptions<
  DefaultImage extends string | undefined = string | undefined,
  Meta extends Record<string, unknown> = {},
  OmitKeys extends keyof BaseParameters & string = never,
> = ChainConfig & {
  /** Instance name (e.g. `"wasmd"`, `"xpla"`). */
  name: string
  /** Default executable name (used inside containers and as host fallback). */
  binary: string
  /** Pinned container image. Omit to require callers to pass `image` or `binary`. */
  defaultImage?: DefaultImage
  /** Typed metadata properties attached to the factory and inherited by `.extend(...)`. */
  meta?: Meta
  /** Base parameters excluded from the factory signature and rejected at runtime. */
  omit?: readonly OmitKeys[]
}

export type CosmosRuntimeOptions = RuntimeOptions
export type { InstanceOptions }
