import net from 'node:net'
import { describe, expect, it, vi } from 'vitest'
import { findFreePorts } from '../src/index.js'
import { allocatePorts, assertValidPort } from '../src/ports.js'

describe('findFreePorts', () => {
  it('returns distinct ports', async () => {
    const ports = await findFreePorts()
    const values = [
      ports.rpc,
      ports.grpc,
      ports.api,
      ports.p2p,
      ports.grpcWeb,
      ports.pprof,
    ]

    expect(new Set(values).size).toBe(values.length)
    expect(ports.evm).toBeUndefined()
  })

  it('returns ports that are all bindable', async () => {
    const ports = await findFreePorts()
    const values = [
      ports.rpc,
      ports.grpc,
      ports.api,
      ports.p2p,
      ports.grpcWeb,
      ports.pprof,
    ]

    for (const port of values) {
      await new Promise<void>((resolve, reject) => {
        const server = net.createServer()
        server.on('error', reject)
        server.listen(port, () => {
          server.close(() => resolve())
        })
      })
    }
  })

  it('adds a distinct evm port when opts.evm is set', async () => {
    const ports = await findFreePorts({ evm: true })
    const values = [
      ports.rpc,
      ports.grpc,
      ports.api,
      ports.p2p,
      ports.grpcWeb,
      ports.pprof,
      ports.evm,
    ]

    expect(ports.evm).toBeTypeOf('number')
    expect(new Set(values).size).toBe(values.length)
  })

  it('closes ports grabbed before a later allocation fails', async () => {
    const successfulServer = (port: number) => {
      const close = vi.fn((callback?: () => void) => {
        callback?.()
        return server
      })
      const server = {
        on() { return server },
        listen(_port: number, callback?: () => void) {
          queueMicrotask(() => callback?.())
          return server
        },
        address() { return { address: '127.0.0.1', family: 'IPv4', port } },
        close,
      } as unknown as net.Server
      return { close, server }
    }

    const first = successfulServer(40_001)
    const second = successfulServer(40_002)
    let rejectListen: ((error: Error) => void) | undefined
    const failingServer = {
      on(event: string, handler: (error: Error) => void) {
        if (event === 'error') rejectListen = handler
        return failingServer
      },
      listen() {
        queueMicrotask(() => rejectListen?.(new Error('forced bind failure')))
        return failingServer
      },
    } as unknown as net.Server

    const createServer = vi.spyOn(net, 'createServer')
      .mockReturnValueOnce(first.server)
      .mockReturnValueOnce(second.server)
      .mockReturnValueOnce(failingServer)

    try {
      await expect(findFreePorts()).rejects.toThrow('forced bind failure')
      expect(first.close).toHaveBeenCalledOnce()
      expect(second.close).toHaveBeenCalledOnce()
    } finally {
      createServer.mockRestore()
    }
  })
})

describe('allocatePorts', () => {
  it('keeps explicit ports and auto-allocates omitted ports', async () => {
    const allocation = await allocatePorts({
      rpc: 26657,
      grpc: undefined,
      api: undefined,
      evm: 8545,
    })

    try {
      expect(allocation.ports.rpc).toBe(26657)
      expect(allocation.ports.evm).toBe(8545)
      expect(allocation.ports.grpc).toBeGreaterThan(0)
      expect(allocation.ports.api).toBeGreaterThan(0)
      expect(new Set(Object.values(allocation.ports)).size).toBe(4)
    } finally {
      allocation.release()
    }
  })

  it('prevents concurrent in-process allocations from colliding until released', async () => {
    const allocations = await Promise.all(
      Array.from({ length: 5 }, () =>
        allocatePorts({ rpc: undefined, grpc: undefined, api: undefined }),
      ),
    )

    try {
      const allPorts = allocations.flatMap((a) => Object.values(a.ports))
      expect(new Set(allPorts).size).toBe(allPorts.length)
    } finally {
      for (const allocation of allocations) allocation.release()
    }
  })

  it.each([0, -1, 65536, 1.5, Number.NaN])('rejects invalid explicit port %s', (port) => {
    expect(() => assertValidPort('rpc', port)).toThrow(/Invalid port "rpc"/)
  })

  it('rejects duplicate explicit ports within one instance and colliding active reservations', async () => {
    await expect(allocatePorts({ rpc: 26657, grpc: 26657 })).rejects.toThrow(/Duplicate port 26657/)

    const first = await allocatePorts({ rpc: 39123 })
    try {
      await expect(allocatePorts({ rpc: 39123 })).rejects.toThrow(/already reserved/)
    } finally {
      first.release()
    }
  })
})
