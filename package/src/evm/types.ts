import type { ChainContext, Instance as CosmosInstance, TomlPatch } from '../cosmos/types.js'

/** Default pk proto URL for cosmos/evm (ethsecp256k1) chains. */
export const DEFAULT_COSMOS_EVM_PK_TYPE_URL = '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey'

/** Legacy Ethermint pk proto URL (e.g. Cronos, older Evmos forks). */
export const LEGACY_ETHERMINT_PK_TYPE_URL = '/ethermint.crypto.v1.ethsecp256k1.PubKey'

/** A contract preinstalled at genesis via `app_state.evm.preinstalls`. */
export type Preinstall = {
  name: string
  address: string
  code: string
}

/** Optional overrides for `bank.denom_metadata` seeded by `Evm.cosmos(...)`. */
export type DenomMetadataOptions = {
  display?: string
  symbol?: string
  name?: string
}

export type Ports = {
  /** JSON-RPC (EVM) listen port. Omit to auto-assign on start(). */
  evm?: number
}

/** Extra properties exposed on any EVM-enabled chain instance. */
export type EndpointInstance<HasChainId extends boolean = false> = {
  /** JSON-RPC (EVM) port (`0` before `start()` when auto-assigned). */
  evmPort: number
  /** `http://{host}:{evmPort}` — JSON-RPC (EVM) endpoint. */
  evmUrl: string
} & (HasChainId extends true
  ? {
      /** EIP-155 EVM chain ID. */
      evmChainId: number
    }
  : {
      /** EIP-155 EVM chain ID when known or configured. */
      evmChainId?: number
    })

/** Full EVM-enabled Cosmos chain instance type. */
export type Instance = CosmosInstance & EndpointInstance<false>

/** Parameters added by `Evm.endpoint(...)`. */
export type EndpointParameters = {
  ports?: Ports
}

/** Parameters added by `Evm.ethermint(...)`. */
export type EthermintParameters = {
  ports?: Ports
}

/** Parameters added by `Evm.cosmos(...)`. */
export type CosmosEvmParameters = {
  ports?: Ports
  /** EIP-155 EVM chain ID passed via `--evm.evm-chain-id`. */
  evmChainId?: number
  /**
   * EVM static precompiles written to `evm.params.active_static_precompiles`.
   *
   * - omitted: chain default (if configured)
   * - explicit `undefined`: leave genesis untouched (binary compiled-in default)
   * - `[]`: disable all precompiles
   * - `[...]`: overwrite with the given addresses
   */
  activeStaticPrecompiles?: readonly string[] | undefined
}

/** Narrowed `Evm.cosmos(...)` parameters reflecting `allowChainIdOverride`. */
export type CosmosEvmParamsFor<AllowOverride extends boolean> = [AllowOverride] extends [false]
  ? Omit<CosmosEvmParameters, 'evmChainId'>
  : CosmosEvmParameters

/** Internal helper for definite EIP-155 chain ID options (not re-exported from `evm/index.ts`). */
export type DefiniteChainIdOption = number | ((context: ChainContext) => number)
type ChainIdOption = number | ((context: ChainContext) => number | undefined)

export type EndpointOptions = {
  /** Known or derived EIP-155 EVM chain ID to advertise on the instance. */
  chainId?: ChainIdOption
  /** Custom `app.toml` mapping for the EVM listener. Defaults to cosmos-evm `json-rpc.*`. */
  appToml?: (port: number) => TomlPatch
  /**
   * `app.toml` listener keys managed by `ports.evm` when supplying a custom `appToml` mapper.
   * When `appToml` is omitted, `'json-rpc.address'` is always protected (even if `appTomlKeys` is empty).
   */
  appTomlKeys?: readonly string[]
}

export type CosmosEvmOptions<AllowOverride extends boolean = boolean> = {
  /** Default `evm.params.active_static_precompiles` for this chain. */
  precompiles?: readonly string[]
  /** Contracts preinstalled at genesis via `app_state.evm.preinstalls`. */
  preinstalls?: readonly Preinstall[]
  /** Override `bank.denom_metadata` display unit, symbol, and currency name. */
  denomMetadata?: DenomMetadataOptions
  /**
   * Explicit EIP-155 EVM chain ID passed via `--evm.evm-chain-id`.
   * Use this when the binary's compiled-in default does not match the chain preset.
   */
  chainId?: ChainIdOption
  /**
   * Compiled-in EVM chain ID advertised on `instance.evmChainId` without passing
   * `--evm.evm-chain-id` unless the caller explicitly supplies `evmChainId`.
   */
  defaultChainId?: ChainIdOption
  /** Whether callers can override `evmChainId` (or pass `--evm.evm-chain-id` in `startArgs`). @default true */
  allowChainIdOverride?: AllowOverride
  /** Override ethermint pubkey proto URL. @default {@link DEFAULT_COSMOS_EVM_PK_TYPE_URL} */
  pkTypeUrl?: string
  /** Bind websocket listener to an ephemeral port to avoid concurrent 8546 collisions. @default true */
  ephemeralWs?: boolean
}

export type EthermintOptions = {
  /** Known EIP-155 EVM chain ID advertised on the instance. */
  chainId?: ChainIdOption
  /** Pubkey proto URL for Hermes derivation. @default {@link LEGACY_ETHERMINT_PK_TYPE_URL} */
  pkTypeUrl?: string
  /** Optional `consensus.params.block.max_gas` value for Ethermint base-fee calculation. */
  blockMaxGas?: string
  /** Bind websocket listener to an ephemeral port to avoid concurrent 8546 collisions. @default true */
  ephemeralWs?: boolean
}
