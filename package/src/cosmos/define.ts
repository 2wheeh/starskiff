import { define as defineInstance } from '../instance/define.js'
import type { InstanceOptions } from '../instance/types.js'
import { assertDistinctPortSpecs, assertValidPort } from '../ports.js'
import { resolveInstanceImage, type RuntimeOptions } from '../runtime/index.js'
import type { InstanceSource, OptionalInstanceSource } from '../source.js'
import { createCosmosBootstrap } from './bootstrap.js'
import type { ChainPlan, Extension, TomlPatchEntry } from './extension.js'
import { defaultValidatorAmounts } from './genesis.js'
import type {
  AccountDerivation,
  BaseParameters,
  ChainContext,
  ChainDefaults,
  DefineOptions,
  DerivationOverride,
  DistributiveOmit,
  GenesisHook,
  GenesisPatch,
  Instance as CosmosInstance,
  ReadinessContext,
  RuntimeContext,
  TomlContext,
  TomlPatch,
  ValidatorSetupHook,
} from './types.js'

const DEFAULT_COSMOS_HD_PATH = "m/44'/118'/0'/0/0"

const RESERVED_FACTORY_KEYS = new Set<PropertyKey>([
  'extend',
  'withMeta',
  'name',
  'length',
  'prototype',
  'caller',
  'arguments',
  'apply',
  'bind',
  'call',
  'toString',
])

type ReservedFactoryKeys = 'extend' | 'withMeta' | keyof Function

type SafeFactoryMeta<T extends Record<string, unknown>> =
  Extract<keyof T, ReservedFactoryKeys> extends never ? T : never

function assertSafeFactoryMeta(meta: Record<string, unknown>): void {
  for (const key of Reflect.ownKeys(meta)) {
    if (RESERVED_FACTORY_KEYS.has(key)) {
      throw new Error(
        `Cosmos chain metadata cannot override reserved factory property "${String(key)}".`,
      )
    }
  }
}

const RESERVED_INSTANCE_KEYS = new Set<PropertyKey>([
  'name',
  'host',
  'port',
  'status',
  'messages',
  'start',
  'stop',
  'restart',
  'on',
  'off',
  Symbol.asyncDispose,
  'chainId',
  'denom',
  'feeDenom',
  'prefix',
  'decimals',
  'derivation',
  'grpcPort',
  'apiPort',
  'rpcUrl',
  'grpcUrl',
  'apiUrl',
])

function validateDerivation(derivation: AccountDerivation): void {
  if (typeof derivation.type !== 'string' || derivation.type.trim() === '') {
    throw new Error('derivation: "type" must be a non-empty string.')
  }
  if (typeof derivation.hdPath !== 'string' || derivation.hdPath.trim() === '') {
    throw new Error('derivation: "hdPath" must be a non-empty string.')
  }
  if (
    derivation.pkTypeUrl !== undefined
    && (typeof derivation.pkTypeUrl !== 'string' || derivation.pkTypeUrl.trim() === '')
  ) {
    throw new Error('derivation: "pkTypeUrl" must be a non-empty string.')
  }
}

function cloneDerivation(derivation: AccountDerivation): AccountDerivation {
  return derivation.pkTypeUrl !== undefined
    ? { type: derivation.type, hdPath: derivation.hdPath, pkTypeUrl: derivation.pkTypeUrl }
    : { type: derivation.type, hdPath: derivation.hdPath }
}

/**
 * Resolves account derivation across three precedence layers:
 * defaults < user override < forced override.
 *
 * Kept strictly scheme-agnostic: switching to a non-default derivation type
 * clears the prior scheme's `hdPath`/`pkTypeUrl` and requires an explicit
 * `hdPath` unless switching back to `'cosmos'`. Always returns a fresh object
 * so mutating one instance never leaks into another.
 */
function resolveDerivation(
  defaultDerivation: AccountDerivation | undefined,
  userOverride: DerivationOverride | undefined,
  forcedOverride: AccountDerivation | undefined,
  options: { strict?: boolean } = {},
): AccountDerivation {
  const strict = options.strict ?? true
  if (forcedOverride) {
    if (strict) validateDerivation(forcedOverride)
    return cloneDerivation(forcedOverride)
  }

  const base: AccountDerivation = defaultDerivation
    ? cloneDerivation(defaultDerivation)
    : { type: 'cosmos', hdPath: DEFAULT_COSMOS_HD_PATH }

  if (!userOverride) {
    if (strict) validateDerivation(base)
    return base
  }

  const targetType = userOverride.type ?? base.type
  if (strict && (typeof targetType !== 'string' || targetType.trim() === '')) {
    throw new Error('derivation: "type" must be a non-empty string.')
  }

  let resolved: AccountDerivation
  if (targetType === base.type) {
    resolved = {
      type: targetType,
      hdPath: userOverride.hdPath ?? base.hdPath,
      pkTypeUrl: 'pkTypeUrl' in userOverride ? userOverride.pkTypeUrl : base.pkTypeUrl,
    }
  } else if (targetType === 'cosmos') {
    resolved = {
      type: 'cosmos',
      hdPath: userOverride.hdPath ?? DEFAULT_COSMOS_HD_PATH,
      pkTypeUrl: userOverride.pkTypeUrl,
    }
  } else {
    if (strict && userOverride.hdPath === undefined) {
      throw new Error(
        `derivation: "hdPath" is required when switching to derivation type "${targetType}".`,
      )
    }
    resolved = {
      type: targetType,
      hdPath: userOverride.hdPath ?? '',
      pkTypeUrl: userOverride.pkTypeUrl,
    }
  }

  if (strict) validateDerivation(resolved)
  return cloneDerivation(resolved)
}

/**
 * Callable Cosmos chain factory returned by `Cosmos.define(...)`, `.extend(...)`,
 * and `.withMeta(...)`.
 *
 * Automatically makes the `parameters` argument optional when all parameters
 * (including the runtime source) are optional, and required otherwise.
 */
export type ChainFactory<
  Params extends Record<string, unknown>,
  ExtraInstance extends Record<string, unknown> = {},
  Meta extends Record<string, unknown> = {},
> = ((
  ...args: {} extends Params
    ? [parameters?: Params, options?: InstanceOptions]
    : [parameters: Params, options?: InstanceOptions]
) => CosmosInstance & ExtraInstance) & {
  /** Compose an extension (such as `Evm.cosmos(...)` or a domain preset) on top of this chain. */
  extend<
    ExtraParams extends Record<string, unknown> = {},
    ExtInstance extends Record<string, unknown> = {},
    OmitParams extends string = never,
  >(
    extension: Extension<ExtraParams, ExtInstance, OmitParams>,
  ): ChainFactory<
    DistributiveOmit<Params, OmitParams> & ExtraParams,
    ExtraInstance & ExtInstance,
    Meta
  >
  /** Attach typed metadata properties (e.g. `defaultPrecompiles`, `networks`) that survive `.extend(...)`. */
  withMeta<const ExtraMeta extends Record<string, unknown>>(
    extraMeta: SafeFactoryMeta<ExtraMeta>,
  ): ChainFactory<Params, ExtraInstance, Omit<Meta, keyof ExtraMeta> & ExtraMeta>
} & Meta

type DefaultSourceFor<DefaultImage> =
  [DefaultImage] extends [string]
    ? OptionalInstanceSource
    : InstanceSource

type DefaultImageMeta<DefaultImage> =
  [DefaultImage] extends [string]
    ? { readonly defaultImage: DefaultImage }
    : { readonly defaultImage?: undefined }

function buildChainFactory<
  Params extends Record<string, unknown>,
  ExtraInstance extends Record<string, unknown>,
  Meta extends Record<string, unknown>,
>(
  baseOptions: DefineOptions<string | undefined>,
  extensions: readonly Extension<any, any, any>[],
  meta: Meta,
): ChainFactory<Params, ExtraInstance, Meta> {
  const instanceFactory = defineInstance((rawParameters: Params | undefined) => {
    const params = (rawParameters ?? {}) as BaseParameters & {
      image?: string
      binary?: string
      [key: string]: unknown
    }

    const host = 'localhost'
    const image = resolveInstanceImage(baseOptions.name, params, baseOptions.defaultImage)
    const binary = typeof params.binary === 'string' ? params.binary : baseOptions.binary

    // Strict 3-layer identity precedence: defaults < user params < forced overrides
    const defaultsState: ChainDefaults = { ...baseOptions.defaults }
    const overrideState: ChainDefaults = {}
    let genesisCommand: string[] = [...(baseOptions.genesisCommand ?? ['genesis'])]

    const portSpecs: Record<string, number | undefined> = {
      rpc: params.ports?.rpc,
      grpc: params.ports?.grpc,
      api: params.ports?.api,
      p2p: params.ports?.p2p,
      grpcWeb: params.ports?.grpcWeb,
      pprof: params.ports?.pprof,
    }
    assertDistinctPortSpecs(portSpecs)

    const livePorts: Record<string, number> = {
      rpc: portSpecs.rpc ?? 0,
      grpc: portSpecs.grpc ?? 0,
      api: portSpecs.api ?? 0,
      p2p: portSpecs.p2p ?? 0,
      grpcWeb: portSpecs.grpcWeb ?? 0,
      pprof: portSpecs.pprof ?? 0,
    }

    const beforeGentx: GenesisHook[] = []
    const afterGentx: GenesisHook[] = []
    const postUserGenesis: GenesisHook[] = []
    const configTomlEntries: TomlPatchEntry[] = []
    const appTomlEntries: TomlPatchEntry[] = []
    const startArgEntries: (string[] | ((context: RuntimeContext) => string[]))[] = []
    const startArgValidators: ((args: readonly string[], meta: { phase: 'static' | 'resolved'; context: ChainContext }) => void)[] = []
    const runtimeEntries: (RuntimeOptions | ((context: RuntimeContext) => RuntimeOptions))[] = []
    const readinessChecks: ((context: ReadinessContext) => Promise<boolean>)[] = []
    const validatorsChecks: ((context: ChainContext) => void)[] = []
    let validatorSetup: ValidatorSetupHook | undefined = baseOptions.validators

    if (baseOptions.genesis?.beforeGentx) beforeGentx.push(baseOptions.genesis.beforeGentx)
    if (baseOptions.genesis?.afterGentx) afterGentx.push(baseOptions.genesis.afterGentx)
    if (baseOptions.configToml) configTomlEntries.push({ patch: baseOptions.configToml, optional: false })
    if (baseOptions.appToml) appTomlEntries.push({ patch: baseOptions.appToml, optional: false })
    if (baseOptions.startArgs) startArgEntries.push(baseOptions.startArgs)
    if (baseOptions.runtime) runtimeEntries.push(baseOptions.runtime)
    if (baseOptions.readiness) readinessChecks.push(baseOptions.readiness)
    if (baseOptions.validate) validatorsChecks.push(baseOptions.validate)

    let finalizedContext: ChainContext | undefined

    const resolveContext = (derivationOverride?: AccountDerivation): ChainContext => {
      const decimals = overrideState.decimals ?? defaultsState.decimals ?? 6
      const scaled = defaultValidatorAmounts(decimals)
      const chainId = overrideState.chainId ?? params.chainId ?? defaultsState.chainId ?? 'starskiff-1'
      const denom = overrideState.denom ?? params.denom ?? defaultsState.denom ?? 'stake'
      // Forced denom override also governs ordinary feeDenom unless a split
      // feeDenom was explicitly forced or configured.
      const feeDenom =
        overrideState.feeDenom
        ?? (overrideState.denom !== undefined
          ? overrideState.denom
          : params.denom !== undefined
            ? params.denom
            : defaultsState.feeDenom)
        ?? denom
      const prefix = overrideState.prefix ?? params.prefix ?? defaultsState.prefix ?? 'cosmos'
      const validatorBalance =
        overrideState.validatorBalance ?? params.validatorBalance ?? defaultsState.validatorBalance ?? scaled.balance
      const validatorStake =
        overrideState.validatorStake ?? params.validatorStake ?? defaultsState.validatorStake ?? scaled.stake
      const minimumGasPrices =
        overrideState.minimumGasPrices ?? params.minimumGasPrices ?? defaultsState.minimumGasPrices
      const derivation = derivationOverride
        ? Object.freeze(cloneDerivation(derivationOverride))
        : resolveDerivation(
            defaultsState.derivation,
            params.derivation,
            overrideState.derivation,
            { strict: false },
          )

      return {
        name: baseOptions.name,
        binary,
        image,
        chainId,
        denom,
        feeDenom,
        displayDenom: overrideState.displayDenom ?? defaultsState.displayDenom,
        currencySymbol: overrideState.currencySymbol ?? defaultsState.currencySymbol,
        currencyName: overrideState.currencyName ?? defaultsState.currencyName,
        prefix,
        decimals,
        derivation,
        validatorBalance,
        validatorStake,
        minimumGasPrices,
      }
    }

    const requireUrl = (portName: string, label = portName): string => {
      const current = livePorts[portName]
      if (!current) {
        throw new Error(
          `Instance "${baseOptions.name}" has no assigned ${label} port yet — ` +
          `call \`await instance.start()\` first, or pass \`ports.${portName}\` explicitly.`,
        )
      }
      return `http://${host}:${current}`
    }

    const plan: ChainPlan = {
      defaults(values) {
        Object.assign(defaultsState, values)
      },
      override(values) {
        Object.assign(overrideState, values)
      },
      setDerivation(derivation) {
        defaultsState.derivation = derivation
      },
      setGenesisCommand(command) {
        genesisCommand = [...command]
      },
      addPort(portName, explicitPort) {
        if (explicitPort !== undefined) assertValidPort(portName, explicitPort)
        portSpecs[portName] = explicitPort
        assertDistinctPortSpecs(portSpecs)
        livePorts[portName] = explicitPort ?? 0
        return () => livePorts[portName] ?? 0
      },
      beforeGentx(hook) {
        beforeGentx.push(hook)
      },
      afterGentx(hook, opts) {
        if (opts?.afterUserPatch) {
          postUserGenesis.push(hook)
        } else {
          afterGentx.push(hook)
        }
      },
      configToml(patch, opts) {
        configTomlEntries.push({ patch, optional: opts?.optional ?? false })
      },
      appToml(patch, opts) {
        appTomlEntries.push({ patch, optional: opts?.optional ?? false })
      },
      startArgs(args) {
        startArgEntries.push(args)
      },
      validateStartArgs(check) {
        startArgValidators.push(check)
      },
      runtime(options) {
        runtimeEntries.push(options)
      },
      readiness(check) {
        readinessChecks.push(check)
      },
      validators(hook) {
        validatorSetup = hook
      },
      validate(check) {
        validatorsChecks.push(check)
      },
      context: () => finalizedContext ?? resolveContext(),
      getPort(portName) {
        return livePorts[portName] ?? 0
      },
      requireUrl,
    }

    const extraDescriptors: PropertyDescriptorMap = {}
    for (const ext of extensions) {
      const exposed = ext.setup({ params, plan, host })
      if (exposed && typeof exposed === 'object') {
        for (const key of Reflect.ownKeys(exposed)) {
          if (RESERVED_INSTANCE_KEYS.has(key)) {
            throw new Error(
              `Cosmos extension cannot override reserved instance property "${String(key)}".`,
            )
          }
          extraDescriptors[key] = Object.getOwnPropertyDescriptor(exposed, key)!
        }
      }
    }

    // User-level patches ALWAYS run last across every chain and extension,
    // except explicit `afterUserPatch` normalizers (e.g. xrplevm initial_height).
    const userGenesisPatch: GenesisPatch | undefined = params.patch?.genesis
    if (params.patch?.configToml) configTomlEntries.push({ patch: params.patch.configToml, optional: false })
    if (params.patch?.appToml) appTomlEntries.push({ patch: params.patch.appToml, optional: false })

    const derivation = resolveDerivation(
      defaultsState.derivation,
      params.derivation,
      overrideState.derivation,
    )
    const finalContext = Object.freeze(resolveContext(derivation))
    finalizedContext = finalContext
    for (const check of validatorsChecks) check(finalContext)

    // Synchronously validate statically-declared + context-only start arguments
    // across ALL extensions (order-independent); bootstrap re-runs the same
    // validators on the full start-time argument list to catch callback flags too.
    if (startArgValidators.length > 0) {
      const staticStartArgs = startArgEntries.flatMap((entry) =>
        Array.isArray(entry) ? entry : [],
      )
      for (const validateArgs of startArgValidators) {
        validateArgs(staticStartArgs, { phase: 'static', context: finalContext })
      }
    }

    return createCosmosBootstrap({
      host,
      context: finalContext,
      accounts: params.accounts ?? [],
      extraValidators: params.extraValidators ?? 0,
      genesisCommand,
      derivation: cloneDerivation(derivation),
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
    })
  })

  const factory = ((parameters?: Params, options?: InstanceOptions) =>
    instanceFactory(parameters as never, options)) as unknown as ChainFactory<Params, ExtraInstance, Meta>

  factory.extend = (ext) =>
    buildChainFactory(baseOptions, [...extensions, ext], meta) as any

  factory.withMeta = (extraMeta) => {
    assertSafeFactoryMeta(extraMeta)
    return buildChainFactory(baseOptions, extensions, { ...meta, ...extraMeta }) as any
  }

  assertSafeFactoryMeta(meta)
  return Object.assign(factory, meta)
}

/**
 * Defines a Cosmos SDK chain instance factory.
 *
 * Handles runtime source resolution (`defaultImage` vs `image`/`binary`),
 * decimal-scaled validator funding, genesis denom patching, auto-allocated
 * ports, typed TOML patching, and user `patch` overrides automatically.
 *
 * Compose EVM or chain-specific capabilities via `.extend(...)`.
 */
export function define<const DefaultImage extends string | undefined = undefined>(
  options: DefineOptions<DefaultImage>,
): ChainFactory<
  BaseParameters & DefaultSourceFor<DefaultImage>,
  {},
  DefaultImageMeta<DefaultImage>
> {
  const meta = (
    options.defaultImage !== undefined ? { defaultImage: options.defaultImage } : {}
  ) as DefaultImageMeta<DefaultImage>
  return buildChainFactory(options, [], meta)
}
