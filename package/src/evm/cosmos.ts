import { extension, type Extension } from '../cosmos/extension.js'
import { assertEthermintPkTypeUrl, assertValidEvmChainId, createEvmEndpoint } from './endpoint.js'
import { normalizeActiveStaticPrecompiles } from './precompiles.js'
import {
  DEFAULT_COSMOS_EVM_PK_TYPE_URL,
  type CosmosEvmOptions,
  type CosmosEvmParameters,
  type CosmosEvmParamsFor,
  type DefiniteChainIdOption,
  type EndpointInstance,
} from './types.js'

const EVM_CHAIN_ID_FLAG = '--evm.evm-chain-id'

function isEvmChainIdFlag(arg: string): boolean {
  return arg === EVM_CHAIN_ID_FLAG || arg.startsWith(`${EVM_CHAIN_ID_FLAG}=`)
}

/**
 * Standard `cosmos/evm` extension for Cosmos SDK chains using the `x/vm`
 * module (e.g. `evmd`, `xplad`, `xrplevm`, `mantra`, `marood`).
 *
 * Configures:
 * - JSON-RPC listener (`app.toml`, Docker port publishing, `eth_blockNumber` readiness)
 * - Optional ephemeral WebSocket port to avoid concurrent `8546` collisions
 * - Ethermint (`eth_secp256k1`, coin type 60) account derivation metadata
 * - `evm.params.evm_denom`, `bank.denom_metadata`, and optional `evm.preinstalls`
 * - EIP-55 checksummed & sorted `evm.params.active_static_precompiles`
 * - Validated `--evm.evm-chain-id` flag resolved against final chain context
 */
export function cosmos<AllowOverride extends boolean = true>(
  options: Omit<CosmosEvmOptions<AllowOverride>, 'chainId'> & { chainId: DefiniteChainIdOption },
): Extension<CosmosEvmParamsFor<AllowOverride>, EndpointInstance<true>>
export function cosmos<AllowOverride extends boolean = true>(
  options: Omit<CosmosEvmOptions<AllowOverride>, 'defaultChainId'> & {
    defaultChainId: DefiniteChainIdOption
  },
): Extension<CosmosEvmParamsFor<AllowOverride>, EndpointInstance<true>>
export function cosmos<AllowOverride extends boolean = true>(
  options?: CosmosEvmOptions<AllowOverride>,
): Extension<CosmosEvmParamsFor<AllowOverride>, EndpointInstance<false>>
export function cosmos<AllowOverride extends boolean = true>(
  options: CosmosEvmOptions<AllowOverride> = {},
): Extension<CosmosEvmParamsFor<AllowOverride>, any> {
  const {
    precompiles: defaultPrecompiles,
    preinstalls,
    denomMetadata,
    chainId: explicitChainIdOption,
    defaultChainId: compiledChainIdOption,
    allowChainIdOverride = true,
    pkTypeUrl = DEFAULT_COSMOS_EVM_PK_TYPE_URL,
    ephemeralWs = true,
  } = options

  return extension<CosmosEvmParameters, EndpointInstance<boolean>>(({ params, plan }) => {
    if (
      !allowChainIdOverride &&
      'evmChainId' in params &&
      (params as { evmChainId?: unknown }).evmChainId !== undefined
    ) {
      throw new Error('evmChainId cannot be overridden when allowChainIdOverride is false.')
    }
    const requestedChainId = allowChainIdOverride ? params.evmChainId : undefined

    const resolveExplicitChainId = () => {
      if (requestedChainId !== undefined) return requestedChainId
      return typeof explicitChainIdOption === 'function'
        ? explicitChainIdOption(plan.context())
        : explicitChainIdOption
    }

    const resolveAdvertisedChainId = () => {
      const explicit = resolveExplicitChainId()
      if (explicit !== undefined) return explicit
      return typeof compiledChainIdOption === 'function'
        ? compiledChainIdOption(plan.context())
        : compiledChainIdOption
    }

    // Reject conflicting `--evm.evm-chain-id` flags regardless of extension order
    // (checked synchronously on static args AND on full callback args at start).
    plan.validateStartArgs((args, { phase }) => {
      const explicit = resolveExplicitChainId()
      const advertised = resolveAdvertisedChainId()
      if (advertised === undefined && allowChainIdOverride) return
      const flagCount = args.filter(isEvmChainIdFlag).length
      const maxAllowed = phase === 'resolved' && explicit !== undefined ? 1 : 0
      if (flagCount > maxAllowed) {
        if (explicit !== undefined) {
          throw new Error(`evmChainId cannot be combined with ${EVM_CHAIN_ID_FLAG} in startArgs.`)
        }
        if (allowChainIdOverride) {
          throw new Error(
            `${EVM_CHAIN_ID_FLAG} cannot be passed in startArgs when defaultChainId (${advertised}) is configured; pass the evmChainId parameter instead.`,
          )
        }
        throw new Error(
          `${EVM_CHAIN_ID_FLAG} cannot be passed in startArgs when EVM chain ID overrides are disabled.`,
        )
      }
    })

    // Preserve three-state semantics of `activeStaticPrecompiles`:
    // omitted → chain default; explicit `undefined` → leave untouched;
    // `[]` → disable all; `[...]` → overwrite.
    const activeStaticPrecompiles =
      'activeStaticPrecompiles' in params ? params.activeStaticPrecompiles : defaultPrecompiles

    plan.configure({
      defaults: {
        derivation: {
          type: 'ethermint',
          hdPath: "m/44'/60'/0'/0/0",
          pkTypeUrl,
        },
      },
      validate: (ctx) => {
        assertEthermintPkTypeUrl(ctx)
        const explicit = resolveExplicitChainId()
        if (explicit !== undefined) assertValidEvmChainId(explicit)
      },
      startArgs: () => {
        const explicit = resolveExplicitChainId()
        return explicit === undefined ? [] : [EVM_CHAIN_ID_FLAG, String(explicit)]
      },
      genesis: {
        beforeGentx(genesis, resolved) {
          const evm = genesis.app_state.evm as
            | {
                params?: {
                  evm_denom?: string
                  extended_denom_options?: { extended_denom: string }
                  active_static_precompiles?: readonly string[]
                }
                preinstalls?: unknown[]
              }
            | undefined

          if (evm?.params && activeStaticPrecompiles !== undefined) {
            evm.params.active_static_precompiles =
              normalizeActiveStaticPrecompiles(activeStaticPrecompiles)
          }

          if (evm && preinstalls !== undefined) {
            evm.preinstalls = preinstalls.map((contract) => ({ ...contract }))
          }

          const feeDenom = resolved.feeDenom
          if (evm?.params) {
            evm.params.evm_denom = feeDenom
            if (evm.params.extended_denom_options) {
              evm.params.extended_denom_options.extended_denom = feeDenom
            }
          }

          if (genesis.app_state.bank) {
            const display = denomMetadata?.display ?? feeDenom.replace(/^[au]/, '')
            const denomUnits =
              display === feeDenom
                ? [{ denom: feeDenom, exponent: 0, aliases: [] }]
                : [
                    { denom: feeDenom, exponent: 0, aliases: [] },
                    { denom: display, exponent: resolved.decimals, aliases: [] },
                  ]
            genesis.app_state.bank.denom_metadata = [
              {
                description: `The native token for ${resolved.name}.`,
                denom_units: denomUnits,
                base: feeDenom,
                display,
                name: denomMetadata?.name ?? display.toUpperCase(),
                symbol: denomMetadata?.symbol ?? display.toUpperCase(),
                uri: '',
                uri_hash: '',
              },
            ]
          }
        },
      },
    })

    return createEvmEndpoint({
      params,
      plan,
      chainId: resolveAdvertisedChainId,
      ephemeralWs,
    })
  }) as Extension<CosmosEvmParamsFor<AllowOverride>, any>
}
