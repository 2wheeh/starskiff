import { extension, type Extension } from '../cosmos/extension.js'
import { assertEthermintPkTypeUrl, createEvmEndpoint } from './endpoint.js'
import {
  LEGACY_ETHERMINT_PK_TYPE_URL,
  type DefiniteChainIdOption,
  type EndpointInstance,
  type EthermintOptions,
  type EthermintParameters,
} from './types.js'

/**
 * Legacy Ethermint extension (e.g. Cronos, older Evmos forks).
 *
 * Uses `/ethermint.crypto.v1.ethsecp256k1.PubKey` derivation, binds an
 * ephemeral websocket listener to avoid concurrent 8546 collisions, aligns
 * `evm.params.evm_denom`, and omits `cosmos/evm`-only static precompiles.
 */
export function ethermint(
  options: Omit<EthermintOptions, 'chainId'> & { chainId: DefiniteChainIdOption },
): Extension<EthermintParameters, EndpointInstance<true>>
export function ethermint(
  options?: EthermintOptions,
): Extension<EthermintParameters, EndpointInstance<false>>
export function ethermint(
  options: EthermintOptions = {},
): Extension<EthermintParameters, any> {
  const {
    chainId,
    pkTypeUrl = LEGACY_ETHERMINT_PK_TYPE_URL,
    blockMaxGas,
    ephemeralWs = true,
  } = options

  return extension<EthermintParameters, EndpointInstance<boolean>>(({ params, plan }) => {
    plan.configure({
      defaults: {
        derivation: {
          type: 'ethermint',
          hdPath: "m/44'/60'/0'/0/0",
          pkTypeUrl,
        },
      },
      validate: assertEthermintPkTypeUrl,
      genesis: {
        beforeGentx(genesis, resolved) {
          if (blockMaxGas !== undefined && genesis.consensus?.params?.block) {
            genesis.consensus.params.block.max_gas = blockMaxGas
          }
          if (genesis.app_state.evm?.params) {
            genesis.app_state.evm.params.evm_denom = resolved.feeDenom
          }
        },
      },
    })

    return createEvmEndpoint({
      params,
      plan,
      chainId: () => (typeof chainId === 'function' ? chainId(plan.context()) : chainId),
      ephemeralWs,
    })
  })
}
