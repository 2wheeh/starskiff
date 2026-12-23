import mitt, { type Handler } from 'mitt'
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

    const emitter = mitt<EventTypes>()

    let messages: string[] = []
    let diagnosticOutput = ''
    let startDiagnostics: InstanceStartDiagnostics | undefined
    let status: InstanceStatus = 'idle'
    let restarting = false

    const onMessage: Handler<string> = (message) => {
      messages.push(message)
      if (messages.length > messageBuffer) messages.shift()
      diagnosticOutput += message
      if (diagnosticOutput.length > DIAGNOSTIC_OUTPUT_LIMIT) {
        diagnosticOutput = diagnosticOutput.slice(-DIAGNOSTIC_OUTPUT_LIMIT)
      }
    }
    const onListening = () => {
      if (status === 'starting') status = 'started'
    }
    const onExit = () => {
      if (status !== 'started') return
      // An unexpected process exit still requires full resource teardown (temp
      // home, port reservations, Docker container, lifecycle subscriptions).
      // Keep status in `stopping` until stop() settles so a retry cannot race
      // with cleanup or duplicate emitter listeners.
      status = 'stopping'
      stopCleanupOperation = Promise.resolve()
        .then(() => stop({ emitter, status: self.status }))
        .then(
          () => {
            status = 'stopped'
            clearRuntimeState()
          },
          () => {
            status = 'stopping'
          },
        )
        .finally(() => {
          stopCleanupOperation = undefined
        })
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
      self.messages.clear()
      diagnosticOutput = ''
      startDiagnostics = undefined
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
        diagnosticOutput = ''
        startDiagnostics = undefined
        subscribe()

        const controller = new AbortController()
        startOperation = (async () => {
          let startTimer: ReturnType<typeof setTimeout> | undefined
          let timedOut = false
          const startTimeout = new Promise<never>((_, reject) => {
            startTimer = setTimeout(() => {
              timedOut = true
              const timeoutCause = new Error(`Instance "${name}" exceeded its ${timeout}ms start timeout.`)
              const error = startError(name, timeoutCause, startDiagnostics, diagnosticOutput, true)
              controller.abort(error)
              reject(error)
            }, timeout)
          })

          const rawStart = Promise.resolve().then(() => start(
            { port },
            {
              emitter,
              signal: controller.signal,
              setStartDiagnostics(diagnostics) {
                startDiagnostics = { ...diagnostics }
              },
              setEndpoint(endpoint) {
                if (endpoint.host !== undefined) host = endpoint.host
                if (endpoint.port !== undefined) port = endpoint.port
              },
              status: self.status,
            },
          ))

          try {
            await Promise.race([rawStart, startTimeout])
            status = 'started'
          } catch (error) {
            if (!timedOut) {
              status = 'idle'
              const enriched = startDiagnostics
                ? startError(name, error, startDiagnostics, diagnosticOutput, false)
                : error
              clearRuntimeState()
              throw enriched
            }

            status = 'stopping'
            stopCleanupOperation = Promise.resolve()
              .then(() => stop({ emitter, status: self.status }))
              .then(
                () => {
                  status = 'idle'
                  clearRuntimeState()
                },
                () => {
                  status = 'stopping'
                },
              )
              .finally(() => {
                startOperation = undefined
                stopCleanupOperation = undefined
              })
            throw error
          } finally {
            if (startTimer) clearTimeout(startTimer)
            if (!timedOut) startOperation = undefined
          }
        })()

        return startOperation
      },

      async stop(): Promise<void> {
        if (status === 'stopping' && stopOperation) return stopOperation
        if (status === 'stopping' && stopCleanupOperation) {
          let joinTimer: ReturnType<typeof setTimeout> | undefined
          const joinTimeout = new Promise<never>((_, reject) => {
            joinTimer = setTimeout(() => {
              reject(new Error(`Instance "${name}" failed to stop in time.`))
            }, timeout)
          })
          try {
            await Promise.race([stopCleanupOperation, joinTimeout])
          } finally {
            if (joinTimer) clearTimeout(joinTimer)
          }
          const settledStatus = status as InstanceStatus
          if (settledStatus === 'idle' || settledStatus === 'stopped') return
          return self.stop()
        }
        if (status === 'starting') throw new Error(`Instance "${name}" is starting.`)

        status = 'stopping'
        stopOperation = (async () => {
          let stopTimer: ReturnType<typeof setTimeout> | undefined
          let timedOut = false
          const stopTimeout = new Promise<never>((_, reject) => {
            stopTimer = setTimeout(() => {
              timedOut = true
              reject(new Error(`Instance "${name}" failed to stop in time.`))
            }, timeout)
          })
          const rawStop = Promise.resolve().then(() => stop({ emitter, status: self.status }))

          try {
            await Promise.race([rawStop, stopTimeout])
            status = 'stopped'
            clearRuntimeState()
          } catch (error) {
            if (!timedOut) {
              status = 'started'
            } else {
              stopCleanupOperation = rawStop
                .then(() => {
                  status = 'stopped'
                  clearRuntimeState()
                })
                .catch(() => {
                  status = 'started'
                })
                .finally(() => {
                  stopCleanupOperation = undefined
                })
            }
            throw error
          } finally {
            if (stopTimer) clearTimeout(stopTimer)
            stopOperation = undefined
          }
        })()

        return stopOperation
      },

      async restart(): Promise<void> {
        if (restarting && restartOperation) return restartOperation

        restarting = true
        restartOperation = self.stop()
          .then(() => self.start())
          .then(() => {})
          .finally(() => {
            restarting = false
            restartOperation = undefined
          })

        return restartOperation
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
