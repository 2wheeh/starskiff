import mitt, { type Emitter, type Handler } from 'mitt'
import type { EventTypes } from '../runtime/process.js'
import type {
  Instance,
  InstanceDefinition,
  InstanceFactory,
  InstanceOptions,
  InstanceStartDiagnostics,
  InstanceStatus,
} from './types.js'

const DIAGNOSTIC_OUTPUT_LIMIT = 64 * 1024
const DIAGNOSTIC_LINE_LIMIT = 50

function outputTail(output: string): string | undefined {
  const normalized = output.slice(-DIAGNOSTIC_OUTPUT_LIMIT).trimEnd()
  if (!normalized) return undefined
  return normalized.split(/\r?\n/).slice(-DIAGNOSTIC_LINE_LIMIT).join('\n')
}

function startError(
  name: string,
  cause: unknown,
  diagnostics: InstanceStartDiagnostics | undefined,
  output: string,
  timedOut: boolean,
): Error {
  const phase = diagnostics ? ` during ${diagnostics.phase}` : ''
  const lines = [
    `Instance "${name}" failed to start${timedOut ? ' in time' : ''}${phase}.`,
  ]
  if (diagnostics?.command) lines.push(`command: ${diagnostics.command}`)

  const detail = outputTail(cause instanceof Error ? cause.message : String(cause))
  if (!timedOut && detail) lines.push(`details:\n${detail}`)

  const tail = outputTail(output)
  if (tail) lines.push(`last ${DIAGNOSTIC_LINE_LIMIT} lines:\n${tail}`)

  return new Error(lines.join('\n'), { cause })
}

/**
 * Creates a low-level process instance definition with managed lifecycle
 * (`start`, `stop`, `restart`, timeouts, event buffering, `Symbol.asyncDispose`).
 *
 * For Cosmos SDK chains, use `Cosmos.define(...)` instead.
 */
export function define<P = undefined, R extends InstanceDefinition = InstanceDefinition>(
  fn: (parameters: P) => R,
): InstanceFactory<P, R> {
  return ((parameters: P, options: InstanceOptions = {}) => {
    const raw = fn(parameters)
    const { name, start, stop } = raw
    let host = raw.host
    let port = raw.port
    const { messageBuffer = 20, timeout = 60_000 } = options

    let startOperation: Promise<void> | undefined
    let stopOperation: Promise<void> | undefined
    let stopCleanupOperation: Promise<void> | undefined
    let restartOperation: Promise<void> | undefined
    let restartAttemptId: number | undefined

    const emitter = mitt<EventTypes>()
    let nextAttemptId = 0
    let activeAttemptId: number | undefined
    let activeAttemptEmitter: Emitter<EventTypes> | undefined

    let messages: string[] = []
    let status: InstanceStatus = 'idle'
    let restarting = false

    const onMessage: Handler<string> = (message) => {
      messages.push(message)
      if (messages.length > messageBuffer) messages.shift()
    }
    const onListening = () => {
      if (status === 'starting') status = 'started'
    }
    const onExit = () => {
      if (status !== 'started' || activeAttemptId === undefined) return
      // An unexpected process exit still requires full resource teardown (temp
      // home, port reservations, Docker container, lifecycle subscriptions).
      // Keep status in `stopping` until stop() settles so a retry cannot race
      // with cleanup or duplicate emitter listeners.
      const exitAttemptId = activeAttemptId
      const exitEmitter = activeAttemptEmitter ?? mitt<EventTypes>()
      status = 'stopping'
      const cleanupOp = Promise.resolve()
        .then(() => stop({ emitter: exitEmitter, status: self.status }))
        .then(
          () => {
            if (activeAttemptId === exitAttemptId) {
              status = 'stopped'
              clearRuntimeState()
            }
          },
          () => {
            if (activeAttemptId === exitAttemptId) {
              status = 'stopping'
            }
          },
        )
        .finally(() => {
          if (stopCleanupOperation === cleanupOp) stopCleanupOperation = undefined
        })
      stopCleanupOperation = cleanupOp
    }

    const subscribe = () => {
      emitter.on('message', onMessage)
      emitter.on('listening', onListening)
      emitter.on('exit', onExit)
    }

    const unsubscribe = () => {
      emitter.off('message', onMessage)
      emitter.off('listening', onListening)
      emitter.off('exit', onExit)
    }

    const clearRuntimeState = () => {
      const clearedAttemptId = activeAttemptId
      self.messages.clear()
      activeAttemptId = undefined
      activeAttemptEmitter?.all.clear()
      activeAttemptEmitter = undefined
      if (clearedAttemptId !== undefined && restartAttemptId === clearedAttemptId) {
        restarting = false
        restartOperation = undefined
        restartAttemptId = undefined
      }
      unsubscribe()
    }

    const self: Instance = {
      get host() { return host },
      name,
      get port() { return port },
      get status() {
        if (restarting) return 'restarting'
        return status
      },
      messages: {
        clear() { messages = [] },
        get() { return [...messages] },
      },

      async start(): Promise<void> {
        if (status === 'starting' && startOperation) return startOperation
        if (status !== 'idle' && status !== 'stopped')
          throw new Error(`Instance "${name}" is not in an idle or stopped state. Status: ${status}`)

        status = 'starting'
        const attemptId = ++nextAttemptId
        const attemptEmitter = mitt<EventTypes>()
        let attemptDiagnosticOutput = ''
        let attemptStartDiagnostics: InstanceStartDiagnostics | undefined
        const onAttemptMessage: Handler<string> = (message) => {
          attemptDiagnosticOutput += message
          if (attemptDiagnosticOutput.length > DIAGNOSTIC_OUTPUT_LIMIT) {
            attemptDiagnosticOutput = attemptDiagnosticOutput.slice(-DIAGNOSTIC_OUTPUT_LIMIT)
          }
        }
        attemptEmitter.on('message', onAttemptMessage)
        const forwardEvent = <K extends keyof EventTypes>(type: K): Handler<EventTypes[K]> => (event) => {
          if (activeAttemptId === attemptId) emitter.emit(type, event)
        }
        attemptEmitter.on('message', forwardEvent('message'))
        attemptEmitter.on('stdout', forwardEvent('stdout'))
        attemptEmitter.on('stderr', forwardEvent('stderr'))
        attemptEmitter.on('listening', forwardEvent('listening'))
        attemptEmitter.on('exit', forwardEvent('exit'))
        activeAttemptId = attemptId
        activeAttemptEmitter = attemptEmitter
        subscribe()

        const controller = new AbortController()
        let currentStartOp: Promise<void> | undefined
        currentStartOp = (async () => {
          let startTimer: ReturnType<typeof setTimeout> | undefined
          let timedOut = false
          let startedCleanup = false
          const startTimeout = new Promise<never>((_, reject) => {
            startTimer = setTimeout(() => {
              timedOut = true
              const timeoutCause = new Error(`Instance "${name}" exceeded its ${timeout}ms start timeout.`)
              const error = startError(
                name,
                timeoutCause,
                attemptStartDiagnostics,
                attemptDiagnosticOutput,
                true,
              )
              controller.abort(error)
              reject(error)
            }, timeout)
          })

          const rawStart = Promise.resolve().then(() => start({
            emitter: attemptEmitter,
            signal: controller.signal,
            setStartDiagnostics(diagnostics) {
              if (activeAttemptId !== attemptId || timedOut) return
              attemptStartDiagnostics = { ...diagnostics }
            },
            setEndpoint(endpoint) {
              if (activeAttemptId !== attemptId) return
              if (endpoint.host !== undefined) host = endpoint.host
              if (endpoint.port !== undefined) port = endpoint.port
            },
            status: self.status,
          }))

          try {
            await Promise.race([rawStart, startTimeout])
            if (activeAttemptId === attemptId && status === 'starting') {
              status = 'started'
            }
          } catch (error) {
            if (!timedOut) {
              const enriched = attemptStartDiagnostics
                ? startError(name, error, attemptStartDiagnostics, attemptDiagnosticOutput, false)
                : error
              if (activeAttemptId === attemptId && (status === 'starting' || status === 'started')) {
                status = 'idle'
                clearRuntimeState()
              }
              throw enriched
            }

            rawStart.catch(() => {})
            if (activeAttemptId === attemptId && (status === 'starting' || status === 'started')) {
              startedCleanup = true
              status = 'stopping'
              const cleanupOp = Promise.resolve()
                .then(() => stop({ emitter: attemptEmitter, status: self.status }))
                .then(
                  () => {
                    if (activeAttemptId === attemptId) {
                      status = 'idle'
                      clearRuntimeState()
                    }
                  },
                  () => {
                    if (activeAttemptId === attemptId) {
                      status = 'stopping'
                    }
                  },
                )
                .finally(() => {
                  if (startOperation === currentStartOp) startOperation = undefined
                  if (stopCleanupOperation === cleanupOp) stopCleanupOperation = undefined
                })
              stopCleanupOperation = cleanupOp
            }
            throw error
          } finally {
            if (startTimer) clearTimeout(startTimer)
            attemptEmitter.off('message', onAttemptMessage)
            if (!startedCleanup && startOperation === currentStartOp) {
              startOperation = undefined
            }
          }
        })()

        startOperation = currentStartOp
        return currentStartOp
      },

      async stop(): Promise<void> {
        if (status === 'idle' || status === 'stopped') return
        if (status === 'stopping' && stopOperation) return stopOperation
        if (status === 'stopping' && stopCleanupOperation) {
          const joinedAttemptId = activeAttemptId
          const joinedCleanup = stopCleanupOperation
          let joinTimer: ReturnType<typeof setTimeout> | undefined
          const joinTimeout = new Promise<never>((_, reject) => {
            joinTimer = setTimeout(() => {
              reject(new Error(`Instance "${name}" failed to stop in time.`))
            }, timeout)
          })
          try {
            await Promise.race([joinedCleanup, joinTimeout])
          } finally {
            if (joinTimer) clearTimeout(joinTimer)
          }
          if (activeAttemptId !== joinedAttemptId) return
          const settledStatus = status as InstanceStatus
          if (settledStatus === 'idle' || settledStatus === 'stopped') return
          return self.stop()
        }
        if (status === 'starting') throw new Error(`Instance "${name}" is starting.`)

        const stopAttemptId = activeAttemptId
        status = 'stopping'
        const stopEmitter = activeAttemptEmitter ?? mitt<EventTypes>()
        let currentStopOp: Promise<void> | undefined
        currentStopOp = (async () => {
          let stopTimer: ReturnType<typeof setTimeout> | undefined
          let timedOut = false
          const stopTimeout = new Promise<never>((_, reject) => {
            stopTimer = setTimeout(() => {
              timedOut = true
              reject(new Error(`Instance "${name}" failed to stop in time.`))
            }, timeout)
          })
          const rawStop = Promise.resolve().then(() => stop({ emitter: stopEmitter, status: self.status }))

          try {
            await Promise.race([rawStop, stopTimeout])
            if (activeAttemptId === stopAttemptId) {
              status = 'stopped'
              clearRuntimeState()
            }
          } catch (error) {
            if (!timedOut) {
              if (activeAttemptId === stopAttemptId) {
                status = 'started'
              }
            } else if (activeAttemptId === stopAttemptId) {
              const cleanupOp = rawStop
                .then(() => {
                  if (activeAttemptId === stopAttemptId) {
                    status = 'stopped'
                    clearRuntimeState()
                  }
                })
                .catch(() => {
                  if (activeAttemptId === stopAttemptId) {
                    status = 'started'
                  }
                })
                .finally(() => {
                  if (stopCleanupOperation === cleanupOp) stopCleanupOperation = undefined
                })
              stopCleanupOperation = cleanupOp
            }
            throw error
          } finally {
            if (stopTimer) clearTimeout(stopTimer)
            if (stopOperation === currentStopOp) stopOperation = undefined
          }
        })()

        stopOperation = currentStopOp
        return currentStopOp
      },

      async restart(): Promise<void> {
        if (restarting && restartOperation) return restartOperation

        restarting = true
        restartAttemptId = undefined
        let currentRestartOp: Promise<void> | undefined
        currentRestartOp = self.stop()
          .then(() => {
            if (restartOperation !== currentRestartOp) return
            const startPromise = self.start()
            if (restartOperation === currentRestartOp) {
              restartAttemptId = activeAttemptId
            }
            return startPromise
          })
          .then(() => {})
          .finally(() => {
            if (restartOperation === currentRestartOp) {
              restarting = false
              restartOperation = undefined
              restartAttemptId = undefined
            }
          })

        restartOperation = currentRestartOp
        return currentRestartOp
      },

      on: emitter.on.bind(emitter),
      off: emitter.off.bind(emitter),
      [Symbol.asyncDispose]() {
        return self.stop()
      },
    } satisfies Instance

    const knownKeys = new Set(Reflect.ownKeys(self))
    const extraDescriptors = Object.fromEntries(
      Reflect.ownKeys(raw)
        .filter((key) => !knownKeys.has(key))
        .map((key) => [key, Object.getOwnPropertyDescriptor(raw, key)!]),
    )

    return Object.defineProperties(self, extraDescriptors) as Omit<R, keyof Instance> & Instance
  }) as InstanceFactory<P, R>
}
