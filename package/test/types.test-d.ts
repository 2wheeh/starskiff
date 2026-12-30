import {
  Cosmos,
  Evm,
  Instance,
  type BinaryInstanceSource,
  type ImageInstanceSource,
  type InstanceSource,
  type OptionalInstanceSource,
} from '../src/index.js'
import type * as RootExports from '../src/index.js'
import { expectTypeOf } from 'vitest'
import { marooFixtures } from './fixtures/maroo/index.js'

// Cosmos.Instance fields should be inferred
const chain = Instance.wasmd({
  chainId: 'test',
  prefix: 'wasm',
  ports: { rpc: 26657 },
  patch: {
    genesis: { app_state: { gov: { params: { voting_period: '5s' } } } },
    configToml: { 'consensus.timeout_commit': '500ms' },
    appToml: { 'api.swagger': true },
  },
})
expectTypeOf(chain.chainId).toBeString()
expectTypeOf(chain.prefix).toBeString()
expectTypeOf(chain.denom).toBeString()
expectTypeOf(chain.feeDenom).toBeString()
expectTypeOf(chain.decimals).toBeNumber()
expectTypeOf(chain.grpcPort).toBeNumber()
expectTypeOf(chain.apiPort).toBeNumber()
expectTypeOf(chain.derivation).toEqualTypeOf<Cosmos.AccountDerivation>()

// Base Instance fields still work
expectTypeOf(chain.host).toBeString()
expectTypeOf(chain.port).toBeNumber()
expectTypeOf(chain.name).toBeString()
expectTypeOf(chain.start).toBeFunction()
expectTypeOf<ReturnType<typeof chain.start>>().toEqualTypeOf<Promise<void>>()
expectTypeOf(chain.stop).toBeFunction()
expectTypeOf(chain[Symbol.asyncDispose]).toBeFunction()

// All built-in chains expose expected endpoints and evmChainId
expectTypeOf(Instance.simd({ chainId: 'test' }).chainId).toBeString()
expectTypeOf(Instance.provenanced().apiUrl).toBeString()
expectTypeOf(Instance.seid().evmUrl).toBeString()
expectTypeOf(Instance.seid().evmChainId).toBeNumber()
expectTypeOf(Instance.thornode().rpcUrl).toBeString()
expectTypeOf(Instance.cronosd({ binary: 'cronosd' }).evmUrl).toBeString()
expectTypeOf(Instance.cronosd({ binary: 'cronosd' }).evmChainId).toBeNumber()
expectTypeOf(Instance.dydxprotocold({ binary: 'dydxprotocold' }).apiUrl).toBeString()
expectTypeOf(Instance.xplad({ ports: { rpc: 26657, evm: 8545 } }).evmChainId).toBeNumber()
expectTypeOf(Instance.mantra().evmChainId).toBeNumber()
expectTypeOf(Instance.evmd().evmChainId).toBeNumber()

const xrplevmChain = Instance.xrplevm({ chainId: 'custom-xrplevm', evmChainId: 1440001 })
expectTypeOf(xrplevmChain.evmChainId).toBeNumber()
// @ts-expect-error xrplevm instance must not widen to Record<string, unknown>.
xrplevmChain.evmChianId

// @ts-expect-error PortSet was removed from package root exports.
type _RemovedPortSet = RootExports.PortSet
// @ts-expect-error findFreePorts was removed from package root exports.
type _RemovedFindFreePorts = typeof RootExports.findFreePorts
// @ts-expect-error hermes moved to the starskiff/hermes subpath export.
type _RemovedHermes = typeof Instance.hermes
// @ts-expect-error EventTypes moved to Instance.Events.
type _RemovedRootEventTypes = RootExports.EventTypes
// @ts-expect-error Instance.InstanceOptions was renamed to Instance.Options.
type _RemovedInstanceOptions = Instance.InstanceOptions
// @ts-expect-error Instance.InstanceStatus was renamed to Instance.Status.
type _RemovedInstanceStatus = Instance.InstanceStatus
// @ts-expect-error Instance.Instance was renamed to Instance.Base.
type _RemovedInstanceBase = Instance.Instance
// @ts-expect-error Instance.EvmPreinstall was unified under Evm.Preinstall.
type _RemovedInstanceEvmPreinstall = Instance.EvmPreinstall
// @ts-expect-error Evm.EvmPreinstall was renamed to Evm.Preinstall.
type _RemovedEvmPreinstall = Evm.EvmPreinstall

// marood disallows direct evmChainId overrides (owned by network preset)
expectTypeOf<'evmChainId' extends keyof Instance.MaroodParameters ? true : false>().toEqualTypeOf<false>()
// cronosd (Evm.ethermint) does not expose cosmos/evm activeStaticPrecompiles
expectTypeOf<'activeStaticPrecompiles' extends keyof Instance.CronosdParameters ? true : false>().toEqualTypeOf<false>()
// thornode narrows unsupported staking/identity parameters while preserving source exclusivity
expectTypeOf<'extraValidators' extends keyof Instance.ThornodeParameters ? true : false>().toEqualTypeOf<false>()
// @ts-expect-error thornode still rejects conflicting runtime sources after distributive Omit.
Instance.thornode({ image: 'a', binary: 'b' })
// Extensions requiring omitted parameters are rejected while optional ones remain allowed.
Instance.thornode.extend(
  // @ts-expect-error thornode omits denom so extensions cannot require it.
  Cosmos.extension<{ denom: string }>(({ params }) => {
    params.denom.toUpperCase()
  }),
)
Instance.thornode.extend(Cosmos.extension<{ denom?: string }>(() => {}))

const privacyZkArtifacts: Instance.MaroodPrivacyZkArtifacts = {
  directory: marooFixtures.directory,
}
const maroodChain = Instance.marood({
  image: 'maroo:local',
  privacyGenesis: marooFixtures.testnetGenesis,
  privacyZkArtifacts,
  ports: { rpc: 26657, evm: 8545 },
})
expectTypeOf(maroodChain.evmUrl).toBeString()
expectTypeOf(maroodChain.evmChainId).toBeNumber()
expectTypeOf<Evm.Preinstall>().toEqualTypeOf<{ name: string; address: string; code: string }>()
expectTypeOf(Instance.marood.preinstalls).toEqualTypeOf<readonly Evm.Preinstall[]>()

// High-level instance sources are mutually exclusive.
const imageSource: ImageInstanceSource = { image: 'registry/chain:v1' }
const binarySource: BinaryInstanceSource = { binary: 'chaind' }
const requiredImageSource: InstanceSource = imageSource
const requiredBinarySource: InstanceSource = binarySource
const inheritedSource: OptionalInstanceSource = {}
expectTypeOf(requiredImageSource.image).toBeString()
expectTypeOf(requiredBinarySource.binary).toBeString()
expectTypeOf(inheritedSource).toMatchTypeOf<OptionalInstanceSource>()

Instance.simd()
Instance.simd({})
Instance.simd({ image: 'registry/simd:v1' })
Instance.simd({ binary: 'simd' })
Instance.wasmd({ image: 'registry/wasmd:v1' })
Instance.gaiad({ binary: 'gaiad' })
Instance.xplad({ image: 'registry/xplad:v1' })
Instance.xrplevm({ binary: 'exrpd' })
Instance.mantra({ image: 'registry/mantra:v1' })
Instance.evmd({ binary: 'evmd' })

// @ts-expect-error A source is required when there is no built-in default.
const missingRequiredSource: InstanceSource = {}
// @ts-expect-error An image and binary cannot select two runtimes at once.
const conflictingSource: InstanceSource = { image: 'registry/chain:v1', binary: 'chaind' }
// @ts-expect-error Default-image wrappers still reject conflicting overrides.
Instance.simd({ image: 'registry/simd:v1', binary: 'simd' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.wasmd({ image: 'registry/wasmd:v1', binary: 'wasmd' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.gaiad({ image: 'registry/gaiad:v1', binary: 'gaiad' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.xplad({ image: 'registry/xplad:v1', binary: 'xplad' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.xrplevm({ image: 'registry/xrplevm:v1', binary: 'exrpd' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.mantra({ image: 'registry/mantra:v1', binary: 'mantrachaind' })
// @ts-expect-error Every shipped default-image wrapper uses the same exclusive source contract.
Instance.evmd({ image: 'registry/evmd:v1', binary: 'evmd' })

Instance.marood({ image: 'registry/marood:v0.12.0', privacyGenesis: marooFixtures.testnetGenesis })
Instance.marood({ binary: 'marood', privacyGenesis: marooFixtures.mainnetGenesis, network: 'mainnet' }, { timeout: 30_000 })
// @ts-expect-error marood has no default source.
Instance.marood()
// @ts-expect-error Other marood parameters do not replace its required source.
Instance.marood({ network: 'testnet' })
// @ts-expect-error marood also rejects conflicting sources.
Instance.marood({ image: 'registry/marood:v1', binary: 'marood', privacyGenesis: marooFixtures.testnetGenesis })
// @ts-expect-error A fresh V4 genesis input is required.
Instance.marood({ image: 'registry/marood:v0.12.0' })

// Custom chains defined with Cosmos.define + Evm.* infer source and instance types automatically
const customWithImage = Cosmos.define({
  name: 'custom-with-image',
  binary: 'customd',
  defaultImage: 'registry/customd:v1',
})
customWithImage()
customWithImage({ image: 'registry/customd:v2' })
customWithImage({ binary: 'customd' })
// @ts-expect-error Conflicting runtime sources are rejected automatically.
customWithImage({ image: 'registry/customd:v1', binary: 'customd' })
expectTypeOf(customWithImage.defaultImage).toEqualTypeOf<'registry/customd:v1'>()

const customNoImage = Cosmos.define({
  name: 'custom-no-image',
  binary: 'customd',
}).extend(Evm.cosmos({ chainId: 4242 }))
expectTypeOf(customNoImage({ binary: 'customd' }).evmUrl).toBeString()
expectTypeOf(customNoImage({ binary: 'customd' }).evmChainId).toBeNumber()
// @ts-expect-error Source is required when defaultImage is omitted.
customNoImage()
// @ts-expect-error Source is still required with other parameters.
customNoImage({ chainId: 'custom-1' })

// Built-in instances can be extended cleanly with a declarative ChainConfig while preserving typed metadata
const projectWasmd = Instance.wasmd.extend({
  genesis: {
    afterGentx: {
      app_state: {
        staking: { params: { max_validators: 10 } },
        gov: { params: { voting_period: '5s' } },
      },
    },
  },
  configToml: { 'consensus.timeout_commit': '200ms' },
})
expectTypeOf(projectWasmd().rpcUrl).toBeString()
expectTypeOf(projectWasmd.defaultImage).toBeString()

// @ts-expect-error Declarative ChainConfig uses top-level genesis/configToml/appToml, not patch.
Instance.wasmd.extend({ patch: { configToml: { 'consensus.timeout_commit': '200ms' } } })

const extendedXpla = Instance.xplad.extend({ defaults: { chainId: 'local_999-1' } })
expectTypeOf(extendedXpla.defaultImage).toBeString()
expectTypeOf(extendedXpla.defaultPrecompiles).toEqualTypeOf<readonly string[]>()

// Nullable chainId callback yields optional evmChainId, not guaranteed number
const nullableEvm = Instance.simd.extend(Evm.endpoint({ chainId: () => undefined }))
expectTypeOf(nullableEvm().evmChainId).toEqualTypeOf<number | undefined>()

// Optional / possibly-undefined chainId properties also yield optional evmChainId
const optionalChainIdOpts: { chainId?: number } = {}
const optionalEvm = Instance.simd.extend(Evm.endpoint(optionalChainIdOpts))
expectTypeOf(optionalEvm().evmChainId).toEqualTypeOf<number | undefined>()

const maybeUndefinedOpts: { chainId: number | undefined } = { chainId: undefined }
const maybeUndefinedEvm = Instance.simd.extend(Evm.endpoint(maybeUndefinedOpts))
expectTypeOf(maybeUndefinedEvm().evmChainId).toEqualTypeOf<number | undefined>()

// Excess / unsupported EVM options are rejected at compile time
// @ts-expect-error Evm.endpoint does not accept defaultChainId.
Evm.endpoint({ chainId: () => undefined, defaultChainId: 37 })
// @ts-expect-error Evm.ethermint does not accept defaultChainId.
Evm.ethermint({ defaultChainId: 37 })
// @ts-expect-error seedDenomMetadata was removed from Evm.cosmos.
Evm.cosmos({ chainId: 42, seedDenomMetadata: false })

// allowChainIdOverride: false narrows evmChainId out of Evm.cosmos parameters
const lockedEvm = Cosmos.define({
  name: 'locked-evm',
  binary: 'lockedd',
  defaultImage: 'registry/lockedd:v1',
}).extend(Evm.cosmos({ chainId: 12, allowChainIdOverride: false }))
expectTypeOf(lockedEvm().evmChainId).toBeNumber()
// @ts-expect-error evmChainId cannot be overridden when allowChainIdOverride is false.
lockedEvm({ evmChainId: 13 })

// define({ omit }) stays omitted after .extend(Evm.cosmos())
const noPortsEvm = Cosmos.define({
  name: 'no-ports-evm',
  binary: 'noportsd',
  defaultImage: 'registry/noportsd:v1',
  omit: ['ports'],
}).extend(Evm.cosmos({ chainId: 99 }))
// @ts-expect-error ports remains omitted after composing Evm.cosmos.
noPortsEvm({ ports: { evm: 8545 } })

// Extensions cannot shadow reserved lifecycle members
// @ts-expect-error Extensions cannot override `start`.
Cosmos.extension(() => ({ async start() {} }))

// Unparameterized void extensions must not widen the instance type
const voidExt = Instance.simd.extend(Cosmos.extension(({ plan }) => { plan.configure({ defaults: {} }) }))
// @ts-expect-error Void extension must not introduce an index signature.
voidExt().nonExistentProp

// Concrete return objects still infer precisely
const typedExt = Instance.simd.extend(Cosmos.extension(() => ({ customProp: 42 })))
expectTypeOf(typedExt().customProp).toBeNumber()
expectTypeOf(typedExt.extend(Cosmos.extension(() => ({ anotherProp: 'ok' })))().anotherProp).toBeString()
// @ts-expect-error Extensions cannot register duplicate instance properties.
typedExt.extend(Cosmos.extension(() => ({ customProp: 99 })))
typedExt.extend(
  // @ts-expect-error ChainConfig overload must not accept extensions carrying setup().
  Object.assign(Cosmos.extension(() => ({ customProp: 99 })), { validate() {} }),
)
// @ts-expect-error evmd already exposes evmPort/evmUrl/evmChainId from Evm.cosmos.
Instance.evmd.extend(Evm.endpoint())

// Explicitly typed string-indexed extensions keep their declared properties
type IndexedMetrics = {
  [key: string]: unknown
  requestCount: number
}
const indexedExt = Instance.simd.extend(
  Cosmos.extension<{}, IndexedMetrics>(() => ({ requestCount: 1 })),
)
expectTypeOf(indexedExt().requestCount).toBeNumber()
// Adding a non-overlapping property after an index-signature extension is allowed.
const indexedPlusOther = indexedExt.extend(Cosmos.extension(() => ({ other: 2 })))
expectTypeOf(indexedPlusOther().other).toBeNumber()
// @ts-expect-error Duplicate explicitly declared property after an index-signature extension is rejected.
indexedExt.extend(Cosmos.extension(() => ({ requestCount: 2 })))
Instance.simd.extend(Cosmos.extension(() => ({ requestCount: 1 }))).extend(
  // @ts-expect-error Adding an index-signature extension that redeclares an earlier property is rejected.
  Cosmos.extension<{}, IndexedMetrics>(() => ({ requestCount: 2 })),
)
Instance.simd.extend(Cosmos.extension(() => ({ 1: 'one' }))).extend(
  // @ts-expect-error Numeric and string equivalent property keys collide at runtime.
  Cosmos.extension(() => ({ '1': 1 })),
)

// Template-literal index signatures exclude non-specific keys symmetrically
type MetricRecord = {
  [key: `metric_${string}`]: number
  metric_x: number
}
const metricExt = Instance.simd.extend(
  Cosmos.extension<{}, MetricRecord>(() => ({ metric_x: 1 })),
)
expectTypeOf(metricExt.extend(Cosmos.extension(() => ({ metric_y: 2 })))().metric_y).toBeNumber()
metricExt.extend(
  // @ts-expect-error Redeclaring explicit key from template-literal indexed extension is rejected.
  Cosmos.extension(() => ({ metric_x: 2 })),
)
Instance.simd.extend(Cosmos.extension(() => ({ metric_x: 1 }))).extend(
  // @ts-expect-error Adding template-literal indexed extension redeclaring an earlier explicit key is rejected.
  Cosmos.extension<{}, MetricRecord>(() => ({ metric_x: 2 })),
)

// Extension with required ExtraInstance must return it
// @ts-expect-error Missing required return value for ExtraInstance.
Cosmos.extension<{}, { customProp: string }>(() => {})

// Dynamic OmitParams was removed from Extension / Cosmos.extension
// @ts-expect-error Cosmos.Extension no longer accepts a 3rd OmitParams type parameter.
type _RemovedExtensionOmitParams = Cosmos.Extension<{}, {}, 'privacyGenesis'>
// @ts-expect-error Cosmos.extension no longer accepts a 3rd OmitParams type parameter.
Cosmos.extension<{}, {}, 'privacyGenesis'>(() => {})

const extendedMaroodWithExt = Instance.marood.extend(Cosmos.extension(() => {}))
extendedMaroodWithExt({ image: 'maroo:local', privacyGenesis: marooFixtures.testnetGenesis })
// @ts-expect-error Extending marood still requires a runtime source.
extendedMaroodWithExt({ privacyGenesis: marooFixtures.testnetGenesis })
// @ts-expect-error Extending marood still requires privacyGenesis.
extendedMaroodWithExt({ image: 'maroo:local' })
// @ts-expect-error Extending marood still requires parameters.
extendedMaroodWithExt()

// define({ meta }) preserves typed metadata across .extend()
const withStaticMeta = Cosmos.define({
  name: 'meta-typed',
  binary: 'metad',
  defaultImage: 'registry/metad:v1',
  meta: { tag: 'v1' },
}).extend({ defaults: { chainId: 'meta-1' } })
expectTypeOf(withStaticMeta.tag).toEqualTypeOf<'v1'>()
expectTypeOf(withStaticMeta().rpcUrl).toBeString()

// define({ meta }) rejects reserved factory and intrinsic Function keys
Cosmos.define({
  name: 'bad-meta-extend',
  binary: 'metad',
  // @ts-expect-error Cannot shadow reserved `extend` factory method.
  meta: { extend: 'nope' },
})
Cosmos.define({
  name: 'bad-meta-name',
  binary: 'metad',
  // @ts-expect-error Cannot shadow read-only Function `name` property.
  meta: { name: 'nope' },
})
Cosmos.define({
  name: 'bad-meta-default-image',
  binary: 'metad',
  // @ts-expect-error Cannot shadow reserved `defaultImage` factory property.
  meta: { defaultImage: 'nope' },
})
Cosmos.define({
  name: 'bad-meta-default-image-with-default',
  binary: 'metad',
  defaultImage: 'registry/metad:v1',
  // @ts-expect-error Cannot shadow reserved `defaultImage` factory property even when defaultImage is set.
  meta: { defaultImage: 'nope' },
})

// Low-level Instance.define still preserves extras and strict positional arguments
const plain = Instance.define(() => ({
  name: 'plain',
  host: 'localhost',
  port: 3000,
  async start() {},
  async stop() {},
}))()
expectTypeOf(plain.host).toBeString()
expectTypeOf(plain.start).toBeFunction()

const managedFieldsWin = Instance.define(() => ({
  name: 'managed-fields-win',
  host: 'localhost',
  port: 3000,
  status: 'definition-status' as const,
  async start() {},
  async stop() {},
}))()
expectTypeOf(managedFieldsWin.status).toEqualTypeOf<Instance.Status>()
expectTypeOf(plain).toMatchTypeOf<Instance.Base>()
expectTypeOf<Instance.Base['status']>().toEqualTypeOf<Instance.Status>()
expectTypeOf<Instance.Options>().toEqualTypeOf<{ messageBuffer?: number; timeout?: number }>()
expectTypeOf<keyof Instance.Events>().toEqualTypeOf<'exit' | 'listening' | 'message' | 'stderr' | 'stdout'>()

const optionShapedFactory = Instance.define((parameters?: { timeout?: number }) => ({
  name: 'option-shaped-parameters',
  host: 'localhost',
  port: parameters?.timeout ?? 3000,
  async start() {},
  async stop() {},
}))
expectTypeOf(optionShapedFactory({ timeout: 4000 }).port).toBeNumber()
expectTypeOf(optionShapedFactory(undefined, { timeout: 1000 }).port).toBeNumber()

const parameterlessFactory = Instance.define(() => ({
  name: 'parameterless',
  host: 'localhost',
  port: 3000,
  async start() {},
  async stop() {},
}))
expectTypeOf(parameterlessFactory(undefined, { messageBuffer: 1 }).port).toBeNumber()
// @ts-expect-error Parameterless definitions receive lifecycle options in the second argument.
parameterlessFactory({ timeout: 1000 })

const requiredFactory = Instance.define((parameters: { port: number }) => ({
  name: 'required-parameters',
  host: 'localhost',
  port: parameters.port,
  async start() {},
  async stop() {},
}))
// @ts-expect-error Required definition parameters cannot be omitted.
requiredFactory()
