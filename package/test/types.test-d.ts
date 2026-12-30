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

// marood disallows direct evmChainId overrides (owned by network preset)
expectTypeOf<'evmChainId' extends keyof Instance.MaroodParameters ? true : false>().toEqualTypeOf<false>()
// cronosd (Evm.ethermint) does not expose cosmos/evm activeStaticPrecompiles
expectTypeOf<'activeStaticPrecompiles' extends keyof Instance.CronosdParameters ? true : false>().toEqualTypeOf<false>()
// thornode narrows unsupported staking/identity parameters while preserving source exclusivity
expectTypeOf<'extraValidators' extends keyof Instance.ThornodeParameters ? true : false>().toEqualTypeOf<false>()
// @ts-expect-error thornode still rejects conflicting runtime sources after distributive Omit.
Instance.thornode({ image: 'a', binary: 'b' })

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

// Built-in instances can be extended cleanly while preserving typed metadata
const projectWasmd = Instance.wasmd.extend(
  Cosmos.extension({
    genesis: {
      afterGentx: {
        app_state: {
          staking: { params: { max_validators: 10 } },
          gov: { params: { voting_period: '5s' } },
        },
      },
    },
    configToml: { 'consensus.timeout_commit': '200ms' },
  }),
)
expectTypeOf(projectWasmd().rpcUrl).toBeString()
expectTypeOf(projectWasmd.defaultImage).toBeString()

// @ts-expect-error DeclarativeExtension uses top-level genesis/configToml/appToml, not patch.
Cosmos.extension({ patch: { configToml: { 'consensus.timeout_commit': '200ms' } } })

const extendedXpla = Instance.xplad.extend(
  Cosmos.extension({ defaults: { chainId: 'local_999-1' } }),
)
expectTypeOf(extendedXpla.defaultImage).toBeString()
expectTypeOf(extendedXpla.defaultPrecompiles).toEqualTypeOf<readonly string[]>()

// Nullable chainId callback yields optional evmChainId, not guaranteed number
const nullableEvm = Instance.simd.extend(Evm.endpoint({ chainId: () => undefined }))
expectTypeOf(nullableEvm().evmChainId).toEqualTypeOf<number | undefined>()

// Extensions cannot shadow reserved lifecycle members
// @ts-expect-error Extensions cannot override `start`.
Cosmos.extension(() => ({ async start() {} }))

// Unparameterized void extensions must not widen the instance type
const voidExt = Instance.simd.extend(Cosmos.extension(({ plan }) => { plan.defaults({}) }))
// @ts-expect-error Void extension must not introduce an index signature.
voidExt().nonExistentProp

// Concrete return objects still infer precisely
const typedExt = Instance.simd.extend(Cosmos.extension(() => ({ customProp: 42 })))
expectTypeOf(typedExt().customProp).toBeNumber()

// Explicitly typed string-indexed extensions keep their declared properties
type IndexedMetrics = {
  [key: string]: unknown
  requestCount: number
}
const indexedExt = Instance.simd.extend(
  Cosmos.extension<{}, IndexedMetrics>(() => ({ requestCount: 1 })),
)
expectTypeOf(indexedExt().requestCount).toBeNumber()

// Extension with required ExtraInstance must return it
// @ts-expect-error Missing required return value for ExtraInstance.
Cosmos.extension<{}, { customProp: string }>(() => {})

// withMeta overwrites colliding keys cleanly instead of collapsing to never
const overwrittenMeta = Instance.simd.withMeta({ tag: 'old' }).withMeta({ tag: 'new' })
expectTypeOf(overwrittenMeta.tag).toEqualTypeOf<'new'>()
expectTypeOf(overwrittenMeta().rpcUrl).toBeString()

// withMeta rejects reserved factory and intrinsic Function keys
// @ts-expect-error Cannot shadow reserved `extend` factory method.
Instance.simd.withMeta({ extend: 'nope' })
// @ts-expect-error Cannot shadow read-only Function `name` property.
Instance.simd.withMeta({ name: 'nope' })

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
expectTypeOf(managedFieldsWin.status).toEqualTypeOf<Instance.InstanceStatus>()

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
