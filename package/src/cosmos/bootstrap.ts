import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Definition, StartContext } from '../instance/types.js'
import { allocatePorts } from '../ports.js'
import {
  CONTAINER_HOME,
  commandErrorMessage,
  createCommandRunner,
  mergeRuntimeOptions,
  type CommandRunner,
  type RuntimeOptions,
} from '../runtime/index.js'
import { sortCoins } from '../utils.js'
import type { TomlPatchEntry } from './extension.js'
import { applyGenesisPatch, patchDenom } from './genesis.js'
import { patchToml } from './toml.js'
import type {
  Account,
  AccountDerivation,
  ChainContext,
  Genesis,
  GenesisHook,
  GenesisPatch,
  ReadinessContext,
  RuntimeContext,
  TomlContext,
  TomlPatch,
  ValidatorSetupHook,
} from './types.js'
import { computeExtraValidatorStake, validateExtraValidators } from './validators.js'

export type BootstrapInput = {
  host: string
  context: ChainContext
  accounts: readonly Account[]
  extraValidators: number
  genesisCommand: string[]
  derivation: AccountDerivation
  portSpecs: Record<string, number | undefined>
  livePorts: Record<string, number>
  beforeGentx: readonly GenesisHook[]
  afterGentx: readonly GenesisHook[]
  userGenesisPatch?: GenesisPatch
  postUserGenesis: readonly GenesisHook[]
  configTomlEntries: readonly TomlPatchEntry[]
  appTomlEntries: readonly TomlPatchEntry[]
  startArgEntries: readonly (string[] | ((context: RuntimeContext) => string[]))[]
  startArgValidators: readonly ((
    args: readonly string[],
    meta: { phase: 'static' | 'resolved'; context: ChainContext },
  ) => void)[]
  runtimeEntries: readonly (RuntimeOptions | ((context: RuntimeContext) => RuntimeOptions))[]
  readinessChecks: readonly ((context: ReadinessContext) => Promise<boolean>)[]
  validatorSetup?: ValidatorSetupHook
  requireUrl(portName: string, label?: string): string
  extraDescriptors: PropertyDescriptorMap
}

type StartAttempt = {
  homeDir: string
  runner: CommandRunner | undefined
  pollController: AbortController | undefined
  releasePorts: (() => void) | undefined
  updateEndpoint: ((endpoint: { host?: string; port?: number }) => void) | undefined
  cleanupOperation: Promise<void> | undefined
  cleanup(): Promise<void>
}

function commandDisplay(binary: string, args: readonly string[]): string {
  const displayArg = (arg: string) =>
    /^[A-Za-z0-9_./:@=+-]+$/.test(arg) ? arg : JSON.stringify(arg)
  return [binary, ...args].map(displayArg).join(' ')
}

function resolveTomlEntries(
  entries: readonly TomlPatchEntry[],
  context: TomlContext,
): { required: Record<string, any>; optional: Record<string, any> } {
  const required: Record<string, any> = {}
  const optional: Record<string, any> = {}
  for (const entry of entries) {
    const resolved: TomlPatch =
      typeof entry.patch === 'function' ? entry.patch(context) : entry.patch
    Object.assign(entry.optional ? optional : required, resolved)
  }
  return { required, optional }
}

/**
 * Builds the `Definition` that executes the full Cosmos node boot flow:
 * allocate ports → init → denom + beforeGentx patches → keys + accounts →
 * gentx / validators → afterGentx (chain + user) patches → config.toml / app.toml →
 * start → CometBFT + extension readiness polling.
 *
 * Each `start()` creates an isolated `StartAttempt` so a timed-out attempt that
 * settles late can never tear down or reset a newer retry's runner, home, or ports.
 */
export function createCosmosBootstrap(input: BootstrapInput): Definition {
  const {
    host,
    context,
    accounts,
    extraValidators,
    genesisCommand,
    derivation,
    portSpecs,
    livePorts,
    beforeGentx,
    afterGentx,
    userGenesisPatch,
    postUserGenesis,
    configTomlEntries,
    appTomlEntries,
    startArgEntries,
    startArgValidators,
    runtimeEntries,
    readinessChecks,
    validatorSetup,
    requireUrl,
    extraDescriptors,
  } = input

  const {
    name,
    binary,
    image,
    chainId,
    denom,
    feeDenom,
    prefix,
    decimals,
    validatorBalance,
    validatorStake,
    minimumGasPrices,
  } = context

  validateExtraValidators(extraValidators, Boolean(validatorSetup))

  let activeAttempt: StartAttempt | undefined

  function resetDynamicPorts(
    updateEndpoint?: (endpoint: { host?: string; port?: number }) => void,
  ) {
    for (const [key, fixed] of Object.entries(portSpecs)) {
      livePorts[key] = fixed ?? 0
    }
    updateEndpoint?.({ port: livePorts.rpc ?? 0 })
  }

  function createAttempt(
    updateEndpoint?: (endpoint: { host?: string; port?: number }) => void,
  ): StartAttempt {
    const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-'))
    const attempt: StartAttempt = {
      homeDir,
      runner: undefined,
      pollController: undefined,
      releasePorts: undefined,
      updateEndpoint,
      cleanupOperation: undefined,
      cleanup() {
        if (attempt.cleanupOperation) return attempt.cleanupOperation

        attempt.cleanupOperation = (async () => {
          attempt.pollController?.abort()
          attempt.pollController = undefined
          const runnerToStop = attempt.runner
          attempt.runner = undefined
          try {
            await runnerToStop?.stop()
          } catch {
            // best-effort: tolerate an already-dead process or container
          }
          if (attempt.releasePorts) {
            const release = attempt.releasePorts
            attempt.releasePorts = undefined
            release()
          }
          // Only reset shared livePorts / endpoint if this attempt is still active;
          // a stale timed-out attempt settling after a retry must not clobber the retry.
          if (activeAttempt === attempt) {
            activeAttempt = undefined
            resetDynamicPorts(attempt.updateEndpoint)
          }
          try {
            fs.rmSync(attempt.homeDir, { recursive: true, force: true })
          } catch {
            // best-effort: preserve the original start/stop error
          }
        })().finally(() => {
          attempt.cleanupOperation = undefined
        })

        return attempt.cleanupOperation
      },
    }
    return attempt
  }

  const definition: Record<PropertyKey, unknown> = {
    name,
    host,
    port: livePorts.rpc ?? 0,
    chainId,
    denom,
    feeDenom,
    prefix,
    decimals,
    derivation,
    get grpcPort() {
      return livePorts.grpc ?? 0
    },
    get apiPort() {
      return livePorts.api ?? 0
    },
    get rpcUrl() {
      return requireUrl('rpc', 'rpc')
    },
    get grpcUrl() {
      return requireUrl('grpc', 'grpc')
    },
    get apiUrl() {
      return requireUrl('api', 'api')
    },

    async start({ emitter, signal, setStartDiagnostics, setEndpoint }: StartContext) {
      const attempt = createAttempt(setEndpoint)
      activeAttempt = attempt
      const homeDir = attempt.homeDir
      const containerName = `starskiff-${name}-${globalThis.process.pid}-${Math.random().toString(36).slice(2, 8)}`

      const checkActive = () => {
        signal.throwIfAborted()
        if (activeAttempt !== attempt) {
          throw new Error(`Start attempt for "${name}" was superseded.`)
        }
      }

      try {
        // 0. Allocate concrete ports (explicit values kept; omitted ports auto-assigned)
        setStartDiagnostics({ phase: 'port allocation' })
        const allocation = await allocatePorts(portSpecs)
        attempt.releasePorts = allocation.release
        checkActive()

        const attemptPorts: Record<string, number> = { ...allocation.ports }
        Object.assign(livePorts, attemptPorts)
        setEndpoint?.({ port: attemptPorts.rpc })

        const runtimeContext: RuntimeContext = {
          ...context,
          homeDir: image ? CONTAINER_HOME : homeDir,
          isContainer: Boolean(image),
          ports: { ...attemptPorts },
        }
        const mergedRuntime = mergeRuntimeOptions(
          runtimeEntries.map((entry) =>
            typeof entry === 'function' ? entry(runtimeContext) : entry,
          ),
        )

        const runner = createCommandRunner({
          binary,
          containerName,
          image,
          name,
          runtime: mergedRuntime,
          signal,
        })
        attempt.runner = runner

        setStartDiagnostics({ phase: 'runtime preparation' })
        await runner.prepare((message) => emitter.emit('message', message))
        checkActive()

        const run = async (phase: string, args: string[], options?: { input?: string }) => {
          checkActive()
          setStartDiagnostics({ phase, command: commandDisplay(binary, args) })
          const result = await runner.run(homeDir, args, options)
          checkActive()
          return result
        }

        // 1. Init chain
        await run('init', ['init', 'validator', '--chain-id', chainId])

        // 2. Base denom + pre-gentx genesis patches
        setStartDiagnostics({ phase: 'genesis patch' })
        const genesisPath = path.join(homeDir, 'config', 'genesis.json')
        let genesis: Genesis = JSON.parse(fs.readFileSync(genesisPath, 'utf-8'))

        genesis = patchDenom(genesis, denom, feeDenom)
        for (const hook of beforeGentx) {
          genesis = applyGenesisPatch(genesis, hook, context)
        }
        fs.writeFileSync(genesisPath, JSON.stringify(genesis, null, 2))

        // 3. Validator + funded genesis accounts
        await run('validator setup', ['keys', 'add', 'validator', '--keyring-backend', 'test'])
        await run('validator setup', [
          ...genesisCommand,
          'add-genesis-account',
          'validator',
          `${validatorBalance}${denom}`,
          '--keyring-backend',
          'test',
        ])

        for (let i = 0; i < accounts.length; i++) {
          const account = accounts[i]
          const keyName = account.name || `test-${i}`

          const recoverArgs = ['keys', 'add', keyName, '--recover', '--keyring-backend', 'test']
          try {
            await run('account recovery', recoverArgs, { input: `${account.mnemonic}\n` })
          } catch (error) {
            throw new Error(`Failed to recover key "${keyName}".\n${commandErrorMessage(error)}`, {
              cause: error,
            })
          }

          await run('genesis accounts', [
            ...genesisCommand,
            'add-genesis-account',
            keyName,
            sortCoins(account.coins),
            '--keyring-backend',
            'test',
          ])
        }

        // 4. Validator registration (custom hook OR staking gentx + collect-gentxs)
        if (validatorSetup) {
          const diskBefore = fs.readFileSync(genesisPath, 'utf-8')
          const currentGenesis: Genesis = JSON.parse(diskBefore)
          const memoryBefore = JSON.stringify(currentGenesis)

          await validatorSetup({
            genesis: currentGenesis,
            genesisPath,
            signal,
            run: (args, options) => run('validator registration', args, options),
          })
          checkActive()

          const diskAfter = fs.readFileSync(genesisPath, 'utf-8')
          const memoryAfter = JSON.stringify(currentGenesis)
          const diskChanged = diskAfter !== diskBefore
          const memoryChanged = memoryAfter !== memoryBefore

          if (diskChanged && memoryChanged) {
            throw new Error(
              `Custom validator hook for "${name}" modified genesis.json both on disk and in memory; ` +
                'choose a single mutation path to avoid losing updates.',
            )
          }
          if (memoryChanged) {
            fs.writeFileSync(genesisPath, JSON.stringify(currentGenesis, null, 2))
          }
        } else {
          await run('gentx', [
            ...genesisCommand,
            'gentx',
            'validator',
            `${validatorStake}${denom}`,
            '--chain-id',
            chainId,
            '--keyring-backend',
            'test',
          ])

          const extraStake = computeExtraValidatorStake(validatorStake, extraValidators)
          for (let i = 1; i <= extraValidators; i++) {
            const valName = `validator-${i}`
            await run('validator setup', ['keys', 'add', valName, '--keyring-backend', 'test'])
            await run('genesis accounts', [
              ...genesisCommand,
              'add-genesis-account',
              valName,
              `${validatorBalance}${denom}`,
              '--keyring-backend',
              'test',
            ])

            const consHome = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-cons-'))
            const runInConsHome = async (phase: string, args: string[]) => {
              checkActive()
              setStartDiagnostics({ phase, command: commandDisplay(binary, args) })
              const result = await runner.run(consHome, args)
              checkActive()
              return result
            }
            try {
              await runInConsHome('validator consensus setup', [
                'init',
                valName,
                '--chain-id',
                chainId,
              ])
              let pubkey: string
              try {
                pubkey = (
                  await runInConsHome('validator consensus setup', ['comet', 'show-validator'])
                ).stdout
              } catch {
                checkActive()
                pubkey = (
                  await runInConsHome('validator consensus setup', ['tendermint', 'show-validator'])
                ).stdout
              }
              await run('gentx', [
                ...genesisCommand,
                'gentx',
                valName,
                `${extraStake}${denom}`,
                '--pubkey',
                pubkey.trim(),
                '--moniker',
                valName,
                '--output-document',
                image
                  ? `${CONTAINER_HOME}/config/gentx/gentx-${valName}.json`
                  : path.join(homeDir, 'config', 'gentx', `gentx-${valName}.json`),
                '--chain-id',
                chainId,
                '--keyring-backend',
                'test',
              ])
            } finally {
              try {
                fs.rmSync(consHome, { recursive: true, force: true })
              } catch {
                // best-effort
              }
            }
          }

          await run('gentx collection', [...genesisCommand, 'collect-gentxs'])
        }

        // 5. Post-gentx genesis patches (chain finalizers → user patch.genesis → post-user normalizers)
        if (afterGentx.length > 0 || userGenesisPatch !== undefined || postUserGenesis.length > 0) {
          checkActive()
          setStartDiagnostics({ phase: 'genesis finalization' })
          let finalized: Genesis = JSON.parse(fs.readFileSync(genesisPath, 'utf-8'))
          for (const hook of afterGentx) {
            finalized = applyGenesisPatch(finalized, hook, context)
          }
          if (userGenesisPatch !== undefined) {
            finalized = applyGenesisPatch(finalized, userGenesisPatch, context)
          }
          for (const hook of postUserGenesis) {
            finalized = applyGenesisPatch(finalized, hook, context)
          }
          fs.writeFileSync(genesisPath, JSON.stringify(finalized, null, 2))
        }

        // 6. Patch config.toml & app.toml
        checkActive()
        setStartDiagnostics({ phase: 'configuration patch' })
        const tomlContext: TomlContext = {
          ...context,
          ports: { ...attemptPorts },
        }
        const configPatches = resolveTomlEntries(configTomlEntries, tomlContext)
        patchToml(
          path.join(homeDir, 'config', 'config.toml'),
          {
            'rpc.laddr': `tcp://0.0.0.0:${attemptPorts.rpc}`,
            'p2p.laddr': `tcp://0.0.0.0:${attemptPorts.p2p}`,
            ...configPatches.required,
          },
          binary,
          {
            'rpc.pprof_laddr': `localhost:${attemptPorts.pprof}`,
            'rpc.pprof-laddr': `localhost:${attemptPorts.pprof}`,
            'consensus.timeout_commit': '1s',
            'consensus.unsafe-commit-timeout-override': '1s',
            ...configPatches.optional,
          },
        )

        const appPatches = resolveTomlEntries(appTomlEntries, tomlContext)
        patchToml(
          path.join(homeDir, 'config', 'app.toml'),
          {
            'api.enable': true,
            'api.address': `tcp://0.0.0.0:${attemptPorts.api}`,
            ...(portSpecs.grpc === undefined
              ? {}
              : { 'grpc.address': `0.0.0.0:${attemptPorts.grpc}` }),
            ...(portSpecs.grpcWeb === undefined
              ? {}
              : { 'grpc-web.address': `0.0.0.0:${attemptPorts.grpcWeb}` }),
            ...(minimumGasPrices === undefined ? {} : { 'minimum-gas-prices': minimumGasPrices }),
            ...appPatches.required,
          },
          binary,
          {
            // Some chains (e.g. Sei v6.8+) remove the native gRPC/gRPC-Web listeners.
            'grpc.address': `0.0.0.0:${attemptPorts.grpc}`,
            'minimum-gas-prices': `0${feeDenom}`,
            'grpc-web.address': `0.0.0.0:${attemptPorts.grpcWeb}`,
            ...appPatches.optional,
          },
        )

        // 7. Start node and wait for first block + extension readiness checks
        checkActive()
        const extraArgs = startArgEntries.flatMap((entry) =>
          typeof entry === 'function' ? entry(runtimeContext) : entry,
        )
        for (const validateArgs of startArgValidators) {
          validateArgs(extraArgs, { phase: 'resolved', context })
        }
        const startCliArgs = ['start', ...extraArgs]
        setStartDiagnostics({
          phase: 'readiness check',
          command: commandDisplay(binary, startCliArgs),
        })

        const publishedPorts = [...new Set(Object.values(attemptPorts).filter((p) => p > 0))]
        const readinessContext: ReadinessContext = {
          host,
          ports: { ...attemptPorts },
          signal,
        }

        return await runner.start(homeDir, startCliArgs, {
          emitter,
          ports: publishedPorts,
          resolver({ process: proc, resolve, reject }) {
            const rpcUrl = `http://${host}:${attemptPorts.rpc}`

            const recentOutput: string[] = []
            const bufferOutput = (line: string) => {
              recentOutput.push(line)
              if (recentOutput.length > 20) recentOutput.shift()
            }
            emitter.on('stdout', bufferOutput)
            emitter.on('stderr', bufferOutput)

            const pollController = new AbortController()
            attempt.pollController = pollController
            const pollSignal = AbortSignal.any([signal, pollController.signal])
            let settled = false
            const finish = () => {
              settled = true
              pollController.abort()
              if (attempt.pollController === pollController) attempt.pollController = undefined
              emitter.off('stdout', bufferOutput)
              emitter.off('stderr', bufferOutput)
            }

            void (async () => {
              while (!settled && !pollSignal.aborted && activeAttempt === attempt) {
                try {
                  const res = await fetch(`${rpcUrl}/status`, { signal: pollSignal })
                  if (res.ok) {
                    type Status = { sync_info?: { latest_block_height?: string } }
                    const data = (await res.json()) as Status & { result?: Status }
                    const height = Number((data.result ?? data).sync_info?.latest_block_height ?? 0)
                    if (height > 0) {
                      let allReady = true
                      for (const check of readinessChecks) {
                        if (!(await check(readinessContext))) {
                          allReady = false
                          break
                        }
                      }
                      if (allReady) {
                        finish()
                        resolve()
                        return
                      }
                    }
                  }
                } catch {
                  // Node not ready yet
                }
                if (settled || pollSignal.aborted || activeAttempt !== attempt) break
                try {
                  await sleep(250, undefined, { signal: pollSignal })
                } catch {
                  break
                }
              }
            })()

            proc.process?.on('exit', (code: number | null) => {
              if (settled) return
              finish()
              const tail = recentOutput.join('').trim().split('\n').slice(-5).join(' | ')
              void reject(
                `${name} exited before readiness with code ${code}${tail ? `: ${tail}` : ''}`,
              )
            })
          },
        })
      } catch (error) {
        await attempt.cleanup()
        throw error
      }
    },

    async stop() {
      await activeAttempt?.cleanup()
    },
  }

  Object.defineProperties(definition, extraDescriptors)
  return definition as unknown as Definition
}
