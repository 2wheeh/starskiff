import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/** Official MANTRA chain v8.10.1 multi-arch image, pinned by digest. */
export const MANTRA_DEFAULT_IMAGE =
  'ghcr.io/mantra-chain/mantrachain@sha256:44a5fb4c478767bd619facdba87d9823d13bceca5d636e3a31fbe3c6853d0beb'

/** Default active static precompiles mirroring MANTRA mainnet (`mantra-1`). */
export const MANTRA_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000800', // Staking
  '0x0000000000000000000000000000000000000801', // Distribution
  '0x0000000000000000000000000000000000000802', // ICS20
  '0x0000000000000000000000000000000000000805', // Gov
  '0x0000000000000000000000000000000000000a01', // MANTRA app-side precompile
]

/**
 * Defines a mantra (MANTRA chain) instance — cosmos/evm + CosmWasm,
 * 18-decimal `amantra`, mainnet-matching `mantra-1` / `eth_chainId` 5888.
 */
export const mantra = Cosmos.define({
  name: 'mantra',
  binary: 'mantrachaind',
  defaultImage: MANTRA_DEFAULT_IMAGE,
  defaults: {
    chainId: 'mantra-1',
    denom: 'amantra',
    prefix: 'mantra',
    decimals: 18,
  },
})
  .extend(
    Evm.cosmos({
      precompiles: MANTRA_DEFAULT_PRECOMPILES,
      chainId: 5888,
    }),
  )
  .withMeta({ defaultPrecompiles: MANTRA_DEFAULT_PRECOMPILES })

export type MantraParameters = NonNullable<Parameters<typeof mantra>[0]>
