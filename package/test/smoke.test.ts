import { describe, it, expect } from 'vitest'
import * as starskiff from '../dist/index.js'
import { Instance, Cosmos, Evm } from '../dist/index.js'
import { hermes, generateHermesConfig } from '../dist/hermes.js'

describe('smoke test (built output)', () => {
  describe('exports', () => {
    it('exports Instance namespace with define and built-in instances', () => {
      expect(Instance.define).toBeTypeOf('function')
      expect(Instance.simd).toBeTypeOf('function')
      expect(Instance.wasmd).toBeTypeOf('function')
      expect(Instance.gaiad).toBeTypeOf('function')
      expect(Instance.xplad).toBeTypeOf('function')
      expect(Instance.xrplevm).toBeTypeOf('function')
      expect(Instance.mantra).toBeTypeOf('function')
      expect(Instance.evmd).toBeTypeOf('function')
      expect(Instance.marood).toBeTypeOf('function')
      expect(Instance.provenanced).toBeTypeOf('function')
      expect(Instance.cronosd).toBeTypeOf('function')
      expect(Instance.dydxprotocold).toBeTypeOf('function')
      expect(Instance.seid).toBeTypeOf('function')
      expect(Instance.thornode).toBeTypeOf('function')
      expect('hermes' in Instance).toBe(false)
    })

    it('exports hermes helpers from the starskiff/hermes subpath', () => {
      expect(hermes).toBeTypeOf('function')
      expect(generateHermesConfig).toBeTypeOf('function')
    })

    it('exports Cosmos namespace with define and extension', () => {
      expect(Cosmos.define).toBeTypeOf('function')
      expect(Cosmos.extension).toBeTypeOf('function')
    })

    it('exports Evm namespace with cosmos, ethermint, and endpoint', () => {
      expect(Evm.cosmos).toBeTypeOf('function')
      expect(Evm.ethermint).toBeTypeOf('function')
      expect(Evm.endpoint).toBeTypeOf('function')
    })

    it('does not export removed findFreePorts from package root', () => {
      expect('findFreePorts' in starskiff).toBe(false)
      expect('EventTypes' in starskiff).toBe(false)
    })

    it('attaches chain defaults to their instance factories', () => {
      expect(Instance.simd.defaultImage).toMatch(/^ghcr\.io\/cosmos\/simapp:/)
      expect(Instance.wasmd.defaultImage).toMatch(/^cosmwasm\/wasmd:/)
      expect(Instance.xplad.defaultImage).toMatch(/^ghcr\.io\/xpladev\/xpla:/)
      expect(Instance.xplad.defaultPrecompiles.length).toBeGreaterThan(0)
      expect(Instance.marood.networks.testnet.evmChainId).toBe(450815)
    })
  })

  describe('Instance.simd', () => {
    it('creates an instance with auto-assigned ports by default', () => {
      const instance = Instance.simd()
      expect(instance.name).toBe('simd')
      expect(instance.host).toBe('localhost')
      expect(instance.port).toBe(0)
      expect(instance.grpcPort).toBe(0)
      expect(instance.apiPort).toBe(0)
      expect(instance.status).toBe('idle')
      expect(() => instance.rpcUrl).toThrow(/call `await instance\.start\(\)` first/)
    })

    it('accepts explicit port overrides and exposes their URLs immediately', () => {
      const instance = Instance.simd({
        chainId: 'test-1',
        denom: 'uatom',
        ports: { rpc: 27000, api: 1317 },
      })
      expect(instance.port).toBe(27000)
      expect(instance.rpcUrl).toBe('http://localhost:27000')
      expect(instance.apiPort).toBe(1317)
      expect(instance.apiUrl).toBe('http://localhost:1317')
      // Omitted ports stay auto-assigned
      expect(instance.grpcPort).toBe(0)
    })

    it('has lifecycle, event, and message buffer methods', () => {
      const instance = Instance.simd()
      expect(instance.start).toBeTypeOf('function')
      expect(instance.stop).toBeTypeOf('function')
      expect(instance.restart).toBeTypeOf('function')
      expect(instance[Symbol.asyncDispose]).toBeTypeOf('function')
      expect(instance.on).toBeTypeOf('function')
      expect(instance.off).toBeTypeOf('function')
      expect(instance.messages.get()).toEqual([])
      instance.messages.clear()
      expect(instance.messages.get()).toEqual([])
    })
  })

  describe('Instance.xplad & derivation metadata', () => {
    it('creates an EVM instance with ethermint derivation and evmChainId', () => {
      const instance = Instance.xplad({ ports: { rpc: 26657, evm: 8545 } })
      expect(instance.name).toBe('xpla')
      expect(instance.host).toBe('localhost')
      expect(instance.port).toBe(26657)
      expect(instance.evmPort).toBe(8545)
      expect(instance.evmUrl).toBe('http://localhost:8545')
      expect(instance.evmChainId).toBe(37)
      expect(instance.derivation).toEqual({
        type: 'ethermint',
        hdPath: "m/44'/60'/0'/0/0",
        pkTypeUrl: Evm.DEFAULT_COSMOS_EVM_PK_TYPE_URL,
      })
    })

    it('defaults standard Cosmos chains to cosmos secp256k1 derivation', () => {
      expect(Instance.simd().derivation).toEqual({
        type: 'cosmos',
        hdPath: "m/44'/118'/0'/0/0",
      })
      expect(Instance.wasmd().derivation).toEqual({
        type: 'cosmos',
        hdPath: "m/44'/118'/0'/0/0",
      })
    })

    it('allows overriding derivation pkTypeUrl while preserving hdPath', () => {
      const instance = Instance.xplad({
        derivation: { pkTypeUrl: Evm.LEGACY_ETHERMINT_PK_TYPE_URL },
      })
      expect(instance.derivation).toEqual({
        type: 'ethermint',
        hdPath: "m/44'/60'/0'/0/0",
        pkTypeUrl: Evm.LEGACY_ETHERMINT_PK_TYPE_URL,
      })
    })
  })

  describe('Cosmos.define & .extend()', () => {
    it('composes a custom Cosmos chain with Evm.cosmos', () => {
      const customEvm = Cosmos.define({
        name: 'custom-evm',
        binary: 'customevmd',
        defaultImage: 'registry/customevmd:v1',
        defaults: { chainId: 'custom_999-1', denom: 'acustom', decimals: 18 },
      }).extend(Evm.cosmos({ chainId: 999 }))

      const inst = customEvm({ ports: { evm: 18545 } })
      expect(inst.name).toBe('custom-evm')
      expect(inst.chainId).toBe('custom_999-1')
      expect(inst.denom).toBe('acustom')
      expect(inst.feeDenom).toBe('acustom')
      expect(inst.decimals).toBe(18)
      expect(inst.evmChainId).toBe(999)
      expect(inst.evmUrl).toBe('http://localhost:18545')
    })

    it('allows extending built-in chains with a declarative ChainConfig', () => {
      const fastWasmd = Instance.wasmd.extend({
        defaults: { chainId: 'fast-wasm-1' },
        configToml: { 'consensus.timeout_commit': '300ms' },
      })
      const inst = fastWasmd()
      expect(inst.chainId).toBe('fast-wasm-1')
      expect(inst.name).toBe('wasmd')
    })
  })

  describe('Instance.define', () => {
    it('creates a low-level custom process instance', () => {
      const custom = Instance.define(() => ({
        name: 'custom',
        host: 'localhost',
        port: 3000,
        async start() {},
        async stop() {},
      }))

      const instance = custom()
      expect(instance.name).toBe('custom')
      expect(instance.status).toBe('idle')
      const _eventCheck: keyof Instance.Events = 'listening'
      expect(_eventCheck).toBe('listening')
    })
  })
})
