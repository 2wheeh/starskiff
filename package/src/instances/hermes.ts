import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import readline from 'node:readline'
import { setTimeout as sleep } from 'node:timers/promises'
import { stripVTControlCharacters } from 'node:util'
import { stringify } from 'smol-toml'
import { x, type Output } from 'tinyexec'
import { define } from '../instance/define.js'
import type { Instance as CosmosInstance } from '../cosmos/types.js'
import { assertValidPort } from '../ports.js'
import { createProcess, type Process } from '../runtime/process.js'

export type HermesParameters = {
  /** Path to the hermes binary. @default "hermes" */
  binary?: string
  /** IBC channel pairs to relay. Each tuple is [chain, chain]. */
  channels: [CosmosInstance, CosmosInstance][]
  /** Mnemonic for the relayer account (must be funded on all chains). */
  mnemonic: string
  /** Gas price amount. @default "0.025" */
  gasPrice?: string
  /** Telemetry port. @default 3001 */
  telemetryPort?: number
  /** Enable verbose Hermes setup logs. @default false */
  debug?: boolean
  /** Timeout for each Hermes command in milliseconds. @default 300000 (600000 in CI) */
  commandTimeoutMs?: number
  /** Number of retries for setup commands. @default 0 (2 in CI) */
  commandRetries?: number
  /** Delay between retries in milliseconds. @default 5000 */
  commandRetryDelayMs?: number
  /** Grace delay in milliseconds after Hermes logs startup before resolving ready. @default 2000 */
  readyGraceMs?: number
}

type HandshakeType = 'connection' | 'channel'
type HandshakeCounts = { init: number; try: number; ack: number; confirm: number }

type HermesAttempt = {
  homeDir: string
  processManager: Process
  activeSetup: Promise<unknown> | undefined
  readinessTimer: ReturnType<typeof setTimeout> | undefined
  cleanupOperation: Promise<void> | undefined
  cleanup(): Promise<void>
}

function isStreamingCommand(args: string[]): args is ['create', HandshakeType, ...string[]] {
  return args[0] === 'create' && (args[1] === 'connection' || args[1] === 'channel')
}

function extractMatches(input: string, pattern: RegExp): string[] {
  return [...new Set(input.match(pattern) ?? [])]
}

function parseHandshakeProgress(
  line: string,
  handshakeType: HandshakeType,
): keyof HandshakeCounts | undefined {
  const match = line.match(/Open(Init|Try|Ack|Confirm)(Connection|Channel)/)
  if (!match || match[2].toLowerCase() !== handshakeType) return undefined
  return match[1].toLowerCase() as keyof HandshakeCounts
}

function tailSummary(text: string): string {
  return text.trim().split('\n').slice(-3).join(' | ')
}

function hasToken(text: string, token: string): boolean {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(?<![A-Za-z0-9_-])${escaped}(?![A-Za-z0-9_-])`).test(text)
}

function parseGasPrice(gasPrice: string): number {
  const trimmed = gasPrice.trim()
  const value = Number(trimmed)
  if (trimmed === '' || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid Hermes gasPrice "${gasPrice}": expected a non-negative finite number.`)
  }
  return value
}

function validateUniqueChains(
  chains: readonly CosmosInstance[],
  contextLabel: string,
): CosmosInstance[] {
  if (!Array.isArray(chains) || chains.length === 0) {
    throw new Error(`hermes: ${contextLabel} must contain at least one chain.`)
  }
  const seenByChainId = new Map<string, CosmosInstance>()
  for (const chain of chains) {
    if (!chain || typeof chain !== 'object') {
      throw new Error('hermes: each chain entry must be a Cosmos instance.')
    }
    if (typeof chain.chainId !== 'string' || chain.chainId.trim() === '') {
      throw new Error('hermes: chain must have a non-empty chainId.')
    }
    if (chain.chainId !== chain.chainId.trim()) {
      throw new Error(
        `hermes: chainId "${chain.chainId}" cannot contain leading or trailing whitespace.`,
      )
    }
    const existing = seenByChainId.get(chain.chainId)
    if (existing !== undefined && existing !== chain) {
      throw new Error(
        `hermes: duplicate chainId "${chain.chainId}" across distinct chain instances.`,
      )
    }
    seenByChainId.set(chain.chainId, chain)
  }
  return [...seenByChainId.values()]
}

function validateChannels(channels: [CosmosInstance, CosmosInstance][]): void {
  if (!Array.isArray(channels) || channels.length === 0) {
    throw new Error('hermes: "channels" must contain at least one [chainA, chainB] pair.')
  }
  for (const pair of channels) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      !pair[0] ||
      !pair[1] ||
      typeof pair[0] !== 'object' ||
      typeof pair[1] !== 'object'
    ) {
      throw new Error('hermes: each entry in "channels" must be a [chainA, chainB] pair.')
    }
    const [chainA, chainB] = pair
    const sameNonEmptyChainId =
      typeof chainA.chainId === 'string' &&
      typeof chainB.chainId === 'string' &&
      chainA.chainId.trim() !== '' &&
      chainA.chainId.trim() === chainB.chainId.trim()
    if (chainA === chainB || sameNonEmptyChainId) {
      throw new Error(`hermes: channel pair cannot relay chain "${chainA.chainId}" to itself.`)
    }
  }
  validateUniqueChains(channels.flat(), '"channels"')
}

/**
 * Defines a Hermes IBC relayer instance.
 *
 * Connects two Cosmos SDK chains and relays IBC packets between them.
 * Both chains must be running before starting the relayer.
 * The relayer mnemonic must be funded on both chains via genesis accounts.
 *
 * @example
 * ```ts
 * import { hermes } from 'starskiff/hermes'
 *
 * const relayer = hermes({
 *   channels: [[chainA, chainB], [chainB, chainC]],
 *   mnemonic: RELAYER_MNEMONIC,
 * })
 * await relayer.start()
 * ```
 */
export const hermes = define((parameters: HermesParameters) => {
  const {
    binary = 'hermes',
    channels,
    mnemonic,
    gasPrice = '0.025',
    telemetryPort = 3001,
    debug = process.env.STARSKIFF_DEBUG_HERMES === '1',
    commandTimeoutMs = process.env.CI ? 600_000 : 300_000,
    commandRetries = process.env.CI ? 2 : 0,
    commandRetryDelayMs = 5_000,
    readyGraceMs = 2_000,
  } = parameters

  validateChannels(channels)
  parseGasPrice(gasPrice)
  assertValidPort('telemetryPort', telemetryPort)
  if (typeof readyGraceMs !== 'number' || !Number.isFinite(readyGraceMs) || readyGraceMs < 0) {
    throw new Error(
      `Invalid Hermes readyGraceMs "${readyGraceMs}": expected a non-negative finite number.`,
    )
  }

  const channelPairs: [CosmosInstance, CosmosInstance][] = channels.map(([chainA, chainB]) => [
    chainA,
    chainB,
  ])
  const uniqueChains = [...new Set(channelPairs.flat())]
  const name = 'hermes'
  let activeAttempt: HermesAttempt | undefined

  function createAttempt(): HermesAttempt {
    const attempt: HermesAttempt = {
      homeDir: fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-hermes-')),
      processManager: createProcess(name),
      activeSetup: undefined,
      readinessTimer: undefined,
      cleanupOperation: undefined,
      cleanup() {
        if (attempt.cleanupOperation) return attempt.cleanupOperation

        attempt.cleanupOperation = (async () => {
          if (attempt.readinessTimer) {
            clearTimeout(attempt.readinessTimer)
            attempt.readinessTimer = undefined
          }
          await attempt.activeSetup?.catch(() => {})
          try {
            await attempt.processManager.stop()
          } catch {
            /* best-effort */
          }
          if (activeAttempt === attempt) activeAttempt = undefined
          try {
            fs.rmSync(attempt.homeDir, { recursive: true, force: true })
          } catch {
            /* best-effort */
          }
        })().finally(() => {
          attempt.cleanupOperation = undefined
        })

        return attempt.cleanupOperation
      },
    }
    return attempt
  }

  return {
    name,
    host: 'localhost',
    port: telemetryPort,

    async start({ emitter, signal, setStartDiagnostics }) {
      const attempt = createAttempt()
      activeAttempt = attempt
      const { homeDir } = attempt

      const checkActive = () => {
        signal.throwIfAborted()
        if (activeAttempt !== attempt) {
          throw new Error(`Start attempt for "${name}" was superseded.`)
        }
      }

      try {
        setStartDiagnostics({ phase: 'relayer configuration' })
        const configPath = path.join(homeDir, 'config.toml')
        const log = (message: string) => emitter.emit('message', `[hermes-setup] ${message}\n`)
        const debugLog = (message: string) => {
          if (debug) log(message)
        }

        // 1. Write config (derive URLs from chain instances)
        fs.writeFileSync(
          configPath,
          generateHermesConfig({ chains: uniqueChains, gasPrice, telemetryPort }),
        )
        debugLog(`wrote config: ${configPath}`)

        const execCommand = async (
          args: string[],
          attemptIndex: number,
          retries: number,
        ): Promise<string> => {
          checkActive()

          const handshakeType = isStreamingCommand(args) ? args[1] : undefined
          const counts: HandshakeCounts = { init: 0, try: 0, ack: 0, confirm: 0 }
          let lastStep: string | undefined

          const recordProgress = (rawLine: string) => {
            if (!handshakeType) return
            const step = parseHandshakeProgress(
              stripVTControlCharacters(rawLine).trim(),
              handshakeType,
            )
            if (!step) return
            counts[step] += 1
            lastStep = step[0].toUpperCase() + step.slice(1)
            log(
              `progress: ${handshakeType} handshake ${lastStep} ` +
                `(init=${counts.init}, try=${counts.try}, ack=${counts.ack}, confirm=${counts.confirm})`,
            )
          }

          const commandSignal = AbortSignal.any([signal, AbortSignal.timeout(commandTimeoutMs)])
          const child = x(binary, ['--config', configPath, ...args], {
            nodePath: false,
            nodeOptions: {
              stdio: ['ignore', 'pipe', 'pipe'],
              signal: commandSignal,
              killSignal: 'SIGKILL',
            },
          })

          const readers: readline.Interface[] = []
          if (handshakeType && child.process) {
            for (const stream of [child.process.stdout, child.process.stderr]) {
              if (!stream) continue
              const rl = readline.createInterface({
                input: stream,
                crlfDelay: Number.POSITIVE_INFINITY,
              })
              rl.on('line', recordProgress)
              readers.push(rl)
            }
          }

          let drainTimer: ReturnType<typeof setTimeout> | undefined
          let exited = false
          const proc = child.process
          const armDrainTimer = () => {
            if (drainTimer || !proc) return
            drainTimer = setTimeout(() => {
              proc.stdout?.destroy()
              proc.stderr?.destroy()
            }, 50)
            drainTimer.unref()
          }
          const onAbort = () => {
            if (exited) {
              armDrainTimer()
            }
          }
          commandSignal.addEventListener('abort', onAbort, { once: true })
          const setupExited = proc
            ? new Promise<void>((done) => {
                proc.once('exit', () => {
                  exited = true
                  done()
                  if (commandSignal.aborted) {
                    armDrainTimer()
                  }
                })
                proc.once('error', () => {
                  if (proc.pid === undefined) done()
                })
              })
            : Promise.resolve()
          attempt.activeSetup = setupExited

          let result: Output
          try {
            result = await child
          } catch (error) {
            checkActive()
            const detail = error instanceof Error ? error.message : String(error)
            throw new Error(
              `hermes ${args.join(' ')} failed (attempt ${attemptIndex + 1}/${retries + 1}): ${detail}`,
              { cause: error },
            )
          } finally {
            clearTimeout(drainTimer)
            commandSignal.removeEventListener('abort', onAbort)
            for (const rl of readers) rl.close()
            if (attempt.activeSetup === setupExited) attempt.activeSetup = undefined
            if (handshakeType && !signal.aborted) {
              log(
                `summary: ${handshakeType} handshake ` +
                  `init=${counts.init}, try=${counts.try}, ack=${counts.ack}, confirm=${counts.confirm}, ` +
                  `last=${lastStep ?? 'none'}`,
              )
            }
          }

          checkActive()
          if (commandSignal.aborted) {
            throw new Error(
              `hermes ${args.join(' ')} timed out while draining output (attempt ${attemptIndex + 1}/${retries + 1})`,
            )
          }
          if (result.exitCode !== 0 || child.signalCode !== null) {
            throw new Error(
              `hermes ${args.join(' ')} failed (exit ${result.exitCode ?? null}, signal ${child.signalCode}, attempt ${attemptIndex + 1}/${retries + 1}):\n${result.stderr}\n${result.stdout}`,
            )
          }

          return result.stdout + result.stderr
        }

        const run = async (args: string[], retries = commandRetries) => {
          let lastError: Error | undefined
          const announce = debug || isStreamingCommand(args)
          setStartDiagnostics({ phase: 'relayer setup', command: [binary, ...args].join(' ') })

          for (let attemptIndex = 0; attemptIndex <= retries; attemptIndex++) {
            checkActive()
            if (announce)
              log(`run: hermes ${args.join(' ')} (attempt ${attemptIndex + 1}/${retries + 1})`)
            try {
              const output = await execCommand(args, attemptIndex, retries)
              if (announce) log(`ok: hermes ${args.join(' ')}`)
              return output
            } catch (error) {
              checkActive()
              lastError = error as Error
              const message = tailSummary(lastError.message)
              if (message) log(`failed: hermes ${args.join(' ')} => ${message}`)
            }

            if (attemptIndex < retries) {
              await sleep(commandRetryDelayMs, undefined, { signal })
            }
          }

          throw lastError
        }

        const findOpenCandidate = async (
          listArgs: string[],
          pattern: RegExp,
          endArgs: (candidate: string) => string[],
          identifiers: string[],
        ) => {
          try {
            const out = await run(listArgs, 0)
            for (const candidate of extractMatches(out, pattern).reverse()) {
              const details = await run(endArgs(candidate), 0)
              if (
                /STATE_OPEN|\bOpen\b|\bOPEN\b/.test(details) &&
                identifiers.every((id) => hasToken(details, id))
              ) {
                return candidate
              }
            }
          } catch {
            checkActive()
          }
          return undefined
        }

        // 2. Add relayer key to all chains
        const mnemonicFile = path.join(homeDir, 'mnemonic.txt')
        fs.writeFileSync(mnemonicFile, mnemonic)
        debugLog(`wrote mnemonic file: ${mnemonicFile}`)

        for (const chain of uniqueChains) {
          debugLog(`adding key for chain ${chain.chainId}`)
          await run([
            'keys',
            'add',
            '--chain',
            chain.chainId,
            '--mnemonic-file',
            mnemonicFile,
            '--hd-path',
            chain.derivation.hdPath,
            '--overwrite',
          ])
        }

        // 3. Verify chains are reachable
        debugLog('running health-check')
        await run(['health-check'])

        // 4. Create clients, connection, and channel for each pair
        for (const [chainA, chainB] of channelPairs) {
          debugLog(`creating client on ${chainA.chainId} -> ${chainB.chainId}`)
          const clientAOutput = await run([
            'create',
            'client',
            '--host-chain',
            chainA.chainId,
            '--reference-chain',
            chainB.chainId,
          ])
          debugLog(`creating client on ${chainB.chainId} -> ${chainA.chainId}`)
          const clientBOutput = await run([
            'create',
            'client',
            '--host-chain',
            chainB.chainId,
            '--reference-chain',
            chainA.chainId,
          ])

          const clientAId = clientAOutput.match(/07-tendermint-\d+/g)?.at(-1)
          const clientBId = clientBOutput.match(/07-tendermint-\d+/g)?.at(-1)
          if (!clientAId || !clientBId) {
            log(
              `client creation failed — a: ${clientAId ?? 'not found'}, b: ${clientBId ?? 'not found'}`,
            )
            log(`clientA output: ${tailSummary(clientAOutput)}`)
            log(`clientB output: ${tailSummary(clientBOutput)}`)
            throw new Error(
              `Failed to create IBC clients for ${chainA.chainId} <-> ${chainB.chainId}`,
            )
          }
          debugLog(`client ids: a=${clientAId}, b=${clientBId}`)

          let connectionId: string | undefined
          try {
            log(`creating connection ${chainA.chainId} <-> ${chainB.chainId}`)
            const connectionOutput = await run(
              [
                'create',
                'connection',
                '--a-chain',
                chainA.chainId,
                '--a-client',
                clientAId,
                '--b-client',
                clientBId,
              ],
              Math.max(commandRetries, 1),
            )
            connectionId = extractMatches(connectionOutput, /connection-\d+/g)[0]
            log(`connection id: ${connectionId ?? 'unknown'}`)
          } catch (error) {
            checkActive()
            log('create connection failed, trying to reuse existing connection')
            connectionId = await findOpenCandidate(
              [
                'query',
                'connections',
                '--chain',
                chainA.chainId,
                '--counterparty-chain',
                chainB.chainId,
                '--verbose',
              ],
              /connection-\d+/g,
              (id) => ['query', 'connection', 'end', '--chain', chainA.chainId, '--connection', id],
              [clientAId, clientBId],
            )
            if (connectionId) log(`reused connection id: ${connectionId}`)
            else throw error
          }

          const targetConnection = connectionId ?? 'connection-0'
          log(`creating channel on connection ${targetConnection}`)
          try {
            await run(
              [
                'create',
                'channel',
                '--a-chain',
                chainA.chainId,
                '--a-connection',
                targetConnection,
                '--a-port',
                'transfer',
                '--b-port',
                'transfer',
              ],
              Math.max(commandRetries, 1),
            )
          } catch (error) {
            checkActive()
            log('create channel failed, trying to reuse existing channel')
            const channelId = await findOpenCandidate(
              [
                'query',
                'channels',
                '--chain',
                chainA.chainId,
                '--counterparty-chain',
                chainB.chainId,
                '--show-counterparty',
                '--verbose',
              ],
              /channel-\d+/g,
              (id) => [
                'query',
                'channel',
                'end',
                '--chain',
                chainA.chainId,
                '--port',
                'transfer',
                '--channel',
                id,
              ],
              [targetConnection, 'transfer'],
            )
            if (channelId) log(`reused channel id: ${channelId}`)
            else throw error
          }
        }
        log('all channels ready, starting relayer')

        // 5. Start relaying
        checkActive()
        setStartDiagnostics({ phase: 'relayer readiness check', command: `${binary} start` })
        return await attempt.processManager.start(binary, ['--config', configPath, 'start'], {
          emitter,
          signal,
          resolver({ process: proc, resolve, reject }) {
            let settled = false
            let readyDetected = false

            const finish = () => {
              settled = true
              if (attempt.readinessTimer) {
                clearTimeout(attempt.readinessTimer)
                attempt.readinessTimer = undefined
              }
              proc.process?.stdout?.off('data', check)
              proc.process?.stderr?.off('data', check)
              signal.removeEventListener('abort', onAbort)
            }

            const onAbort = () => {
              if (settled) return
              finish()
              void reject(signal.reason instanceof Error ? signal.reason.message : 'aborted')
            }
            signal.addEventListener('abort', onAbort, { once: true })

            const check = (data: Buffer) => {
              if (settled || readyDetected) return
              const msg = data.toString()
              if (msg.includes('Hermes has started') || msg.includes('spawning supervisor')) {
                readyDetected = true
                attempt.readinessTimer = setTimeout(() => {
                  if (settled) return
                  finish()
                  resolve()
                }, readyGraceMs)
              }
            }

            proc.process?.stdout?.on('data', check)
            proc.process?.stderr?.on('data', check)
            proc.process?.on('exit', (code: number | null) => {
              if (settled) return
              finish()
              void reject(`hermes exited with code ${code}`)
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
})

/** Generates a Hermes `config.toml` document for the supplied chain instances. */
export function generateHermesConfig(opts: {
  chains: CosmosInstance[]
  gasPrice: string
  telemetryPort: number
}): string {
  const price = parseGasPrice(opts.gasPrice)
  assertValidPort('telemetryPort', opts.telemetryPort)
  const uniqueChains = validateUniqueChains(opts.chains, '"chains"')

  for (const chain of uniqueChains) {
    if (!Number.isSafeInteger(chain.port) || chain.port < 1 || chain.port > 65535) {
      throw new Error(
        `hermes: chain "${chain.chainId}" has no assigned RPC port (got ${chain.port}) — call \`await chain.start()\` first or pass \`ports.rpc\` explicitly.`,
      )
    }
    if (!Number.isSafeInteger(chain.grpcPort) || chain.grpcPort < 1 || chain.grpcPort > 65535) {
      throw new Error(
        `hermes: chain "${chain.chainId}" has no assigned gRPC port (got ${chain.grpcPort}) — call \`await chain.start()\` first or pass \`ports.grpc\` explicitly.`,
      )
    }
  }

  return stringify({
    global: { log_level: 'info' },
    mode: {
      clients: { enabled: true, refresh: true, misbehaviour: false },
      connections: { enabled: false },
      channels: { enabled: false },
      packets: { enabled: true, clear_interval: 100, clear_on_start: true, tx_confirmation: false },
    },
    rest: { enabled: false, host: '127.0.0.1', port: 3000 },
    telemetry: { enabled: false, host: '127.0.0.1', port: opts.telemetryPort },
    chains: uniqueChains.map((chain) => {
      const { type: derivation, pkTypeUrl } = chain.derivation
      if (derivation !== 'cosmos' && derivation !== 'ethermint') {
        throw new Error(
          `hermes: unsupported derivation type "${derivation}" for chain "${chain.chainId}"; Hermes only supports "cosmos" and "ethermint".`,
        )
      }
      if (
        derivation === 'ethermint' &&
        (typeof pkTypeUrl !== 'string' || pkTypeUrl.trim() === '')
      ) {
        throw new Error(
          `hermes: chain "${chain.chainId}" uses ethermint derivation without pkTypeUrl.`,
        )
      }

      return {
        id: chain.chainId,
        type: 'CosmosSdk',
        rpc_addr: `http://${chain.host}:${chain.port}`,
        grpc_addr: `http://${chain.host}:${chain.grpcPort}`,
        event_source: {
          mode: 'push',
          url: `ws://${chain.host}:${chain.port}/websocket`,
          batch_delay: '500ms',
        },
        account_prefix: chain.prefix,
        key_name: 'relayer',
        store_prefix: 'ibc',
        default_gas: 1000000,
        max_gas: 10000000,
        gas_price: { price, denom: chain.feeDenom },
        gas_multiplier: 1.2,
        max_msg_num: 30,
        max_tx_size: 180000,
        clock_drift: '5s',
        max_block_time: '10s',
        trusting_period: '14days',
        memo_prefix: '',
        sequential_batch_tx: false,
        trust_threshold: { numerator: '1', denominator: '3' },
        address_type:
          derivation === 'ethermint'
            ? { derivation: 'ethermint', proto_type: { pk_type: pkTypeUrl } }
            : { derivation: 'cosmos' },
      }
    }),
  })
}
