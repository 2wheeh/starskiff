import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/** Cronos EVM (legacy Ethermint). Supply a Cronos v1.8.2 binary or image. */
export const cronosd = Cosmos.define({
  name: 'cronosd',
  binary: 'cronosd',
  defaults: {
    chainId: 'cronosmainnet_25-1',
    denom: 'basecro',
    prefix: 'crc',
    decimals: 18,
  },
}).extend(
  Evm.ethermint({
    chainId: 25,
    // Ethermint's base fee calculation requires a finite block gas limit.
    blockMaxGas: '60000000',
  }),
)

export type CronosdParameters = Parameters<typeof cronosd>[0]
