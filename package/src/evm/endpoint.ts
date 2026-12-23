import { extension, type Extension } from '../cosmos/extension.js'
import type {
  DefiniteChainIdOption,
  EndpointInstance,
  EndpointOptions,
  EndpointParameters,
} from './types.js'

/** Validates that a configured EVM chain ID is a positive safe integer. */
export function assertValidEvmChainId(evmChainId: number): void {
  if (!Number.isSafeInteger(evmChainId) || evmChainId <= 0) {
    throw new Error('evmChainId must be a positive safe integer.')
  }
}

/** Polls JSON-RPC `eth_blockNumber` until the EVM listener is serving requests. */
export async function pollEvmReadiness(
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<boolean> {
  try {
    const res = await fetch(`http://${host}:${port}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', method: 'eth_blockNumber', params: [], id: 1 }),
      signal,
    })
    if (!res.ok) return false
    const data = (await res.json()) as { result?: string }
    return typeof data.result === 'string'
  } catch {
    return false
  }
}

/**
 * Minimal EVM JSON-RPC extension for chains that expose an Ethereum RPC
 * listener without using cosmos/evm or Ethermint key derivation (e.g. Sei).
 */
export function endpoint(
  options: Omit<EndpointOptions, 'chainId'> & { chainId: DefiniteChainIdOption },
): Extension<EndpointParameters, EndpointInstance<true>>
export function endpoint(
  options?: EndpointOptions,
): Extension<EndpointParameters, EndpointInstance<false>>
export function endpoint(
  options: EndpointOptions = {},
): Extension<EndpointParameters, any> {
  return extension<EndpointParameters, EndpointInstance<boolean>>(({ params, plan }) => {
    const getEvmPort = plan.addPort('evm', params.ports?.evm)

    const resolveChainId = () =>
      typeof options.chainId === 'function' ? options.chainId(plan.context()) : options.chainId

    plan.validate(() => {
      const resolved = resolveChainId()
      if (resolved !== undefined) assertValidEvmChainId(resolved)
    })

    plan.appToml(({ ports }) =>
      options.appToml
        ? options.appToml(ports.evm)
        : {
            'json-rpc.enable': true,
            'json-rpc.address': `0.0.0.0:${ports.evm}`,
          },
    )

    plan.readiness(({ host, ports, signal }) => pollEvmReadiness(host, ports.evm, signal))

    return {
      get evmPort() { return getEvmPort() },
      get evmUrl() { return plan.requireUrl('evm', 'evm') },
      get evmChainId() { return resolveChainId() },
    } as EndpointInstance<boolean>
  })
}
