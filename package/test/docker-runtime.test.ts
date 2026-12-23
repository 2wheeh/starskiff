import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, it, expect } from 'vitest'
import { marooFixtures } from './fixtures/maroo/index.js'
import { resolveInstanceImage, runArgs, startArgs } from '../src/runtime/docker.js'
import { resolveMaroodPrivacyZkRuntime } from '../src/instances/marood.js'
import { applyRuntimeEnvironment } from '../src/runtime/types.js'
import { Cosmos, Evm, Instance } from '../src/index.js'

describe('resolveInstanceImage (default artifact policy)', () => {
  it('returns the default image when neither image nor binary is passed', () => {
    expect(resolveInstanceImage('x', {}, 'default/img:1')).toBe('default/img:1')
  })

  it('returns an explicitly passed image', () => {
    expect(resolveInstanceImage('x', { image: 'my/img:2' }, 'default/img:1')).toBe('my/img:2')
  })

  it('opts out of docker (returns undefined) when binary is passed', () => {
    expect(resolveInstanceImage('x', { binary: 'wasmd' }, 'default/img:1')).toBeUndefined()
  })

  it('throws when both image and binary are passed (mutually exclusive)', () => {
    expect(() => resolveInstanceImage('x', { image: 'a', binary: 'b' }, 'd')).toThrow(/not both/)
  })

  it('rejects an empty or explicitly-undefined image instead of silently falling through', () => {
    expect(() => resolveInstanceImage('x', { image: '' }, 'd')).toThrow(/non-empty/)
    expect(() => resolveInstanceImage('x', { image: undefined }, 'd')).toThrow(/non-empty/)
  })

  it('rejects an empty or explicitly-undefined binary instead of silently opting out', () => {
    expect(() => resolveInstanceImage('x', { binary: '' }, 'd')).toThrow(/non-empty/)
    expect(() => resolveInstanceImage('x', { binary: undefined }, 'd')).toThrow(/non-empty/)
    expect(() => resolveInstanceImage('marood', { binary: undefined })).toThrow(/non-empty/)
  })

  it('requires injection when the instance has no default image', () => {
    expect(() => resolveInstanceImage('marood', {})).toThrow(/marood has no default image/)
    expect(resolveInstanceImage('marood', { binary: 'marood' })).toBeUndefined()
    expect(resolveInstanceImage('marood', { image: 'my/marood:private' })).toBe('my/marood:private')
  })
})

describe('injection-required instances', () => {
  it('requires explicit sources for Cronos and dYdX, including JavaScript callers', () => {
    // @ts-expect-error A source is required.
    expect(() => Instance.cronosd()).toThrow(/cronosd has no default image/)
    // @ts-expect-error A source is required.
    expect(() => Instance.dydxprotocold({})).toThrow(/dydxprotocold has no default image/)
    expect(() => Instance.cronosd({ image: 'cronos:local', binary: 'cronosd' } as never)).toThrow(/not both/)
    expect(() => Instance.dydxprotocold({ binary: '' })).toThrow(/non-empty/)
  })

  it('rejects Sei IDs that load public-network genesis', () => {
    for (const chainId of ['pacific-1', 'atlantic-2', 'arctic-1']) {
      expect(() => Instance.seid({ chainId })).toThrow(/embedded|embeds/)
    }
  })

  it('rejects extra validators for THORChain custom registration', () => {
    // @ts-expect-error THORChain does not use staking gentxs.
    expect(() => Instance.thornode({ extraValidators: 1 })).toThrow(/extraValidators/)
  })

  it('marood throws without an injected image or binary', () => {
    // @ts-expect-error Runtime validation remains for JavaScript callers.
    expect(() => Instance.marood()).toThrow(/no default image/)
    // @ts-expect-error Network options do not replace the required runtime source.
    expect(() => Instance.marood({ network: 'mainnet' })).toThrow(/no default image/)
  })

  it('an explicitly-undefined binary does not bypass required injection', () => {
    // @ts-expect-error Runtime validation remains for JavaScript callers.
    expect(() => Instance.marood({ binary: undefined })).toThrow(/non-empty/)
  })

  it('marood requires a Privacy V4 input as well as a source', () => {
    // @ts-expect-error Runtime validation remains for JavaScript callers.
    expect(() => Instance.marood({ image: 'my/marood:private' })).toThrow(/privacyGenesis.*absolute host path/)
  })

  it('marood constructs with an injected source and splits bond/fee denoms cleanly', () => {
    const testnet = Instance.marood({ binary: 'marood', privacyGenesis: marooFixtures.testnetGenesis })
    expect(testnet.name).toBe('marood')
    expect(testnet.denom).toBe('atmaroo')
    expect(testnet.feeDenom).toBe('atokrw')
    expect(testnet.evmChainId).toBe(450815)

    const mainnet = Instance.marood({
      image: 'my/marood:private',
      network: 'mainnet',
      privacyGenesis: marooFixtures.mainnetGenesis,
    })
    expect(mainnet.denom).toBe('amaroo')
    expect(mainnet.feeDenom).toBe('aokrw')
    expect(mainnet.evmChainId).toBe(815)
  })
})

describe('xrplevm chain identity', () => {
  it('preserves the mainnet-style Cosmos chain ID inference by default', () => {
    expect(Instance.xrplevm().evmChainId).toBe(1440000)
    expect(Instance.xrplevm({ chainId: 'xrplevm_1440002-1' }).evmChainId).toBe(1440002)
  })

  it('allows the EVM chain ID to be set independently of the Cosmos chain ID', () => {
    const instance = Instance.xrplevm({
      chainId: 'custom-xrplevm-local',
      evmChainId: 1440001,
    })

    expect(instance.chainId).toBe('custom-xrplevm-local')
    expect(instance.evmChainId).toBe(1440001)
  })

  it.each([null as unknown as number, 0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid evmChainId=%s',
    (evmChainId) => {
      expect(() => Instance.xrplevm({ evmChainId })).toThrow(
        'evmChainId must be a positive safe integer',
      )
    },
  )
})

describe('Evm.cosmos chain identity', () => {
  it.each([0, -1, 1.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid evmChainId=%s at the shared Evm.cosmos layer',
    (evmChainId) => {
      const chain = Cosmos.define({
        binary: 'custom-evmd',
        name: 'custom-evmd',
        defaultImage: 'registry/custom-evmd:v1',
      }).extend(Evm.cosmos({ chainId: evmChainId }))

      expect(() => chain()).toThrow('evmChainId must be a positive safe integer')
    },
  )

  it('applies the shared validation to wrapper-provided overrides', () => {
    expect(() => Instance.mantra({ evmChainId: Number.NaN })).toThrow(
      'evmChainId must be a positive safe integer',
    )
  })

  it.each([
    ['--evm.evm-chain-id', '2'],
    ['--evm.evm-chain-id=2'],
  ])('rejects a duplicate raw EVM chain ID flag: %j', (...startArgs) => {
    const chain = Cosmos.define({
      binary: 'custom-evmd',
      name: 'custom-evmd',
      defaultImage: 'registry/custom-evmd:v1',
      startArgs,
    }).extend(Evm.cosmos({ chainId: 1 }))

    expect(() => chain()).toThrow('evmChainId cannot be combined with --evm.evm-chain-id')
  })

  it('preserves raw flag compatibility when evmChainId is omitted', () => {
    const chain = Cosmos.define({
      binary: 'custom-evmd',
      name: 'custom-evmd',
      defaultImage: 'registry/custom-evmd:v1',
      startArgs: ['--evm.evm-chain-id=2'],
    }).extend(Evm.cosmos())

    expect(() => chain()).not.toThrow()
  })

  it.each([
    ['xplad', Instance.xplad, 37, ['--evm.evm-chain-id=2']],
    ['xplad', Instance.xplad, 37, ['--evm.evm-chain-id', '2']],
    ['evmd', Instance.evmd, 262144, ['--evm.evm-chain-id=2']],
    ['evmd', Instance.evmd, 262144, ['--evm.evm-chain-id', '2']],
  ] as const)(
    'rejects raw --evm.evm-chain-id on %s when defaultChainId (%i) is configured: %j',
    (_label, factory, defaultId, startArgs) => {
      const extended = factory.extend(Cosmos.extension({ startArgs: [...startArgs] }))
      expect(() => extended()).toThrow(
        `--evm.evm-chain-id cannot be passed in startArgs when defaultChainId (${defaultId}) is configured`,
      )
    },
  )

  it('allows explicit evmChainId overrides on defaultChainId chains', () => {
    const instance = Instance.xplad({ evmChainId: 2 })
    expect(instance.evmChainId).toBe(2)
  })

  it.each([
    ['--evm.evm-chain-id=2'],
    ['--evm.evm-chain-id', '2'],
  ])(
    'rejects raw --evm.evm-chain-id when defaultChainId is set and overrides are disabled: %j',
    (...startArgs) => {
      const chain = Cosmos.define({
        binary: 'custom-evmd',
        name: 'custom-evmd',
        defaultImage: 'registry/custom-evmd:v1',
        startArgs,
      }).extend(Evm.cosmos({ defaultChainId: 42, allowChainIdOverride: false }))

      expect(() => chain()).toThrow(/EVM chain ID overrides are disabled/)
    },
  )
})

describe('cronosd chain identity', () => {
  it('derives evmChainId from default and custom Ethermint chainIds', () => {
    expect(Instance.cronosd({ binary: 'cronosd' }).evmChainId).toBe(25)
    expect(Instance.cronosd({ binary: 'cronosd', chainId: 'cronostestnet_338-3' }).evmChainId).toBe(338)
  })

  it('enforces the 48-character Ethermint chainId length limit', () => {
    const maxLenId = `${'a'.repeat(43)}_25-1`
    expect(maxLenId).toHaveLength(48)
    expect(Instance.cronosd({ binary: 'cronosd', chainId: maxLenId }).evmChainId).toBe(25)

    const tooLongId = `${'a'.repeat(44)}_25-1`
    expect(tooLongId).toHaveLength(49)
    expect(() => Instance.cronosd({ binary: 'cronosd', chainId: tooLongId })).toThrow(
      /at most 48 characters/,
    )
  })

  it('rejects malformed Ethermint chainIds', () => {
    expect(() => Instance.cronosd({ binary: 'cronosd', chainId: 'not-valid' })).toThrow(
      /invalid Ethermint chainId/,
    )
  })

  it('rejects derived EVM chain IDs exceeding Number.MAX_SAFE_INTEGER', () => {
    expect(() =>
      Instance.cronosd({ binary: 'cronosd', chainId: 'cronos_9007199254740992-1' }),
    ).toThrow(/exceeds Number\.MAX_SAFE_INTEGER/)
  })
})

describe('container-first default images', () => {
  it('simd uses the official simapp image (minor-line pin)', () => {
    expect(Instance.simd.defaultImage).toBe('ghcr.io/cosmos/simapp:v0.55')
  })

  it('gaiad pins the official gaia image at the live mainnet version', () => {
    expect(Instance.gaiad.defaultImage).toMatch(/^ghcr\.io\/cosmos\/gaia:v/)
  })

  it('wasmd pins an exact CosmWasm release tag', () => {
    expect(Instance.wasmd.defaultImage).toBe('cosmwasm/wasmd:v0.80.0')
  })

  it('xplad pins the official XPLA v1.16.0 image', () => {
    expect(Instance.xplad.defaultImage).toBe('ghcr.io/xpladev/xpla:v1.16.0')
  })

  it('evmd pins the image starskiff publishes', () => {
    expect(Instance.evmd.defaultImage).toMatch(/^ghcr\.io\/2wheeh\/starskiff\/evmd[:@]/)
  })
})

const artifactDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-zk-test-'))
afterAll(() => fs.rmSync(artifactDirectory, { recursive: true, force: true }))

describe('marood Privacy ZK artifacts', () => {
  it('gives explicit environment values precedence in both runtimes', () => {
    const runtime = {
      environment: { OVERLAPPING_VALUE: 'explicit' },
      unsetEnvironment: ['OVERLAPPING_VALUE'],
    }
    const environment = applyRuntimeEnvironment(
      { OVERLAPPING_VALUE: 'parent' },
      runtime,
    )
    expect(environment.OVERLAPPING_VALUE).toBe('explicit')

    const args = runArgs(
      { image: 'maroo:local', homeDir: '/tmp/chain', runtime },
      'marood',
      ['init', 'validator'],
    )
    expect(args.lastIndexOf('OVERLAPPING_VALUE=explicit')).toBeGreaterThan(
      args.lastIndexOf('OVERLAPPING_VALUE='),
    )
  })

  it('maps audit-field artifacts for every Docker invocation', () => {
    const runtime = resolveMaroodPrivacyZkRuntime(
      { directory: artifactDirectory },
      true,
    )

    expect(runtime).toEqual({
      environment: {
        CLAIRVEIL_PRIVACY_ZK_ARTIFACT_DIR: '/starskiff/privacy-zk-artifacts',
        CLAIRVEIL_PRIVACY_ZK_PREFLIGHT_MODE: 'strict',
        CLAIRVEIL_PRIVACY_ZK_RUNTIME_ENVIRONMENT: 'development',
      },
      unsetEnvironment: ['MAROO_PRIVACY_GENESIS'],
      mounts: [{
        source: artifactDirectory,
        target: '/starskiff/privacy-zk-artifacts',
        readOnly: true,
      }],
    })

    const options = { image: 'maroo:local', homeDir: '/tmp/chain', runtime }
    for (const args of [
      runArgs(options, 'marood', ['init', 'validator']),
      startArgs(options, 'marood', ['start'], { name: 'marood-test', ports: [] }),
    ]) {
      expect(args).toContain(`${artifactDirectory}:/starskiff/privacy-zk-artifacts:ro`)
      expect(args).toContain('CLAIRVEIL_PRIVACY_ZK_ARTIFACT_DIR=/starskiff/privacy-zk-artifacts')
      expect(args).toContain('CLAIRVEIL_PRIVACY_ZK_PREFLIGHT_MODE=strict')
      expect(args).toContain('CLAIRVEIL_PRIVACY_ZK_RUNTIME_ENVIRONMENT=development')
      expect(args).toContain('MAROO_PRIVACY_GENESIS=')
    }
  })

  it('maps the same bundle to a local binary without a container mount', () => {
    const runtime = resolveMaroodPrivacyZkRuntime({ directory: artifactDirectory }, false)
    const environment = applyRuntimeEnvironment({
      KEEP_ME: 'yes', MAROO_PRIVACY_GENESIS: '/unrelated/privacy.json',
    }, runtime)
    expect(environment.KEEP_ME).toBe('yes')
    expect(environment.MAROO_PRIVACY_GENESIS).toBeUndefined()
    expect(environment.CLAIRVEIL_PRIVACY_ZK_ARTIFACT_DIR).toBe(artifactDirectory)
    expect(environment.CLAIRVEIL_PRIVACY_ZK_RUNTIME_ENVIRONMENT).toBe('development')
    expect(runtime?.mounts).toBeUndefined()
  })

  it('ignores inherited genesis files when artifacts are embedded in the image', () => {
    const runtime = resolveMaroodPrivacyZkRuntime(undefined, true)
    const args = runArgs({ image: 'maroo:v0.12.0', homeDir: '/tmp/chain', runtime }, 'marood', ['init', 'validator'])
    expect(args).toContain('MAROO_PRIVACY_GENESIS=')
    expect(runtime.environment).toBeUndefined()
    expect(runtime.mounts).toBeUndefined()
  })

  it('validates only that the host input is an absolute existing directory', () => {
    expect(() => Instance.marood({
      image: 'maroo:local',
      privacyGenesis: marooFixtures.testnetGenesis,
      privacyZkArtifacts: { directory: 'relative/artifacts' },
    })).toThrow(/absolute host path/)

    expect(() => Instance.marood({
      binary: 'marood',
      privacyGenesis: marooFixtures.testnetGenesis,
      privacyZkArtifacts: { directory: path.join(artifactDirectory, 'missing') },
    })).toThrow(/not an existing directory/)

    expect(() => Instance.marood({
      image: 'maroo:local',
      privacyGenesis: marooFixtures.testnetGenesis,
      privacyZkArtifacts: { directory: artifactDirectory },
    })).not.toThrow()
  })
})
