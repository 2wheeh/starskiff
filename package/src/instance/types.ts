import type { Emitter } from 'mitt'
import type { EventTypes as Events } from '../runtime/process.js'

export type { Events }

export type Status =
  | 'idle'
  | 'starting'
  | 'started'
  | 'stopping'
  | 'stopped'
  | 'restarting'

/** A managed base instance with lifecycle control and event emitting. */
export type Base = {
  /** Host the instance is running on. */
  host: string
  /** Name of the instance (e.g. "simd"). */
  name: string
  /** Primary port the instance is listening on (0 before start() if auto-assigned). */
  port: number
  /** Current lifecycle status. */
  status: Status
  /** In-memory message buffer for debugging. */
  messages: {
    /** Clear all buffered messages. */
    clear(): void
    /** Get all buffered messages. */
    get(): string[]
  }
  /** Start the instance. */
  start(): Promise<void>
  /** Stop the instance and clean up resources. */
  stop(): Promise<void>
  /** Stop then start the instance. */
  restart(): Promise<void>
  /** Subscribe to instance events (message, stdout, stderr, listening, exit). */
  on: Emitter<Events>['on']
  /** Unsubscribe from instance events. */
  off: Emitter<Events>['off']
  /** Stop the instance when leaving an `await using` scope. */
  [Symbol.asyncDispose](): Promise<void>
}

export type Options = {
  /** Number of messages to store in-memory. @default 20 */
  messageBuffer?: number
  /** Timeout (in milliseconds) for starting and stopping. @default 60_000 */
  timeout?: number
}

export type StartDiagnostics = {
  /** Human-readable startup phase, such as `init` or `readiness`. */
  phase: string
  /** Logical command, excluding runtime wrappers and injected environment. */
  command?: string
}

export type StartContext = {
  emitter: Emitter<Events>
  /** Aborted when the managed start operation times out. */
  signal: AbortSignal
  /** Record the active startup phase for actionable failure diagnostics. */
  setStartDiagnostics(diagnostics: StartDiagnostics): void
  setEndpoint?(endpoint: { host?: string; port?: number }): void
  status: Status
}

export type StopContext = {
  emitter: Emitter<Events>
  status: Status
}

/** Values supplied by an instance definition before lifecycle management is applied. */
export type Definition = {
  name: string
  host: string
  port: number
  start(context: StartContext): Promise<void>
  stop(context: StopContext): Promise<void>
}

/** Callable returned by {@link define}. */
export type Factory<
  P,
  R extends Definition = Definition,
> = (
  ...args: undefined extends P
    ? [parameters?: P, options?: Options]
    : [parameters: P, options?: Options]
) => Omit<R, keyof Base> & Base
