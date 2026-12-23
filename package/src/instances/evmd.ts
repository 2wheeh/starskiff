import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/**
 * Default active static precompiles mirroring `x/vm/types.AvailableStaticPrecompiles`
 * in cosmos/evm, sorted ascending as required by genesis validation.
 */
export const EVMD_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000100', // P256
  '0x0000000000000000000000000000000000000400', // Bech32
  '0x0000000000000000000000000000000000000800', // Staking
  '0x0000000000000000000000000000000000000801', // Distribution
  '0x0000000000000000000000000000000000000802', // ICS20
  '0x0000000000000000000000000000000000000803', // Vesting
  '0x0000000000000000000000000000000000000804', // Bank
  '0x0000000000000000000000000000000000000805', // Gov
  '0x0000000000000000000000000000000000000806', // Slashing
  '0x0000000000000000000000000000000000000807', // ICS02
]

/**
 * Multi-arch image starskiff publishes for cosmos/evm (`./cmd/evmd` v0.7.3),
 * pinned by immutable manifest digest (`config/images.json`).
 */
export const EVMD_DEFAULT_IMAGE =
  'ghcr.io/2wheeh/starskiff/evmd@sha256:41f4d25ccf44aee828f3a404391c96e807df66a1d5d269ce581d56f8cf9a921f'

/**
 * Defines an evmd instance — the canonical cosmos/evm reference chain
 * (`eth_chainId` 262144, all static precompiles active by default).
 */
export const evmd = Cosmos.define({
  name: 'evmd',
  binary: 'evmd',
  defaultImage: EVMD_DEFAULT_IMAGE,
  defaults: {
    chainId: 'cosmos_262144-1',
    denom: 'atest',
    prefix: 'cosmos',
    decimals: 18,
  },
  // evmd enables the app-side EVM mempool, requiring `mempool.type = "app"`.
  configToml: { 'mempool.type': 'app' },
  // Cosmos SDK >= v0.54 validates baseapp chain id against genesis on InitChain.
  startArgs: ({ chainId }) => ['--chain-id', chainId],
})
  .extend(
    Evm.cosmos({
      precompiles: EVMD_DEFAULT_PRECOMPILES,
      defaultChainId: 262144,
    }),
  )
  .withMeta({ defaultPrecompiles: EVMD_DEFAULT_PRECOMPILES })

export type EvmdParameters = NonNullable<Parameters<typeof evmd>[0]>
