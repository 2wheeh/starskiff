import type {
  BaseParameters,
  ChainConfig,
  ChainContext,
  Instance as CosmosInstance,
  TomlContext,
  TomlPatch,
} from './types.js'

export type TomlPatchEntry = {
  patch: TomlPatch | ((context: TomlContext) => TomlPatch)
  optional: boolean
}

/** Built-in lifecycle and Cosmos instance keys that extensions cannot shadow. */
export type ReservedInstanceKeys = keyof CosmosInstance

export type SafeExtensionInstance<T extends Record<string, unknown>> =
  Extract<keyof T, ReservedInstanceKeys> extends never ? T : never

type IsExactRecord<T> =
  (<U>() => U extends T ? 1 : 2) extends <U>() => U extends Record<string, unknown> ? 1 : 2
    ? true
    : false

type NormalizedExtensionInstance<T extends Record<string, unknown>> =
  IsExactRecord<T> extends true ? {} : SafeExtensionInstance<T>

/** Minimal assembly surface passed to dynamic `Cosmos.extension(...)` callbacks. */
export type ChainPlan = {
  /** Contribute declarative defaults, hooks, TOML patches, runtime options, readiness, or validators. */
  configure(spec: ChainConfig): void
  /** Register an additional TCP port (omitted/undefined → auto-allocated on start()). */
  addPort(
    name: string,
    explicitPort?: number,
    options?: {
      configTomlKeys?: readonly string[]
      appTomlKeys?: readonly string[]
    },
  ): () => number
  /** Format `http://{host}:{port}` or throw an actionable error if unassigned before `start()`. */
  requireUrl(portName: string, label?: string): string
  /** Read current resolved chain identity snapshot (reflects all settled extensions). */
  context(): ChainContext
  /** Validate `<binary> start` arguments (runs with `phase: 'static'` at construct and `'resolved'` at start). */
  validateStartArgs(
    check: (
      args: readonly string[],
      meta: { phase: 'static' | 'resolved'; context: ChainContext },
    ) => void,
  ): void
}

export type ExtensionContext<ExtraParams extends Record<string, unknown> = Record<string, never>> =
  {
    /** Full user parameters passed to the instance factory. */
    params: BaseParameters & ExtraParams
    /** Minimal chain assembly plan. */
    plan: ChainPlan
    /** Host name (`localhost`). */
    host: string
  }

type ExtensionReturn<ExtraInstance extends Record<string, unknown>> = {} extends ExtraInstance
  ? ExtraInstance | void
  : ExtraInstance

/**
 * Composable Cosmos chain extension accepted by `.extend(...)`.
 *
 * Extensions can add parameters (`ExtraParams`) and attach extra properties or
 * getters to the returned instance (`ExtraInstance`). Parameter omission is
 * configured statically via `Cosmos.define({ omit })`.
 */
export type Extension<
  ExtraParams extends Record<string, unknown> = {},
  ExtraInstance extends Record<string, unknown> = {},
> = {
  setup(context: ExtensionContext<ExtraParams>): ExtensionReturn<ExtraInstance>
}

/**
 * Creates a dynamic {@link Extension} for `Cosmos.define(...).extend(...)` or
 * `Instance.<chain>.extend(...)`.
 *
 * Parameter omission is configured statically via `Cosmos.define({ omit })`.
 * For plain declarative presets (defaults, genesis hooks, TOML patches, etc.),
 * pass the {@link ChainConfig} object directly to `.extend(...)`.
 */
export function extension<
  ExtraParams extends Record<string, unknown> = {},
  ExtraInstance extends Record<string, unknown> = {},
>(
  setup: (
    context: ExtensionContext<ExtraParams>,
  ) => ExtensionReturn<SafeExtensionInstance<ExtraInstance>>,
): Extension<ExtraParams, NormalizedExtensionInstance<ExtraInstance>> {
  if (typeof setup !== 'function') {
    throw new Error(
      'Cosmos.extension(setup) requires a setup function. Pass plain ChainConfig objects directly to `.extend(config)`.',
    )
  }
  return { setup } as unknown as Extension<ExtraParams, NormalizedExtensionInstance<ExtraInstance>>
}
