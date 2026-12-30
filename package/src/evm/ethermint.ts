import { extension, type Extension } from '../cosmos/extension.js'
import { assertValidEvmChainId, pollEvmReadiness } from './endpoint.js'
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
    const getEvmPort = plan.addPort('evm', params.ports?.evm)

    plan.setDerivation({
      type: 'ethermint',
      hdPath: "m/44'/60'/0'/0/0",
      pkTypeUrl,
    })

    const resolveChainId = () =>
      typeof chainId === 'function' ? chainId(plan.context()) : chainId

    plan.validate((ctx) => {
      if (ctx.derivation.type === 'ethermint' && !ctx.derivation.pkTypeUrl) {
        throw new Error('derivation: "pkTypeUrl" is required when configuring ethermint derivation.')
      }
      const resolved = resolveChainId()
      if (resolved !== undefined) assertValidEvmChainId(resolved)
    })

    plan.appToml(({ ports }) => ({
      'json-rpc.enable': true,
      'json-rpc.address': `0.0.0.0:${ports.evm}`,
    }))
    if (ephemeralWs) {
      plan.appToml({ 'json-rpc.ws-address': '127.0.0.1:0' }, { optional: true })
    }

    plan.beforeGentx((genesis, resolved) => {
      if (blockMaxGas !== undefined && genesis.consensus?.params?.block) {
        genesis.consensus.params.block.max_gas = blockMaxGas
      }
      if (genesis.app_state.evm?.params) {
        genesis.app_state.evm.params.evm_denom = resolved.feeDenom
      }
    })

    plan.readiness(({ host, ports, signal }) => pollEvmReadiness(host, ports.evm, signal))

    return {
      get evmPort() { return getEvmPort() },
      get evmUrl() { return plan.requireUrl('evm', 'evm') },
      get evmChainId() { return resolveChainId() },
    } as EndpointInstance<boolean>
  })
}
