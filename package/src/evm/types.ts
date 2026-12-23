import type { ChainContext, Instance as CosmosInstance, TomlPatch } from '../cosmos/types.js'

/** Default pk proto URL for cosmos/evm (ethsecp256k1) chains. */
export const DEFAULT_COSMOS_EVM_PK_TYPE_URL = '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey'

/** Legacy Ethermint pk proto URL (e.g. Cronos, older Evmos forks). */
export const LEGACY_ETHERMINT_PK_TYPE_URL = '/ethermint.crypto.v1.ethsecp256k1.PubKey'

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
} & (HasChainId extends true ? {
  /** EIP-155 EVM chain ID. */
  evmChainId: number
} : {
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
export type CosmosEvmParameters<AllowChainIdOverride extends boolean = true> = {
  ports?: Ports
  /**
   * EVM static precompiles written to `evm.params.active_static_precompiles`.
   *
   * - omitted: chain default (if configured)
   * - explicit `undefined`: leave genesis untouched (binary compiled-in default)
   * - `[]`: disable all precompiles
   * - `[...]`: overwrite with the given addresses
   */
  activeStaticPrecompiles?: readonly string[] | undefined
} & (AllowChainIdOverride extends true ? {
  /** EIP-155 EVM chain ID passed via `--evm.evm-chain-id`. */
  evmChainId?: number
} : {})

/** Guaranteed EIP-155 chain ID option (static number or callback always returning a number). */
export type DefiniteChainIdOption = number | ((context: ChainContext) => number)

/** Nullable EIP-155 chain ID option (callback may return `undefined`). */
export type MaybeChainIdOption = number | ((context: ChainContext) => number | undefined)

export type EndpointOptions = {
  /** Known or derived EIP-155 EVM chain ID to advertise on the instance. */
  chainId?: MaybeChainIdOption
  /** Custom `app.toml` mapping for the EVM listener. Defaults to cosmos-evm `json-rpc.*`. */
  appToml?: (port: number) => TomlPatch
}

export type CosmosEvmOptions<AllowChainIdOverride extends boolean = true> = {
  /** Default `evm.params.active_static_precompiles` for this chain. */
  precompiles?: readonly string[]
  /**
   * Explicit EIP-155 EVM chain ID passed via `--evm.evm-chain-id`.
   * Use this when the binary's compiled-in default does not match the chain preset.
   */
  chainId?: MaybeChainIdOption
  /**
   * Compiled-in EVM chain ID advertised on `instance.evmChainId` without passing
   * `--evm.evm-chain-id` unless the caller explicitly supplies `evmChainId`.
   */
  defaultChainId?: MaybeChainIdOption
  /** Whether callers can override `evmChainId`. @default true */
  allowChainIdOverride?: AllowChainIdOverride
  /** Override ethermint pubkey proto URL. @default {@link DEFAULT_COSMOS_EVM_PK_TYPE_URL} */
  pkTypeUrl?: string
  /** Seed `evm.params.evm_denom` and decimal-scaled `bank.denom_metadata` automatically. @default true */
  seedDenomMetadata?: boolean
  /** Bind websocket listener to an ephemeral port to avoid concurrent 8546 collisions. @default true */
  ephemeralWs?: boolean
}

export type EthermintOptions = {
  /** Known EIP-155 EVM chain ID advertised on the instance. */
  chainId?: MaybeChainIdOption
  /** Pubkey proto URL for Hermes derivation. @default {@link LEGACY_ETHERMINT_PK_TYPE_URL} */
  pkTypeUrl?: string
  /** Optional `consensus.params.block.max_gas` value for Ethermint base-fee calculation. */
  blockMaxGas?: string
  /** Bind websocket listener to an ephemeral port to avoid concurrent 8546 collisions. @default true */
  ephemeralWs?: boolean
}
