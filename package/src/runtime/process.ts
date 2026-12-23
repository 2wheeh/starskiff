import { exec } from 'tinyexec'
import type { Emitter } from 'mitt'
import type { ChildProcess } from 'node:child_process'
import { stripColors } from '../utils.js'

export type EventTypes = {
  exit: number | null
  listening: undefined
  message: string
  stderr: string
  stdout: string
}

export type ProcessResolverOptions = {
  process: ReturnType<typeof exec>
  resolve(): void
  reject(reason: string): Promise<void>
}

export type ProcessStartOptions = {
  emitter: Emitter<EventTypes>
  /** Environment for the managed child process. */
  environment?: NodeJS.ProcessEnv
  /** Aborts the child process while it is starting. */
  signal?: AbortSignal
  resolver(options: ProcessResolverOptions): void
}

export type Process = {
  start(command: string, args: string[], options: ProcessStartOptions): Promise<void>
  stop(): Promise<void>
}

export type ProcessOptions = {
  /** Grace period (ms) between SIGTERM and SIGKILL escalation on stop(). @default 5_000 */
  killGracePeriod?: number
}

/** Truncated tail of buffered stderr, for surfacing e.g. a Go panic in error messages. */
function errorTail(errorMessages: string[]): string {
  if (errorMessages.length === 0) return ''
  const tail = errorMessages.slice(-10).join('\n')
  return `\n${tail.length > 2000 ? tail.slice(-2000) : tail}`
}

function hasExited(proc: ChildProcess): boolean {
  return proc.exitCode !== null || proc.signalCode !== null
}

/** Sends SIGTERM, escalating to SIGKILL if the process hasn't exited within gracePeriodMs. */
async function terminate(
  proc: ChildProcess,
  terminated: Promise<void>,
  gracePeriodMs: number,
) {
  if (hasExited(proc) || proc.pid === undefined) return

  proc.kill('SIGTERM')

  let timer: ReturnType<typeof setTimeout> | undefined
  const timedOut = new Promise<'timeout'>((resolve) => {
    timer = setTimeout(() => resolve('timeout'), gracePeriodMs)
  })

  const result = await Promise.race([terminated.then(() => 'exited' as const), timedOut])
  clearTimeout(timer)

  if (result === 'timeout' && !hasExited(proc)) {
    proc.kill('SIGKILL')
    await terminated
  }
}

/**
 * Creates a managed child process wrapper using tinyexec.
 *
 * Handles spawning, stdout/stderr forwarding to the emitter,
 * and graceful shutdown via SIGTERM (escalating to SIGKILL if ignored).
 */
export function createProcess(name: string, options: ProcessOptions = {}): Process {
  const { killGracePeriod = 5_000 } = options
  let child: ReturnType<typeof exec> | undefined
  let childTerminated: Promise<void> | undefined

  return {
    start(command, args, { emitter, environment, resolver, signal }) {
      const { promise, resolve, reject } = Promise.withResolvers<void>()
      const errorMessages: string[] = []

      child = exec(command, args, {
        signal,
        nodeOptions: { stdio: 'pipe', env: environment },
      })

      const proc = child.process!
      // Resolve strictly on actual process termination (`exit`) — never on
      // `close` (which can stall on grandchild-inherited stdio pipes) and never
      // on `AbortError` while a spawned child is still running.
      const terminated = new Promise<void>((done) => {
        proc.once('exit', () => done())
        proc.once('error', () => {
          if (proc.pid === undefined) done()
        })
      })
      childTerminated = terminated

      async function kill() {
        await terminate(proc, terminated, killGracePeriod)
      }

      resolver({
        process: child,
        resolve() {
          emitter.emit('listening', undefined)
          resolve()
        },
        async reject(reason) {
          await kill()
          reject(new Error(`Failed to start "${name}": ${reason}${errorTail(errorMessages)}`))
        },
      })

      proc.stdout?.on('data', (data: Buffer) => {
        const message = stripColors(data.toString())
        emitter.emit('message', message)
        emitter.emit('stdout', message)
      })

      proc.stderr?.on('data', (data: Buffer) => {
        const message = stripColors(data.toString())
        errorMessages.push(message)
        if (errorMessages.length > 20) errorMessages.shift()
        emitter.emit('message', message)
        emitter.emit('stderr', message)
      })

      proc.on('exit', (code) => {
        emitter.emit('exit', code)
      })

      // A missing binary (ENOENT) etc. never reaches 'exit' — without this the
      // startup resolver would never settle and start() would hang forever.
      proc.on('error', (error) => {
        reject(new Error(`Failed to start "${name}": ${error.message}${errorTail(errorMessages)}`))
      })

      return promise
    },

    async stop() {
      const current = child
      if (!current) return
      const proc = current.process
      const terminated = childTerminated ?? Promise.resolve()
      if (!proc) {
        if (child === current) {
          child = undefined
          childTerminated = undefined
        }
        return
      }

      try {
        await terminate(proc, terminated, killGracePeriod)
      } finally {
        if (child === current) {
          child = undefined
          childTerminated = undefined
        }
      }
    },
  }
}
