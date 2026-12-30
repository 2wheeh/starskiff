import { define as defineInstance } from '../instance/define.js'
import type { Options } from '../instance/types.js'
import { assertDistinctPortSpecs, assertValidPort } from '../ports.js'
import { resolveInstanceImage, type RuntimeOptions } from '../runtime/index.js'
import type { InstanceSource, OptionalInstanceSource } from '../source.js'
import { createCosmosBootstrap } from './bootstrap.js'
import type { ChainPlan, Extension, TomlPatchEntry } from './extension.js'
import { defaultValidatorAmounts } from './genesis.js'
import type {
  AccountDerivation,
  BaseParameters,
  ChainConfig,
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
  TomlPatch,
  TomlValue,
  ValidatorSetupHook,
} from './types.js'

const DEFAULT_COSMOS_HD_PATH = "m/44'/118'/0'/0/0"

const RESERVED_FACTORY_KEYS = new Set<PropertyKey>([
  'extend',
  'defaultImage',
  '__proto__',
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

type ReservedFactoryKeys = 'extend' | 'defaultImage' | '__proto__' | keyof Function

type SafeFactoryMeta<T extends Record<string, unknown>> =
  Extract<keyof T, ReservedFactoryKeys> extends never ? T : never

function snapshotSafeFactoryMeta(meta: Record<string, unknown>): Record<PropertyKey, unknown> {
  const snapshot: Record<PropertyKey, unknown> = Object.create(null)
  for (const key of Reflect.ownKeys(meta)) {
    if (RESERVED_FACTORY_KEYS.has(key)) {
      throw new Error(
        `Cosmos chain metadata cannot override reserved factory property "${String(key)}".`,
      )
    }
    const descriptor = Object.getOwnPropertyDescriptor(meta, key)
    if (descriptor?.enumerable) {
      snapshot[key] = descriptor.get ? descriptor.get.call(meta) : descriptor.value
    }
  }
  return snapshot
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
 * Resolves account derivation across two precedence layers: defaults < user override.
 *
 * Kept strictly scheme-agnostic: switching to a non-default derivation type
 * clears the prior scheme's `hdPath`/`pkTypeUrl` and requires an explicit
 * `hdPath` unless switching back to `'cosmos'`. Always returns a fresh object
 * so mutating one instance never leaks into another.
 */
function resolveDerivation(
  defaultDerivation: AccountDerivation | undefined,
  userOverride: DerivationOverride | undefined,
  options: { strict?: boolean } = {},
): AccountDerivation {
  const strict = options.strict ?? true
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

function isExtension(input: ChainConfig | Extension<any, any>): input is Extension<any, any> {
  return typeof (input as Extension<any, any>).setup === 'function'
}

function validateUserTomlPatch(
  chainName: string,
  fileField: 'configToml' | 'appToml',
  patch: TomlPatch | undefined,
  managedKeys: ReadonlyMap<string, string>,
): TomlPatch | undefined {
  if (!patch) return undefined
  const sanitized: Record<string, TomlValue> = Object.create(null)
  let hasEntries = false
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    const portName = managedKeys.get(key)
    if (portName !== undefined) {
      throw new Error(
        `${chainName}: patch.${fileField} cannot override managed listener key "${key}"; configure "ports.${portName}" instead.`,
      )
    }
    const ancestorPrefix = `${key}.`
    for (const [managedKey, ownerPort] of managedKeys) {
      if (managedKey.startsWith(ancestorPrefix)) {
        throw new Error(
          `${chainName}: patch.${fileField} cannot override "${key}" because it contains managed listener key "${managedKey}"; configure "ports.${ownerPort}" instead.`,
        )
      }
    }
    sanitized[key] = Array.isArray(value) ? [...value] : value
    hasEntries = true
  }
  return hasEntries ? sanitized : undefined
}

type RequiredKeys<T> = T extends unknown
  ? { [K in keyof T]-?: {} extends Pick<T, K> ? never : K }[keyof T]
  : never

type KnownKeys<T> = T extends unknown
  ? keyof {
      [K in keyof T as {} extends Record<K, unknown>
        ? never
        : K extends number
          ? `${K}`
          : K]: never
    }
  : never

/**
 * Callable Cosmos chain factory returned by `Cosmos.define(...)` and `.extend(...)`.
 *
 * Automatically makes the `parameters` argument optional when all parameters
 * (including the runtime source) are optional, and required otherwise.
 */
export type ChainFactory<
  Params extends Record<string, unknown>,
  ExtraInstance extends Record<string, unknown> = {},
  Meta extends Record<string, unknown> = {},
  Omitted extends string = never,
> = ((
  ...args: {} extends Params
    ? [parameters?: Params, options?: Options]
    : [parameters: Params, options?: Options]
) => CosmosInstance & ExtraInstance) & {
  /** Compose a declarative {@link ChainConfig} preset on top of this chain. */
  extend(config: ChainConfig & { setup?: never }): ChainFactory<Params, ExtraInstance, Meta, Omitted>
  /** Compose a dynamic {@link Extension} (such as `Evm.cosmos(...)`) on top of this chain. */
  extend<
    ExtraParams extends Record<string, unknown> = {},
    ExtInstance extends Record<string, unknown> = {},
  >(
    extension: Extension<ExtraParams, ExtInstance> &
      (Extract<RequiredKeys<ExtraParams>, Omitted> extends never
        ? unknown
        : { readonly __omittedParameterRequired: Extract<RequiredKeys<ExtraParams>, Omitted> }) &
      (Extract<KnownKeys<ExtInstance>, KnownKeys<ExtraInstance>> extends never
        ? unknown
        : { readonly __duplicateInstanceProperty: Extract<KnownKeys<ExtInstance>, KnownKeys<ExtraInstance>> }),
  ): ChainFactory<
    Params & DistributiveOmit<ExtraParams, Omitted>,
    ExtraInstance & ExtInstance,
    Meta,
    Omitted
  >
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
  Omitted extends string = never,
>(
  baseOptions: DefineOptions<string | undefined, Record<string, unknown>, keyof BaseParameters & string>,
  extensions: readonly Extension<any, any>[],
  meta: Meta,
  defaultImage: string | undefined,
): ChainFactory<Params, ExtraInstance, Meta, Omitted> {
  const omittedKeys = baseOptions.omit ?? []

  const instanceFactory = defineInstance((rawParameters: Params | undefined) => {
    const params = (rawParameters ?? {}) as BaseParameters & {
      image?: string
      binary?: string
      [key: string]: unknown
    }

    for (const key of omittedKeys) {
      if (key in params && params[key] !== undefined) {
        throw new Error(
          `${baseOptions.name}: parameter "${key}" is not supported by this chain.`,
        )
      }
    }

    const host = 'localhost'
    const image = resolveInstanceImage(baseOptions.name, params, defaultImage)
    const binary = typeof params.binary === 'string' ? params.binary : baseOptions.binary

    // 2-layer identity precedence: defaults < user params
    const defaultsState: ChainDefaults = {}
    let genesisCommand: string[] = ['genesis']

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

    const managedConfigTomlKeys = new Map<string, string>([
      ['rpc.laddr', 'rpc'],
      ['p2p.laddr', 'p2p'],
      ['rpc.pprof_laddr', 'pprof'],
      ['rpc.pprof-laddr', 'pprof'],
    ])
    const managedAppTomlKeys = new Map<string, string>([
      ['api.address', 'api'],
      ['grpc.address', 'grpc'],
      ['grpc-web.address', 'grpcWeb'],
    ])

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
    let validatorSetup: ValidatorSetupHook | undefined

    const applyConfig = (spec: ChainConfig) => {
      if (spec.defaults) Object.assign(defaultsState, spec.defaults)
      if (spec.genesisCommand) genesisCommand = [...spec.genesisCommand]
      if (spec.genesis?.beforeGentx) beforeGentx.push(spec.genesis.beforeGentx)
      if (spec.genesis?.afterGentx) afterGentx.push(spec.genesis.afterGentx)
      if (spec.genesis?.finalize) postUserGenesis.push(spec.genesis.finalize)
      if (spec.configToml) configTomlEntries.push({ patch: spec.configToml, optional: false })
      if (spec.optionalConfigToml) configTomlEntries.push({ patch: spec.optionalConfigToml, optional: true })
      if (spec.appToml) appTomlEntries.push({ patch: spec.appToml, optional: false })
      if (spec.optionalAppToml) appTomlEntries.push({ patch: spec.optionalAppToml, optional: true })
      if (spec.startArgs) startArgEntries.push(spec.startArgs)
      if (spec.runtime) runtimeEntries.push(spec.runtime)
      if (spec.readiness) readinessChecks.push(spec.readiness)
      if (spec.validate) validatorsChecks.push(spec.validate)
      if (spec.validators) {
        if (validatorSetup !== undefined && validatorSetup !== spec.validators) {
          throw new Error(
            `Cosmos chain "${baseOptions.name}" cannot register multiple custom validator hooks.`,
          )
        }
        validatorSetup = spec.validators
      }
    }

    applyConfig(baseOptions)

    let finalizedContext: ChainContext | undefined

    const resolveContext = (derivationOverride?: AccountDerivation): ChainContext => {
      const decimals = defaultsState.decimals ?? 6
      const scaled = defaultValidatorAmounts(decimals)
      const chainId = params.chainId ?? defaultsState.chainId ?? 'starskiff-1'
      const denom = params.denom ?? defaultsState.denom ?? 'stake'
      // Split feeDenom defaults stay split when callers customize bond denom;
      // single-denom chains follow params.denom automatically.
      const feeDenom = defaultsState.feeDenom ?? denom
      const prefix = params.prefix ?? defaultsState.prefix ?? 'cosmos'
      const validatorBalance = params.validatorBalance ?? defaultsState.validatorBalance ?? scaled.balance
      const validatorStake = params.validatorStake ?? defaultsState.validatorStake ?? scaled.stake
      const minimumGasPrices = params.minimumGasPrices ?? defaultsState.minimumGasPrices
      const derivation = derivationOverride
        ? Object.freeze(cloneDerivation(derivationOverride))
        : resolveDerivation(defaultsState.derivation, params.derivation, { strict: false })

      return {
        name: baseOptions.name,
        binary,
        image,
        chainId,
        denom,
        feeDenom,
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
      configure: applyConfig,
      addPort(portName, explicitPort, options) {
        if (typeof portName !== 'string' || portName.trim() === '') {
          throw new Error('Cosmos extension port name must be a non-empty string.')
        }
        if (portName === '__proto__') {
          throw new Error('Cosmos extension cannot use "__proto__" as a port name.')
        }
        if (Object.prototype.hasOwnProperty.call(portSpecs, portName)) {
          throw new Error(`Cosmos extension cannot register duplicate port "${portName}".`)
        }
        if (explicitPort !== undefined) assertValidPort(portName, explicitPort)
        assertDistinctPortSpecs({ ...portSpecs, [portName]: explicitPort })
        const configKeys = [...(options?.configTomlKeys ?? [])]
        const appKeys = [...(options?.appTomlKeys ?? [])]
        const validateManagedKeys = (
          fileField: 'configToml' | 'appToml',
          keys: readonly string[],
          managedKeys: ReadonlyMap<string, string>,
        ) => {
          for (const key of keys) {
            if (typeof key !== 'string' || key.trim() === '') {
              throw new Error(
                `Cosmos extension managed ${fileField} key for port "${portName}" must be a non-empty string.`,
              )
            }
            const existingOwner = managedKeys.get(key)
            if (existingOwner !== undefined) {
              throw new Error(
                `Cosmos extension cannot register managed ${fileField} key "${key}" for port "${portName}"; already owned by port "${existingOwner}".`,
              )
            }
          }
        }
        validateManagedKeys('configToml', configKeys, managedConfigTomlKeys)
        validateManagedKeys('appToml', appKeys, managedAppTomlKeys)
        portSpecs[portName] = explicitPort
        livePorts[portName] = explicitPort ?? 0
        for (const key of configKeys) {
          managedConfigTomlKeys.set(key, portName)
        }
        for (const key of appKeys) {
          managedAppTomlKeys.set(key, portName)
        }
        return () => livePorts[portName] ?? 0
      },
      requireUrl,
      context: () => finalizedContext ?? resolveContext(),
      validateStartArgs(check) {
        startArgValidators.push(check)
      },
    }

    const extraDescriptors: PropertyDescriptorMap = Object.create(null)
    for (const ext of extensions) {
      const exposed = ext.setup({ params, plan, host })
      if (exposed && typeof exposed === 'object') {
        for (const key of Reflect.ownKeys(exposed)) {
          if (RESERVED_INSTANCE_KEYS.has(key)) {
            throw new Error(
              `Cosmos extension cannot override reserved instance property "${String(key)}".`,
            )
          }
          if (Object.prototype.hasOwnProperty.call(extraDescriptors, key)) {
            throw new Error(
              `Cosmos extension cannot register duplicate instance property "${String(key)}".`,
            )
          }
          extraDescriptors[key] = Object.getOwnPropertyDescriptor(exposed, key)!
        }
      }
    }

    const userPatch = params.patch
    const userConfigToml = validateUserTomlPatch(
      baseOptions.name,
      'configToml',
      userPatch?.configToml,
      managedConfigTomlKeys,
    )
    const userAppToml = validateUserTomlPatch(
      baseOptions.name,
      'appToml',
      userPatch?.appToml,
      managedAppTomlKeys,
    )

    // User-level patches ALWAYS run after chain/extension hooks, before
    // explicit `genesis.finalize` normalizers (e.g. xrplevm initial_height).
    const userGenesisPatch: GenesisPatch | undefined = userPatch?.genesis
    if (userConfigToml) configTomlEntries.push({ patch: userConfigToml, optional: false })
    if (userAppToml) appTomlEntries.push({ patch: userAppToml, optional: false })

    const derivation = resolveDerivation(defaultsState.derivation, params.derivation)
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

  const factory = ((parameters?: Params, options?: Options) =>
    instanceFactory(parameters as never, options)) as unknown as ChainFactory<Params, ExtraInstance, Meta, Omitted>

  factory.extend = (configOrExtension: ChainConfig | Extension<any, any>) => {
    if (!configOrExtension || typeof configOrExtension !== 'object') {
      throw new Error(
        'ChainFactory.extend() expects a ChainConfig object or Cosmos.extension(...) result.',
      )
    }
    const ext: Extension<any, any> = isExtension(configOrExtension)
      ? configOrExtension
      : { setup({ plan }) { plan.configure(configOrExtension) } }
    return buildChainFactory(baseOptions, [...extensions, ext], meta, defaultImage) as any
  }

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
export function define<
  const DefaultImage extends string | undefined = undefined,
  const Meta extends Record<string, unknown> = {},
  const OmitKeys extends keyof BaseParameters & string = never,
>(
  options: DefineOptions<DefaultImage, SafeFactoryMeta<Meta>, OmitKeys>,
): ChainFactory<
  DistributiveOmit<BaseParameters & DefaultSourceFor<DefaultImage>, OmitKeys>,
  {},
  DefaultImageMeta<DefaultImage> & Meta,
  OmitKeys
> {
  const userMeta = options.meta
  const safeUserMeta = userMeta ? snapshotSafeFactoryMeta(userMeta) : undefined
  const defaultImage = options.defaultImage
  const meta = Object.assign(
    Object.create(null),
    defaultImage !== undefined ? { defaultImage } : undefined,
    safeUserMeta,
  ) as DefaultImageMeta<DefaultImage> & Meta
  return buildChainFactory(
    options as DefineOptions<string | undefined, Record<string, unknown>, keyof BaseParameters & string>,
    [],
    meta,
    defaultImage,
  )
}
