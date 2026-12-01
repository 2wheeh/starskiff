import * as Instance from '../Instance.js'
import { cosmosEvmBase, type CosmosEvmChainParameters, type Genesis } from '../cosmos.js'
import { resolveInstanceImage } from '../docker.js'
import type { OptionalInstanceSource } from '../source.js'

/**
 * Official MANTRA chain v8.9.0-pre.4 image, pinned by immutable multi-arch
 * manifest digest. This version is running on mainnet (`mantra-1`, checked
 * 2026-12-01) despite its prerelease suffix. Used unless the caller opts into
 * a binary.
 */
export const MANTRA_DEFAULT_IMAGE =
  'ghcr.io/mantra-chain/mantrachain@sha256:d74f95428439a3ef6b767315abac07ff9fb353c6b1be37b5f72ffc86812645a3'

/**
 * Default active static precompiles for mantra.
 *
 * Mirrors MANTRA mainnet's live `evm.params.active_static_precompiles`
 * (queried from `mantra-1`), sorted ascending as required by cosmos-evm
 * genesis validation. A fresh `mantrachaind init` leaves the set EMPTY, so
 * without this none of the precompiles are callable locally.
 */
export const MANTRA_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000800', // Staking
  '0x0000000000000000000000000000000000000801', // Distribution
  '0x0000000000000000000000000000000000000802', // ICS20
  '0x0000000000000000000000000000000000000805', // Gov
  '0x0000000000000000000000000000000000000a01', // MANTRA app-side precompile
]

export type MantraParameters = Omit<CosmosEvmChainParameters, 'image'> &
  OptionalInstanceSource & {
    /** EIP-155 EVM chain id, exposed as `eth_chainId`. @default 5888 (mainnet) */
    evmChainId?: number
    /** Chain-specific genesis patch, chained after mantra's defaults. */
    patchGenesis?: (genesis: Genesis) => Genesis
  }

/**
 * Defines a mantra (MANTRA chain) instance.
 *
 * MANTRA is a cosmos/evm chain (EVM live on mainnet since v8) with CosmWasm on
 * top: SDK + EVM + wasm + tokenfactory. Its 18-decimal native denom is
 * `amantra` with the `mantra` bech32 prefix. Defaults mirror mainnet: cosmos
 * chain id `mantra-1`, `eth_chainId` 5888.
 *
 * MANTRA publishes an official multi-arch image, so this instance is
 * container-first on {@link MANTRA_DEFAULT_IMAGE}. Docker must be running.
 * As with every instance, pass `binary` to run a local executable, or `image`
 * to bind your own.
 *
 * @example
 * ```ts
 * const instance = Instance.mantra({
 *   accounts: [{ mnemonic: '...', coins: '1000000000000000000000amantra' }],
 * })
 * await instance.start()
 * // eth_chainId → 5888
 * await instance.stop()
 * ```
 */
export const mantra = Instance.define((parameters?: MantraParameters) => {
  const params = parameters || {}
  const {
    binary = 'mantrachaind',
    chainId = 'mantra-1',
    denom = 'amantra',
    prefix = 'mantra',
    // 18-decimal denom needs large amounts (power reduction 1e18).
    validatorBalance = '100000000000000000000000', // 1e23
    validatorStake = '10000000000000000000000', // 1e22
    evmChainId = 5888,
    patchGenesis: userPatch,
    ...rest
  } = params

  const image = resolveInstanceImage('mantra', params, MANTRA_DEFAULT_IMAGE)

  // Preserve the three-state semantics of `activeStaticPrecompiles`:
  // omitted → mantra mainnet set; explicit `undefined` → pass through (binary
  // default, which is empty); `[]` → disable all; `[...]` → overwrite.
  const activeStaticPrecompiles =
    'activeStaticPrecompiles' in params
      ? params.activeStaticPrecompiles
      : MANTRA_DEFAULT_PRECOMPILES

  return cosmosEvmBase({
    binary,
    name: 'mantra',
    chainId,
    denom,
    prefix,
    validatorBalance,
    validatorStake,
    ...rest,
    image,
    evmChainId,
    activeStaticPrecompiles,
    patchGenesis: (genesis) => {
      // A fresh `mantrachaind init` writes cosmos/evm module defaults:
      // evm_denom `aatom` and no bank denom metadata. Point the EVM at the
      // native denom and provide the 18-decimal metadata it requires.
      const evm = (genesis.app_state as Record<string, unknown>).evm as
        | { params: { evm_denom?: string; extended_denom_options?: { extended_denom: string } } }
        | undefined
      if (evm?.params) {
        evm.params.evm_denom = denom
        if (evm.params.extended_denom_options) {
          evm.params.extended_denom_options.extended_denom = denom
        }
      }

      const display = denom.replace(/^a/, '')
      if (genesis.app_state.bank) {
        // If denom has no leading `a` (e.g. plain "stake"), display === denom
        // — a second denom_units entry would duplicate the denom and fail
        // genesis validation, so collapse to a single unit in that case.
        const denomUnits =
          display === denom
            ? [{ denom, exponent: 0, aliases: [] }]
            : [
                { denom, exponent: 0, aliases: [] },
                { denom: display, exponent: 18, aliases: [] },
              ]
        genesis.app_state.bank.denom_metadata = [
          {
            description: 'The native token.',
            denom_units: denomUnits,
            base: denom,
            display,
            name: display.toUpperCase(),
            symbol: display.toUpperCase(),
            uri: '',
            uri_hash: '',
          },
        ]
      }

      return userPatch ? userPatch(genesis) : genesis
    },
  })
})
