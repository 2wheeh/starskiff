import { extension, type ChainPlan, type Extension } from '../cosmos/extension.js'
import type { ChainContext, TomlPatch } from '../cosmos/types.js'
import type {
  DefiniteChainIdOption,
  EndpointInstance,
  EndpointOptions,
  EndpointParameters,
  Ports,
} from './types.js'

/** Validates that a configured EVM chain ID is a positive safe integer. */
export function assertValidEvmChainId(evmChainId: number): void {
  if (!Number.isSafeInteger(evmChainId) || evmChainId <= 0) {
    throw new Error('evmChainId must be a positive safe integer.')
  }
}

/** Validates that ethermint derivation always carries a pubkey proto URL. */
export function assertEthermintPkTypeUrl(context: ChainContext): void {
  if (context.derivation.type === 'ethermint' && !context.derivation.pkTypeUrl) {
    throw new Error('derivation: "pkTypeUrl" is required when configuring ethermint derivation.')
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

export type EvmEndpointSetupOptions = {
  params: { ports?: Ports }
  plan: ChainPlan
  chainId?: () => number | undefined
  appToml?: (port: number) => TomlPatch
  appTomlKeys?: readonly string[]
  ephemeralWs?: boolean
}

/** Shared internal endpoint wiring reused by `Evm.endpoint`, `Evm.ethermint`, and `Evm.cosmos`. */
export function createEvmEndpoint(options: EvmEndpointSetupOptions): EndpointInstance<boolean> {
  const { params, plan, appToml, ephemeralWs = false } = options
  const resolveChainId = options.chainId ?? (() => undefined)
  const declaredKeys = [...(options.appTomlKeys ?? [])]
  const managedAppTomlKeys = appToml
    ? declaredKeys
    : declaredKeys.includes('json-rpc.address')
      ? declaredKeys
      : ['json-rpc.address', ...declaredKeys]
  const getEvmPort = plan.addPort('evm', params.ports?.evm, { appTomlKeys: managedAppTomlKeys })

  plan.configure({
    validate: () => {
      const resolved = resolveChainId()
      if (resolved !== undefined) assertValidEvmChainId(resolved)
    },
    appToml: ({ ports }) =>
      appToml
        ? appToml(ports.evm)
        : {
            'json-rpc.enable': true,
            'json-rpc.address': `0.0.0.0:${ports.evm}`,
          },
    optionalAppToml: ephemeralWs ? { 'json-rpc.ws-address': '127.0.0.1:0' } : undefined,
    readiness: ({ host, ports, signal }) => pollEvmReadiness(host, ports.evm, signal),
  })

  return {
    get evmPort() {
      return getEvmPort()
    },
    get evmUrl() {
      return plan.requireUrl('evm', 'evm')
    },
    get evmChainId() {
      return resolveChainId()
    },
  } as EndpointInstance<boolean>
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
export function endpoint(options: EndpointOptions = {}): Extension<EndpointParameters, any> {
  const { chainId, appToml, appTomlKeys } = options
  const resolvedAppTomlKeys = appTomlKeys !== undefined ? [...appTomlKeys] : undefined

  return extension<EndpointParameters, EndpointInstance<boolean>>(({ params, plan }) =>
    createEvmEndpoint({
      params,
      plan,
      chainId: () => (typeof chainId === 'function' ? chainId(plan.context()) : chainId),
      appToml,
      appTomlKeys: resolvedAppTomlKeys,
    }),
  )
}
