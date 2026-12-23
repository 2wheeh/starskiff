import type { TestProject } from 'vitest/node'
import { Instance } from '../src/index.js'

const TEST_MNEMONIC = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'
const RELAYER_MNEMONIC = 'zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo zoo wrong'

// Allow for cold Docker setup, including amd64-only Gaia on arm64 hosts.
const CHAIN_OPTIONS = { timeout: 180_000 }

export default async function setup({ provide }: TestProject) {
  const cleanups: (() => Promise<void>)[] = []
  const startAndRegister = async (instance: {
    start(): Promise<void>
    stop(): Promise<void>
  }) => {
    await instance.start()
    cleanups.push(() => instance.stop())
  }
  const cleanupSettled = () => Promise.allSettled(
    [...cleanups].reverse().map((cleanup) => cleanup()),
  )

  const simd = Instance.simd({
    chainId: 'starskiff-test-1',
    denom: 'stake',
    accounts: [{ mnemonic: TEST_MNEMONIC, coins: '1000000000stake', name: 'alice' }],
  }, CHAIN_OPTIONS)
  console.log('[global-setup] starting simd...')
  await startAndRegister(simd)
  console.log('[global-setup] simd started')

  const wasmA = Instance.wasmd({
    chainId: 'ibc-wasm-a',
    prefix: 'wasm',
    accounts: [
      { mnemonic: TEST_MNEMONIC, coins: '1000000000stake', name: 'alice' },
      { mnemonic: RELAYER_MNEMONIC, coins: '1000000000stake', name: 'relayer' },
    ],
  }, CHAIN_OPTIONS)

  const wasmB = Instance.wasmd({
    chainId: 'ibc-wasm-b',
    prefix: 'wasm',
    accounts: [
      { mnemonic: TEST_MNEMONIC, coins: '1000000000stake', name: 'alice' },
      { mnemonic: RELAYER_MNEMONIC, coins: '1000000000stake', name: 'relayer' },
    ],
  }, CHAIN_OPTIONS)

  const gaia = Instance.gaiad({
    chainId: 'ibc-cosmos-1',
    denom: 'uatom',
    accounts: [
      { mnemonic: TEST_MNEMONIC, coins: '1000000000uatom', name: 'alice' },
      { mnemonic: RELAYER_MNEMONIC, coins: '1000000000uatom', name: 'relayer' },
    ],
  }, CHAIN_OPTIONS)

  const xpla = Instance.xplad({
    chainId: 'dimension_37-1',
    accounts: [
      { mnemonic: TEST_MNEMONIC, coins: '1000000000000000000000axpla', name: 'alice' },
      { mnemonic: RELAYER_MNEMONIC, coins: '1000000000000000000000axpla', name: 'relayer' },
    ],
  }, CHAIN_OPTIONS)

  const evmd = Instance.evmd({
    accounts: [
      { mnemonic: TEST_MNEMONIC, coins: '100000000000000000000000000atest', name: 'alice' },
    ],
  }, CHAIN_OPTIONS)

  console.log('[global-setup] starting ibc chains + xpla + evmd...')
  const chainStarts = await Promise.allSettled([
    startAndRegister(wasmA),
    startAndRegister(wasmB),
    startAndRegister(gaia),
    startAndRegister(xpla),
    startAndRegister(evmd),
  ])
  const failedStart = chainStarts.find((result) => result.status === 'rejected')
  if (failedStart) {
    await cleanupSettled()
    throw failedStart.reason
  }
  console.log('[global-setup] chains started')

  const relayer = Instance.hermes(
    {
      channels: [[wasmA, wasmB], [wasmA, gaia], [wasmB, gaia], [wasmA, xpla]],
      mnemonic: RELAYER_MNEMONIC,
    },
    { timeout: process.env.CI ? 300_000 : 180_000 },
  )

  const onRelayerMessage = (msg: string) => {
    if (msg.includes('[hermes-setup]')) {
      console.log(msg.trim())
    }
  }

  relayer.on('message', onRelayerMessage)

  console.log('[global-setup] starting hermes relayer...')
  try {
    await startAndRegister(relayer)
  } catch (error) {
    await cleanupSettled()
    throw error
  } finally {
    relayer.off('message', onRelayerMessage)
  }
  console.log('[global-setup] hermes relayer started')

  provide('simdRpcUrl', simd.rpcUrl)
  provide('wasmARpcUrl', wasmA.rpcUrl)
  provide('wasmBRpcUrl', wasmB.rpcUrl)
  provide('gaiaRpcUrl', gaia.rpcUrl)
  provide('xplaRpcUrl', xpla.rpcUrl)
  provide('xplaEvmRpcUrl', xpla.evmUrl)
  provide('evmdRpcUrl', evmd.rpcUrl)
  provide('evmdEvmRpcUrl', evmd.evmUrl)
  provide('testMnemonic', TEST_MNEMONIC)

  return async () => {
    await Promise.all([...cleanups].reverse().map((cleanup) => cleanup()))
  }
}

declare module 'vitest' {
  export interface ProvidedContext {
    simdRpcUrl: string
    wasmARpcUrl: string
    wasmBRpcUrl: string
    gaiaRpcUrl: string
    xplaRpcUrl: string
    xplaEvmRpcUrl: string
    evmdRpcUrl: string
    evmdEvmRpcUrl: string
    testMnemonic: string
  }
}
