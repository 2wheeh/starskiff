import type { Emitter } from 'mitt'
import type { EventTypes } from '../runtime/process.js'

export type InstanceStatus =
  | 'idle'
  | 'starting'
  | 'started'
  | 'stopping'
  | 'stopped'
  | 'restarting'

/** A managed instance with lifecycle control and event emitting. */
export type Instance = {
  /** Host the instance is running on. */
  host: string
  /** Name of the instance (e.g. "simd"). */
  name: string
  /** Primary port the instance is listening on (0 before start() if auto-assigned). */
  port: number
  /** Current lifecycle status. */
  status: InstanceStatus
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
  on: Emitter<EventTypes>['on']
  /** Unsubscribe from instance events. */
  off: Emitter<EventTypes>['off']
  /** Stop the instance when leaving an `await using` scope. */
  [Symbol.asyncDispose](): Promise<void>
}

export type InstanceOptions = {
  /** Number of messages to store in-memory. @default 20 */
  messageBuffer?: number
  /** Timeout (in milliseconds) for starting and stopping. @default 60_000 */
  timeout?: number
}

export type InstanceStartOptions = {
  port?: number | undefined
}

export type InstanceStartDiagnostics = {
  /** Human-readable startup phase, such as `init` or `readiness`. */
  phase: string
  /** Logical command, excluding runtime wrappers and injected environment. */
  command?: string
}

export type InstanceStartContext = {
  emitter: Emitter<EventTypes>
  /** Aborted when the managed start operation times out. */
  signal: AbortSignal
  /** Record the active startup phase for actionable failure diagnostics. */
  setStartDiagnostics(diagnostics: InstanceStartDiagnostics): void
  setEndpoint?(endpoint: { host?: string; port?: number }): void
  status: InstanceStatus
}

export type InstanceStopContext = {
  emitter: Emitter<EventTypes>
  status: InstanceStatus
}

/** Values supplied by an instance definition before lifecycle management is applied. */
export type InstanceDefinition = {
  name: string
  host: string
  port: number
  start(options: InstanceStartOptions, context: InstanceStartContext): Promise<void>
  stop(context: InstanceStopContext): Promise<void>
}

/** Callable returned by {@link define}. */
export type InstanceFactory<
  P,
  R extends InstanceDefinition = InstanceDefinition,
> = (
  ...args: undefined extends P
    ? [parameters?: P, options?: InstanceOptions]
    : [parameters: P, options?: InstanceOptions]
) => Omit<R, keyof Instance> & Instance
