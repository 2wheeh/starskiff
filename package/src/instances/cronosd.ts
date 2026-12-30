import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

const ETHERMINT_CHAIN_ID_PATTERN = /^[a-z]+_([1-9]\d*)-[1-9]\d*$/
const MAX_ETHERMINT_CHAIN_ID_LENGTH = 48

function parseCronosEvmChainId(chainId: string): number {
  if (chainId.length > MAX_ETHERMINT_CHAIN_ID_LENGTH) {
    throw new Error(
      `cronosd: invalid Ethermint chainId "${chainId}"; length must be at most ${MAX_ETHERMINT_CHAIN_ID_LENGTH} characters.`,
    )
  }
  const match = ETHERMINT_CHAIN_ID_PATTERN.exec(chainId)
  if (!match) {
    throw new Error(
      `cronosd: invalid Ethermint chainId "${chainId}"; expected "<name>_<evmChainId>-<version>".`,
    )
  }
  const evmChainId = Number(match[1])
  if (!Number.isSafeInteger(evmChainId)) {
    throw new Error(
      `cronosd: derived EVM chain ID from "${chainId}" exceeds Number.MAX_SAFE_INTEGER.`,
    )
  }
  return evmChainId
}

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
    chainId: ({ chainId }) => parseCronosEvmChainId(chainId),
    // Ethermint's base fee calculation requires a finite block gas limit.
    blockMaxGas: '60000000',
  }),
)

export type CronosdParameters = Parameters<typeof cronosd>[0]
