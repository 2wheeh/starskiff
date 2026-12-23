import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/**
 * Default active static precompiles for xplad.
 * Mirrors XPLA v1.16's active_static_precompiles on mainnet, sorted ascending
 * as required by cosmos-evm genesis validation.
 */
export const XPLA_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000100', // P256
  '0x0000000000000000000000000000000000000400', // Bech32
  '0x0000000000000000000000000000000000000800', // Staking
  '0x0000000000000000000000000000000000000801', // Distribution
  '0x0000000000000000000000000000000000000804', // Bank
  '0x0000000000000000000000000000000000000805', // Gov
  '0x0000000000000000000000000000000000000806', // Slashing
  '0x1000000000000000000000000000000000000004', // Wasm
  '0x1000000000000000000000000000000000000005', // Auth
]

/** Official XPLA v1.16.0 image from XPLA's GHCR registry. */
export const XPLA_DEFAULT_IMAGE = 'ghcr.io/xpladev/xpla:v1.16.0'

/**
 * Defines an xplad (XPLA) instance — Cosmos SDK + cosmos/evm + CosmWasm.
 * 18-decimal native denom (`axpla`), container-first on `Instance.xplad.defaultImage`.
 */
export const xplad = Cosmos.define({
  name: 'xpla',
  binary: 'xplad',
  defaultImage: XPLA_DEFAULT_IMAGE,
  defaults: {
    chainId: 'dimension_37-1',
    denom: 'axpla',
    prefix: 'xpla',
    decimals: 18,
  },
})
  .extend(
    Evm.cosmos({
      precompiles: XPLA_DEFAULT_PRECOMPILES,
      defaultChainId: 37,
    }),
  )
  .withMeta({ defaultPrecompiles: XPLA_DEFAULT_PRECOMPILES })

export type XpladParameters = NonNullable<Parameters<typeof xplad>[0]>
