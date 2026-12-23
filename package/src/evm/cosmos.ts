import { extension, type Extension } from '../cosmos/extension.js'
import { assertValidEvmChainId, pollEvmReadiness } from './endpoint.js'
import { normalizeActiveStaticPrecompiles } from './precompiles.js'
import {
  DEFAULT_COSMOS_EVM_PK_TYPE_URL,
  type CosmosEvmOptions,
  type CosmosEvmParameters,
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
 * - `evm.params.evm_denom` + decimal-scaled `bank.denom_metadata`
 * - EIP-55 checksummed & sorted `evm.params.active_static_precompiles`
 * - Validated `--evm.evm-chain-id` flag resolved against final chain context
 */
export function cosmos<AllowChainIdOverride extends boolean = true>(
  options: Omit<CosmosEvmOptions<AllowChainIdOverride>, 'chainId'> & {
    chainId: DefiniteChainIdOption
  },
): Extension<CosmosEvmParameters<AllowChainIdOverride>, EndpointInstance<true>>
export function cosmos<AllowChainIdOverride extends boolean = true>(
  options: Omit<CosmosEvmOptions<AllowChainIdOverride>, 'defaultChainId'> & {
    defaultChainId: DefiniteChainIdOption
  },
): Extension<CosmosEvmParameters<AllowChainIdOverride>, EndpointInstance<true>>
export function cosmos<AllowChainIdOverride extends boolean = true>(
  options?: CosmosEvmOptions<AllowChainIdOverride>,
): Extension<CosmosEvmParameters<AllowChainIdOverride>, EndpointInstance<false>>
export function cosmos<AllowChainIdOverride extends boolean = true>(
  options: CosmosEvmOptions<AllowChainIdOverride> = {},
): Extension<CosmosEvmParameters<AllowChainIdOverride>, any> {
  const {
    precompiles: defaultPrecompiles,
    chainId: explicitChainIdOption,
    defaultChainId: compiledChainIdOption,
    allowChainIdOverride = true as AllowChainIdOverride,
    pkTypeUrl = DEFAULT_COSMOS_EVM_PK_TYPE_URL,
    seedDenomMetadata = true,
    ephemeralWs = true,
  } = options

  return extension<CosmosEvmParameters<AllowChainIdOverride>, EndpointInstance<boolean>>(({ params, plan }) => {
    const getEvmPort = plan.addPort('evm', params.ports?.evm)

    plan.setDerivation({
      type: 'ethermint',
      hdPath: "m/44'/60'/0'/0/0",
      pkTypeUrl,
    })

    const requestedChainId = allowChainIdOverride
      ? (params as { evmChainId?: number }).evmChainId
      : undefined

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

    plan.validate((ctx) => {
      if (ctx.derivation.type === 'ethermint' && !ctx.derivation.pkTypeUrl) {
        throw new Error('derivation: "pkTypeUrl" is required when configuring ethermint derivation.')
      }
      const explicit = resolveExplicitChainId()
      if (explicit !== undefined) assertValidEvmChainId(explicit)
      const advertised = resolveAdvertisedChainId()
      if (advertised !== undefined) assertValidEvmChainId(advertised)
    })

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
          throw new Error(
            `evmChainId cannot be combined with ${EVM_CHAIN_ID_FLAG} in startArgs.`,
          )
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

    plan.startArgs(() => {
      const explicit = resolveExplicitChainId()
      return explicit === undefined ? [] : [EVM_CHAIN_ID_FLAG, String(explicit)]
    })

    plan.appToml(({ ports }) => ({
      'json-rpc.enable': true,
      'json-rpc.address': `0.0.0.0:${ports.evm}`,
    }))
    if (ephemeralWs) {
      plan.appToml({ 'json-rpc.ws-address': '127.0.0.1:0' }, { optional: true })
    }

    // Preserve three-state semantics of `activeStaticPrecompiles`:
    // omitted → chain default; explicit `undefined` → leave untouched;
    // `[]` → disable all; `[...]` → overwrite.
    const activeStaticPrecompiles =
      'activeStaticPrecompiles' in params
        ? params.activeStaticPrecompiles
        : defaultPrecompiles

    plan.beforeGentx((genesis, resolved) => {
      const evm = genesis.app_state.evm as
        | {
            params?: {
              evm_denom?: string
              extended_denom_options?: { extended_denom: string }
              active_static_precompiles?: readonly string[]
            }
          }
        | undefined

      if (evm?.params && activeStaticPrecompiles !== undefined) {
        evm.params.active_static_precompiles = normalizeActiveStaticPrecompiles(activeStaticPrecompiles)
      }

      if (seedDenomMetadata) {
        const feeDenom = resolved.feeDenom
        if (evm?.params) {
          evm.params.evm_denom = feeDenom
          if (evm.params.extended_denom_options) {
            evm.params.extended_denom_options.extended_denom = feeDenom
          }
        }

        if (genesis.app_state.bank) {
          const display = resolved.displayDenom ?? feeDenom.replace(/^[au]/, '')
          const denomUnits = display === feeDenom
            ? [{ denom: feeDenom, exponent: 0, aliases: [] }]
            : [
                { denom: feeDenom, exponent: 0, aliases: [] },
                { denom: display, exponent: resolved.decimals, aliases: [] },
              ]
          genesis.app_state.bank.denom_metadata = [{
            description: `The native token for ${resolved.name}.`,
            denom_units: denomUnits,
            base: feeDenom,
            display,
            name: resolved.currencyName ?? display.toUpperCase(),
            symbol: resolved.currencySymbol ?? display.toUpperCase(),
            uri: '',
            uri_hash: '',
          }]
        }
      }
    })

    plan.readiness(({ host, ports, signal }) => pollEvmReadiness(host, ports.evm, signal))

    return {
      get evmPort() { return getEvmPort() },
      get evmUrl() { return plan.requireUrl('evm', 'evm') },
      get evmChainId() { return resolveAdvertisedChainId() },
    } as EndpointInstance<boolean>
  })
}
