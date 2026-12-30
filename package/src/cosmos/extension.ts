import type { RuntimeOptions } from '../runtime/types.js'
import type {
  AccountDerivation,
  BaseParameters,
  ChainContext,
  ChainDefaults,
  GenesisHook,
  Instance as CosmosInstance,
  ReadinessContext,
  RuntimeContext,
  TomlContext,
  TomlPatch,
  ValidatorSetupHook,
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
  (<U>() => U extends T ? 1 : 2) extends (<U>() => U extends Record<string, unknown> ? 1 : 2)
    ? true
    : false

type NormalizedExtensionInstance<T extends Record<string, unknown>> =
  IsExactRecord<T> extends true ? {} : SafeExtensionInstance<T>

export type ChainPlan = {
  /** Apply default identity/denom values (overridden by explicit user params). */
  defaults(values: ChainDefaults): void
  /** Force identity/denom values (wins over both defaults and user params). */
  override(values: ChainDefaults): void
  /** Set default key derivation metadata (alias for `defaults({ derivation })`). */
  setDerivation(derivation: AccountDerivation): void
  /** Override genesis subcommand path (e.g. `[]` for root genesis commands). */
  setGenesisCommand(command: string[]): void
  /** Register an additional TCP port (omitted/undefined → auto-allocated on start()). */
  addPort(name: string, explicitPort?: number): () => number
  /** Register a genesis hook that runs before `add-genesis-account` / `gentx`. */
  beforeGentx(hook: GenesisHook): void
  /** Register a genesis hook that runs after `collect-gentxs` / validator setup. */
  afterGentx(hook: GenesisHook, options?: { afterUserPatch?: boolean }): void
  /** Register a `config.toml` patch (required by default; pass `{ optional: true }` for SDK-optional keys). */
  configToml(
    patch: TomlPatch | ((context: TomlContext) => TomlPatch),
    options?: { optional?: boolean },
  ): void
  /** Register an `app.toml` patch (required by default; pass `{ optional: true }` for SDK-optional keys). */
  appToml(
    patch: TomlPatch | ((context: TomlContext) => TomlPatch),
    options?: { optional?: boolean },
  ): void
  /** Append CLI flags to `<binary> start`. */
  startArgs(args: string[] | ((context: RuntimeContext) => string[])): void
  /** Validate `<binary> start` arguments (runs with `phase: 'static'` at construct and `'resolved'` at start). */
  validateStartArgs(check: (args: readonly string[], meta: { phase: 'static' | 'resolved'; context: ChainContext }) => void): void
  /** Attach runtime environment variables or read-only container mounts. */
  runtime(options: RuntimeOptions | ((context: RuntimeContext) => RuntimeOptions)): void
  /** Add a readiness predicate ANDed with CometBFT height > 0. */
  readiness(check: (context: ReadinessContext) => Promise<boolean>): void
  /** Replace default staking gentxs with a custom validator registration hook. */
  validators(hook: ValidatorSetupHook): void
  /** Add synchronous construction-time validation (runs after all extensions settle). */
  validate(check: (context: ChainContext) => void): void
  /** Read current resolved chain identity snapshot (reflects all settled extensions + overrides). */
  context(): ChainContext
  /** Read a live port number (`0` before `start()` when auto-assigned). */
  getPort(name: string): number
  /** Format `http://{host}:{port}` or throw an actionable error if unassigned before `start()`. */
  requireUrl(portName: string, label?: string): string
}

export type ExtensionContext<ExtraParams extends Record<string, unknown> = Record<string, never>> = {
  /** Full user parameters passed to the instance factory. */
  params: BaseParameters & ExtraParams
  /** Mutable chain assembly plan. */
  plan: ChainPlan
  /** Host name (`localhost`). */
  host: string
}

type ExtensionReturn<ExtraInstance extends Record<string, unknown>> =
  {} extends ExtraInstance ? ExtraInstance | void : ExtraInstance

/**
 * Composable Cosmos chain extension accepted by `.extend(...)`.
 *
 * Extensions can add parameters (`ExtraParams`), attach extra properties or
 * getters to the returned instance (`ExtraInstance`), or narrow unsupported
 * base parameters (`OmitParams`).
 */
export type Extension<
  ExtraParams extends Record<string, unknown> = {},
  ExtraInstance extends Record<string, unknown> = {},
  OmitParams extends string = never,
> = {
  readonly __omitParams?: OmitParams
  setup(context: ExtensionContext<ExtraParams>): ExtensionReturn<ExtraInstance>
}

/** Declarative shorthand accepted by `Cosmos.extension(...)`. */
export type DeclarativeExtension = {
  defaults?: ChainDefaults
  genesisCommand?: string[]
  genesis?: {
    beforeGentx?: GenesisHook
    afterGentx?: GenesisHook
  }
  configToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  appToml?: TomlPatch | ((context: TomlContext) => TomlPatch)
  startArgs?: string[] | ((context: RuntimeContext) => string[])
  runtime?: RuntimeOptions | ((context: RuntimeContext) => RuntimeOptions)
  readiness?: (context: ReadinessContext) => Promise<boolean>
  validators?: ValidatorSetupHook
  validate?: (context: ChainContext) => void
}

/**
 * Creates a reusable {@link Extension} for `Cosmos.define(...).extend(...)` or
 * `Instance.<chain>.extend(...)`.
 *
 * Accepts either a declarative config object (for simple reusable presets) or
 * a full `setup(ctx)` callback (for extensions that add parameters or expose
 * new instance properties).
 */
export function extension(spec: DeclarativeExtension): Extension<{}, {}, never>
export function extension<
  ExtraParams extends Record<string, unknown> = {},
  ExtraInstance extends Record<string, unknown> = {},
  OmitParams extends string = never,
>(
  setup: (
    context: ExtensionContext<ExtraParams>,
  ) => ExtensionReturn<SafeExtensionInstance<ExtraInstance>>,
): Extension<ExtraParams, NormalizedExtensionInstance<ExtraInstance>, OmitParams>
export function extension<
  ExtraParams extends Record<string, unknown> = {},
  ExtraInstance extends Record<string, unknown> = {},
  OmitParams extends string = never,
>(
  specOrSetup:
    | DeclarativeExtension
    | ((context: ExtensionContext<ExtraParams>) => ExtensionReturn<ExtraInstance>),
): Extension<ExtraParams, ExtraInstance, OmitParams> {
  if (typeof specOrSetup === 'function') {
    return { setup: specOrSetup }
  }

  return {
    setup({ plan }) {
      if (specOrSetup.defaults) plan.defaults(specOrSetup.defaults)
      if (specOrSetup.genesisCommand) plan.setGenesisCommand(specOrSetup.genesisCommand)
      if (specOrSetup.genesis?.beforeGentx) plan.beforeGentx(specOrSetup.genesis.beforeGentx)
      if (specOrSetup.genesis?.afterGentx) plan.afterGentx(specOrSetup.genesis.afterGentx)
      if (specOrSetup.configToml) plan.configToml(specOrSetup.configToml)
      if (specOrSetup.appToml) plan.appToml(specOrSetup.appToml)
      if (specOrSetup.startArgs) plan.startArgs(specOrSetup.startArgs)
      if (specOrSetup.runtime) plan.runtime(specOrSetup.runtime)
      if (specOrSetup.readiness) plan.readiness(specOrSetup.readiness)
      if (specOrSetup.validators) plan.validators(specOrSetup.validators)
      if (specOrSetup.validate) plan.validate(specOrSetup.validate)
    },
  } as Extension<ExtraParams, ExtraInstance, OmitParams>
}
