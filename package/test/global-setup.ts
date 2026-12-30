import type { TestProject } from 'vite-plus/test/node'
import { Instance } from '../src/index.js'

const TEST_MNEMONIC =
  'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about'

const CHAIN_OPTIONS = { timeout: 180_000 }

export default async function setup({ provide }: TestProject) {
  const cleanups: (() => Promise<void>)[] = []
  const startAndRegister = async (instance: { start(): Promise<void>; stop(): Promise<void> }) => {
    await instance.start()
    cleanups.push(() => instance.stop())
  }
  const cleanupSettled = () =>
    Promise.allSettled([...cleanups].reverse().map((cleanup) => cleanup()))

  const simd = Instance.simd(
    {
      chainId: 'starskiff-test-1',
      denom: 'stake',
      accounts: [{ mnemonic: TEST_MNEMONIC, coins: '1000000000stake', name: 'alice' }],
    },
    CHAIN_OPTIONS,
  )
  console.log('[global-setup] starting simd...')
  await startAndRegister(simd)
  console.log('[global-setup] simd started')

  const wasmA = Instance.wasmd(
    {
      chainId: 'ibc-wasm-a',
      prefix: 'wasm',
      accounts: [{ mnemonic: TEST_MNEMONIC, coins: '1000000000stake', name: 'alice' }],
    },
    CHAIN_OPTIONS,
  )

  const xpla = Instance.xplad(
    {
      chainId: 'dimension_37-1',
      accounts: [{ mnemonic: TEST_MNEMONIC, coins: '1000000000000000000000axpla', name: 'alice' }],
    },
    CHAIN_OPTIONS,
  )

  const evmd = Instance.evmd(
    {
      accounts: [
        { mnemonic: TEST_MNEMONIC, coins: '100000000000000000000000000atest', name: 'alice' },
      ],
    },
    CHAIN_OPTIONS,
  )

  console.log('[global-setup] starting wasmA + xpla + evmd...')
  const chainStarts = await Promise.allSettled([
    startAndRegister(wasmA),
    startAndRegister(xpla),
    startAndRegister(evmd),
  ])
  const failedStart = chainStarts.find((result) => result.status === 'rejected')
  if (failedStart) {
    await cleanupSettled()
    throw failedStart.reason
  }
  console.log('[global-setup] chains started')

  provide('simdRpcUrl', simd.rpcUrl)
  provide('wasmARpcUrl', wasmA.rpcUrl)
  provide('xplaRpcUrl', xpla.rpcUrl)
  provide('xplaEvmRpcUrl', xpla.evmUrl)
  provide('evmdRpcUrl', evmd.rpcUrl)
  provide('evmdEvmRpcUrl', evmd.evmUrl)
  provide('testMnemonic', TEST_MNEMONIC)

  return async () => {
    await Promise.all([...cleanups].reverse().map((cleanup) => cleanup()))
  }
}

declare module 'vite-plus/test' {
  export interface ProvidedContext {
    simdRpcUrl: string
    wasmARpcUrl: string
    xplaRpcUrl: string
    xplaEvmRpcUrl: string
    evmdRpcUrl: string
    evmdEvmRpcUrl: string
    testMnemonic: string
  }
}
