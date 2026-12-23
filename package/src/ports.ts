import net from 'node:net'

/** Distinct free TCP ports for a Cosmos SDK instance. `evm` is only present when requested. */
export type PortSet = {
  rpc: number
  grpc: number
  api: number
  p2p: number
  grpcWeb: number
  pprof: number
  evm?: number
}

const PORT_KEYS = ['rpc', 'grpc', 'api', 'p2p', 'grpcWeb', 'pprof'] as const

/**
 * In-process active port reservations so concurrent `start()` calls and
 * `findFreePorts()` never assign the same port while an instance is active.
 */
const reservedPorts = new Set<number>()

/** Validates an explicit TCP port number (1..65535). */
export function assertValidPort(name: string, port: number): void {
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid port "${name}": expected an integer between 1 and 65535, got ${port}.`)
  }
}

/** Validates explicit port specs synchronously at construction time (range + within-instance uniqueness). */
export function assertDistinctPortSpecs(
  specs: Readonly<Record<string, number | undefined>>,
): void {
  const seen = new Map<number, string>()
  for (const [key, value] of Object.entries(specs)) {
    if (value === undefined) continue
    assertValidPort(key, value)
    const existing = seen.get(value)
    if (existing !== undefined) {
      throw new Error(`Duplicate port ${value} assigned to both "${existing}" and "${key}".`)
    }
    seen.set(value, key)
  }
}

/** Binds a server to an OS-assigned ephemeral port and resolves with both. */
function grabPort(): Promise<{ server: net.Server; port: number }> {
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.on('error', reject)
    server.listen(0, () => {
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('failed to bind an ephemeral port'))
        return
      }
      resolve({ server, port: address.port })
    })
  })
}

/**
 * Allocates a concrete port map for an instance start.
 *
 * - Explicit ports are validated for range, within-instance uniqueness, and
 *   non-collision with active in-process reservations.
 * - Omitted (`undefined`) entries get distinct free ephemeral ports that stay
 *   reserved in-process until `release()` is called on teardown.
 */
export async function allocatePorts(
  specs: Readonly<Record<string, number | undefined>>,
): Promise<{ ports: Record<string, number>; release: () => void }> {
  assertDistinctPortSpecs(specs)

  const resolved: Record<string, number> = {}
  const missingKeys: string[] = []
  const acquired: number[] = []

  for (const [key, value] of Object.entries(specs)) {
    if (value !== undefined) {
      if (reservedPorts.has(value)) {
        throw new Error(
          `Port ${value} for "${key}" is already reserved by another active starskiff instance.`,
        )
      }
      resolved[key] = value
    } else {
      missingKeys.push(key)
    }
  }

  for (const port of Object.values(resolved)) {
    reservedPorts.add(port)
    acquired.push(port)
  }

  const servers: net.Server[] = []
  try {
    for (const key of missingKeys) {
      let chosen: number | undefined
      for (let attempt = 0; attempt < 64; attempt++) {
        const grabbed = await grabPort()
        servers.push(grabbed.server)
        if (!reservedPorts.has(grabbed.port)) {
          chosen = grabbed.port
          reservedPorts.add(chosen)
          acquired.push(chosen)
          break
        }
      }
      if (chosen === undefined) {
        throw new Error(`Failed to allocate a free ephemeral port for "${key}".`)
      }
      resolved[key] = chosen
    }
  } catch (error) {
    for (const port of acquired) reservedPorts.delete(port)
    throw error
  } finally {
    await Promise.all(
      servers.map((server) => new Promise<void>((resolve) => server.close(() => resolve()))),
    )
  }

  let released = false
  return {
    ports: resolved,
    release() {
      if (released) return
      released = true
      for (const port of acquired) reservedPorts.delete(port)
    },
  }
}

/**
 * Finds a set of distinct free TCP ports for launching a Cosmos SDK instance,
 * avoiding ports currently reserved by active instances in this process.
 *
 * @param opts.evm - Also grab an `evm` port for EVM-enabled chains (e.g. xplad, evmd).
 */
export async function findFreePorts(opts?: { evm?: boolean }): Promise<PortSet> {
  const keys = opts?.evm ? [...PORT_KEYS, 'evm' as const] : PORT_KEYS
  const specs: Record<string, undefined> = {}
  for (const key of keys) specs[key] = undefined

  const allocation = await allocatePorts(specs)
  allocation.release()
  return allocation.ports as unknown as PortSet
}
