import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parse } from 'smol-toml'
import { Cosmos, Evm, Instance } from '../src/index.js'
import { applyGenesisPatch, defaultValidatorAmounts, patchDenom } from '../src/cosmos/genesis.js'
import { marooFixtures } from './fixtures/maroo/index.js'

describe('cosmos genesis & decimals helpers', () => {
  it('scales default validator balance and stake cleanly for 6, 9, and 18 decimals', () => {
    expect(defaultValidatorAmounts(6)).toEqual({
      balance: '100000000000',
      stake: '10000000000',
    })
    expect(defaultValidatorAmounts(9)).toEqual({
      balance: '100000000000000',
      stake: '10000000000000',
    })
    expect(defaultValidatorAmounts(18)).toEqual({
      balance: '100000000000000000000000',
      stake: '10000000000000000000000',
    })
  })

  it('patches split bond/fee denoms including expedited_min_deposit and SDK v0.55+ key_rotation_fee', () => {
    const genesis: Cosmos.Genesis = {
      app_state: {
        staking: {
          params: {
            bond_denom: 'stake',
            key_rotation_fee: { denom: 'stake', amount: '1000000' },
          },
        },
        mint: { params: { mint_denom: 'stake' } },
        crisis: { constant_fee: { denom: 'stake' } },
        gov: {
          params: {
            min_deposit: [{ denom: 'stake', amount: '100' }],
            expedited_min_deposit: [{ denom: 'stake', amount: '500' }],
          },
        },
      },
    }

    patchDenom(genesis, 'atmaroo', 'atokrw')
    expect(genesis.app_state.staking?.params?.bond_denom).toBe('atmaroo')
    expect(genesis.app_state.staking?.params?.key_rotation_fee?.denom).toBe('atmaroo')
    expect(genesis.app_state.mint?.params?.mint_denom).toBe('atmaroo')
    expect(genesis.app_state.crisis?.constant_fee?.denom).toBe('atokrw')
    expect(genesis.app_state.gov?.params?.min_deposit?.[0].denom).toBe('atokrw')
    expect(genesis.app_state.gov?.params?.expedited_min_deposit?.[0].denom).toBe('atokrw')

    const legacy: Cosmos.Genesis = {
      app_state: {
        staking: { params: { bond_denom: 'stake' } },
      },
    }
    patchDenom(legacy, 'atest', 'atest')
    expect(legacy.app_state.staking?.params?.bond_denom).toBe('atest')
    expect(legacy.app_state.staking?.params?.key_rotation_fee).toBeUndefined()
  })

  it('patches both legacy deposit_params and modern params min_deposit when both are present', () => {
    const genesis: Cosmos.Genesis = {
      app_state: {
        gov: {
          deposit_params: {
            min_deposit: [{ denom: 'stake', amount: '100' }],
          },
          params: {
            min_deposit: [{ denom: 'stake', amount: '100' }],
            expedited_min_deposit: [{ denom: 'stake', amount: '500' }],
          },
        },
      },
    }

    patchDenom(genesis, 'atmaroo', 'atokrw')
    expect(genesis.app_state.gov?.deposit_params?.min_deposit?.[0].denom).toBe('atokrw')
    expect(genesis.app_state.gov?.params?.min_deposit?.[0].denom).toBe('atokrw')
    expect(genesis.app_state.gov?.params?.expedited_min_deposit?.[0].denom).toBe('atokrw')
  })

  it('applies declarative object patches (deep-merging objects, replacing arrays) and void/returning callbacks', () => {
    const genesis: Cosmos.Genesis = {
      initial_height: '1',
      app_state: {
        gov: {
          params: {
            voting_period: '172800s',
            min_deposit: [{ denom: 'stake', amount: '10' }],
          },
        },
      },
    }

    const merged = applyGenesisPatch(genesis, {
      initial_height: '5',
      app_state: {
        gov: {
          params: {
            voting_period: '5s',
            min_deposit: [{ denom: 'uatom', amount: '1' }],
          },
        },
      },
    })
    expect(merged.initial_height).toBe('5')
    expect(merged.app_state.gov?.params?.voting_period).toBe('5s')
    expect(merged.app_state.gov?.params?.min_deposit).toEqual([{ denom: 'uatom', amount: '1' }])

    // Void mutating callback keeps the mutated genesis instead of returning undefined.
    const mutated = applyGenesisPatch(merged, (g) => {
      g.app_state.gov!.params!.voting_period = '2s'
    })
    expect(mutated.app_state.gov?.params?.voting_period).toBe('2s')

    // Returning a replacement object substitutes genesis cleanly.
    const replaced = applyGenesisPatch(mutated, (g) => ({
      ...g,
      initial_height: '10',
    }))
    expect(replaced.initial_height).toBe('10')
  })
})

/**
 * End-to-end unit test of `Cosmos.define(...).extend(Evm.cosmos(...))` using a
 * tiny fake chain binary script: exercises the real bootstrap seam (auto port
 * allocation, init, beforeGentx, collect-gentxs, afterGentx + user patch order,
 * typed TOML patching, EVM readiness check, live URL getters, and port release)
 * with zero Docker or Go binary dependencies.
 */
describe('Cosmos.define + Evm.cosmos bootstrap integration (fake binary)', () => {
  const tempDirs: string[] = []
  afterEach(() => {
    for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  })

  function createFakeChainBinary(
    stateOutPath: string,
    initialGenesis?: Record<string, unknown>,
  ): string {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-fake-bin-'))
    tempDirs.push(dir)
    const scriptPath = path.join(dir, 'fakechaind')
    const genesisJson = JSON.stringify(
      initialGenesis ?? {
        initial_height: 1,
        app_state: {
          staking: { params: { bond_denom: 'stake' } },
          gov: {
            params: { voting_period: '172800s', min_deposit: [{ denom: 'stake', amount: '10' }] },
          },
          bank: { denom_metadata: [] },
          evm: { params: { evm_denom: 'aatom', active_static_precompiles: [] } },
        },
      },
      null,
      2,
    )
    const script = `#!/usr/bin/env node
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const args = process.argv.slice(2);
const homeIdx = args.indexOf('--home');
const homeDir = homeIdx >= 0 ? args[homeIdx + 1] : process.cwd();
const configDir = path.join(homeDir, 'config');
const cmd = args[0];

if (cmd === 'init') {
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(path.join(configDir, 'genesis.json'), ${JSON.stringify(genesisJson)});
  fs.writeFileSync(path.join(configDir, 'config.toml'), [
    '[rpc]',
    'laddr = "tcp://127.0.0.1:26657"',
    'pprof_laddr = "localhost:6060"',
    '[p2p]',
    'laddr = "tcp://0.0.0.0:26656"',
    '[consensus]',
    'timeout_commit = "5s"',
  ].join('\\n') + '\\n');
  fs.writeFileSync(path.join(configDir, 'app.toml'), [
    'minimum-gas-prices = ""',
    '[api]',
    'enable = false',
    'address = "tcp://localhost:1317"',
    'swagger = false',
    '[grpc]',
    'address = "localhost:9090"',
    '[json-rpc]',
    'enable = false',
    'address = "127.0.0.1:8545"',
    'api = ["eth", "net"]',
  ].join('\\n') + '\\n');
  process.exit(0);
}

if (cmd === 'genesis' && args[1] === 'collect-gentxs') {
  // Simulate Cosmos SDK re-marshaling top-level initial_height back to a number
  const genesisPath = path.join(configDir, 'genesis.json');
  const doc = JSON.parse(fs.readFileSync(genesisPath, 'utf8'));
  doc.initial_height = 1;
  doc.collected = true;
  fs.writeFileSync(genesisPath, JSON.stringify(doc, null, 2));
  process.exit(0);
}

if (cmd === 'start') {
  const genesis = JSON.parse(fs.readFileSync(path.join(configDir, 'genesis.json'), 'utf8'));
  const configToml = fs.readFileSync(path.join(configDir, 'config.toml'), 'utf8');
  const appToml = fs.readFileSync(path.join(configDir, 'app.toml'), 'utf8');
  fs.writeFileSync(${JSON.stringify(stateOutPath)}, JSON.stringify({
    args,
    genesis,
    configToml,
    appToml,
    env: { MAROO_PRIVACY_GENESIS: process.env.MAROO_PRIVACY_GENESIS ?? null },
  }, null, 2));

  const rpcPort = Number(configToml.match(/\\[rpc\\][\\s\\S]*?laddr = "tcp:\\/\\/0\\.0\\.0\\.0:(\\d+)"/)[1]);
  const evmMatch = appToml.match(/\\[json-rpc\\][\\s\\S]*?address = "0\\.0\\.0\\.0:(\\d+)"/);
  const evmPort = evmMatch ? Number(evmMatch[1]) : undefined;

  const rpcServer = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ result: { sync_info: { latest_block_height: '1' } } }));
  });
  const evmServer = evmPort
    ? http.createServer((_req, res) => {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result: '0x1' }));
      })
    : undefined;

  rpcServer.listen(rpcPort, '127.0.0.1');
  if (evmServer && evmPort) evmServer.listen(evmPort, '127.0.0.1');

  const shutdown = () => {
    rpcServer.close(() => {
      if (evmServer) evmServer.close(() => process.exit(0));
      else process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
  return;
}

process.exit(0);
`
    fs.writeFileSync(scriptPath, script, { mode: 0o755 })
    return scriptPath
  }

  it('auto-allocates ports, runs patches in order, applies typed TOML, and cleans up on stop', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-out-'))
    tempDirs.push(outDir)
    const stateOutPath = path.join(outDir, 'captured.json')
    const fakeBinary = createFakeChainBinary(stateOutPath)

    const fakeEvmChain = Cosmos.define({
      name: 'fakechain',
      binary: fakeBinary,
      defaults: {
        chainId: 'fake_777-1',
        denom: 'afake',
        prefix: 'fake',
        decimals: 18,
      },
      genesis: {
        afterGentx(genesis) {
          genesis.initial_height = String(genesis.initial_height ?? '1')
        },
      },
    }).extend(
      Evm.cosmos({
        chainId: 777,
        precompiles: ['0x0000000000000000000000000000000000000804'],
      }),
    )

    const instance = fakeEvmChain({
      binary: fakeBinary,
      patch: {
        genesis: {
          app_state: {
            gov: { params: { voting_period: '3s' } },
          },
        },
        configToml: { 'consensus.timeout_commit': '250ms' },
        appToml: {
          'api.swagger': true,
          'json-rpc.api': ['eth', 'net', 'web3', 'debug'],
        },
      },
    })

    // Before start(), omitted ports are 0 and URL getters throw an actionable error.
    expect(instance.port).toBe(0)
    expect(instance.evmPort).toBe(0)
    expect(() => instance.rpcUrl).toThrow(/await instance\.start\(\)/)
    expect(() => instance.evmUrl).toThrow(/await instance\.start\(\)/)

    await instance.start()
    try {
      expect(instance.port).toBeGreaterThan(0)
      expect(instance.grpcPort).toBeGreaterThan(0)
      expect(instance.apiPort).toBeGreaterThan(0)
      expect(instance.evmPort).toBeGreaterThan(0)
      expect(instance.rpcUrl).toBe(`http://localhost:${instance.port}`)
      expect(instance.evmUrl).toBe(`http://localhost:${instance.evmPort}`)
      expect(instance.evmChainId).toBe(777)

      const captured = JSON.parse(fs.readFileSync(stateOutPath, 'utf8')) as {
        args: string[]
        genesis: Cosmos.Genesis
        configToml: string
        appToml: string
      }

      // --evm.evm-chain-id flag applied
      expect(captured.args).toContain('--evm.evm-chain-id')
      expect(captured.args).toContain('777')

      // Genesis: beforeGentx (denom + EVM + precompiles) → collect-gentxs → afterGentx (initial_height string) → user patch LAST
      expect(captured.genesis.collected).toBe(true)
      expect(captured.genesis.initial_height).toBe('1')
      expect(captured.genesis.app_state.staking?.params?.bond_denom).toBe('afake')
      expect(captured.genesis.app_state.evm?.params.evm_denom).toBe('afake')
      expect(captured.genesis.app_state.evm?.params.active_static_precompiles).toEqual([
        '0x0000000000000000000000000000000000000804',
      ])
      expect(captured.genesis.app_state.bank?.denom_metadata?.[0]?.denom_units).toEqual([
        { denom: 'afake', exponent: 0, aliases: [] },
        { denom: 'fake', exponent: 18, aliases: [] },
      ])
      expect(captured.genesis.app_state.gov?.params?.voting_period).toBe('3s')

      // Typed TOML patches applied cleanly
      const parsedConfig = parse(captured.configToml) as any
      const parsedApp = parse(captured.appToml) as any
      expect(parsedConfig.consensus.timeout_commit).toBe('250ms')
      expect(parsedApp.api.enable).toBe(true)
      expect(parsedApp.api.swagger).toBe(true)
      expect(parsedApp['json-rpc'].enable).toBe(true)
      expect(parsedApp['json-rpc'].address).toBe(`0.0.0.0:${instance.evmPort}`)
      expect(parsedApp['json-rpc'].api).toEqual(['eth', 'net', 'web3', 'debug'])
    } finally {
      await instance.stop()
    }

    // After stop(), auto-allocated ports reset back to 0.
    expect(instance.port).toBe(0)
    expect(instance.evmPort).toBe(0)
  })

  it('runs genesis.finalize normalizers after user patch.genesis while letting user patch override regular afterGentx', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-post-user-'))
    tempDirs.push(outDir)
    const stateOutPath = path.join(outDir, 'captured.json')
    const fakeBinary = createFakeChainBinary(stateOutPath)

    const chain = Cosmos.define({
      name: 'post-user-chain',
      binary: fakeBinary,
      genesis: {
        afterGentx(genesis) {
          genesis.app_state.gov!.params!.voting_period = '999s'
        },
        finalize(genesis) {
          genesis.initial_height = String(genesis.initial_height ?? '1')
        },
      },
    })

    const instance = chain({
      binary: fakeBinary,
      patch: {
        genesis: {
          initial_height: 5,
          app_state: { gov: { params: { voting_period: '3s' } } },
        },
      },
    })

    await instance.start()
    try {
      const captured = JSON.parse(fs.readFileSync(stateOutPath, 'utf8')) as {
        genesis: Cosmos.Genesis
      }
      expect(captured.genesis.initial_height).toBe('5')
      expect(captured.genesis.app_state.gov?.params?.voting_period).toBe('3s')
    } finally {
      await instance.stop()
    }
  })

  it('normalizes Instance.xrplevm initial_height to string after mutating patch.genesis callback', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-xrplevm-height-'))
    tempDirs.push(outDir)
    const stateOutPath = path.join(outDir, 'captured.json')
    const fakeBinary = createFakeChainBinary(stateOutPath)

    const instance = Instance.xrplevm({
      binary: fakeBinary,
      patch: {
        genesis(genesis) {
          genesis.initial_height = 7
        },
      },
    })

    await instance.start()
    try {
      const captured = JSON.parse(fs.readFileSync(stateOutPath, 'utf8')) as {
        genesis: Cosmos.Genesis
      }
      expect(captured.genesis.initial_height).toBe('7')
    } finally {
      await instance.stop()
    }
  })

  it.each([['--evm.evm-chain-id=2'], ['--evm.evm-chain-id', '2']])(
    'rejects callback startArgs supplying --evm.evm-chain-id on defaultChainId chains: %j',
    async (...args) => {
      const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-cb-flag-'))
      tempDirs.push(outDir)
      const stateOutPath = path.join(outDir, 'captured.json')
      const fakeBinary = createFakeChainBinary(stateOutPath)

      const chain = Instance.xplad.extend({
        startArgs: () => args,
      })

      const instance = chain({ binary: fakeBinary })
      await expect(instance.start()).rejects.toThrow(
        /--evm\.evm-chain-id cannot be passed in startArgs when defaultChainId \(37\) is configured/,
      )
      expect(instance.status).toBe('idle')
    },
  )

  it('rejects callback startArgs supplying --evm.evm-chain-id when overrides are disabled', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-cb-disabled-'))
    tempDirs.push(outDir)
    const stateOutPath = path.join(outDir, 'captured.json')
    const fakeBinary = createFakeChainBinary(stateOutPath)

    const chain = Cosmos.define({
      name: 'disabled-override-evm',
      binary: fakeBinary,
      startArgs: () => ['--evm.evm-chain-id', '2'],
    }).extend(Evm.cosmos({ defaultChainId: 42, allowChainIdOverride: false }))

    const instance = chain({ binary: fakeBinary })
    await expect(instance.start()).rejects.toThrow(/EVM chain ID overrides are disabled/)
    expect(instance.status).toBe('idle')
  })

  it('rejects raw --evm.evm-chain-id when allowChainIdOverride is false even without a configured chain ID', async () => {
    const chain = Cosmos.define({
      name: 'disabled-override-no-id',
      binary: 'testd',
      defaultImage: 'registry/testd:v1',
      startArgs: ['--evm.evm-chain-id', '2'],
    }).extend(Evm.cosmos({ allowChainIdOverride: false }))

    expect(() => chain()).toThrow(/EVM chain ID overrides are disabled/)
  })

  it('composes and boots Instance.marood across patchDenom, marooDomainExtension, Evm.cosmos, env unset, and extend()', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-marood-e2e-'))
    tempDirs.push(outDir)
    const stateOutPath = path.join(outDir, 'captured.json')
    const fakeBinary = createFakeChainBinary(stateOutPath, {
      initial_height: '1',
      app_state: {
        staking: { params: { bond_denom: 'stake' } },
        gov: {
          params: {
            min_deposit: [{ denom: 'stake', amount: '100' }],
            expedited_min_deposit: [{ denom: 'stake', amount: '500' }],
          },
        },
        bank: { denom_metadata: [] },
        evm: {
          params: {
            evm_denom: 'aatom',
            extended_denom_options: { extended_denom: 'aatom' },
            active_static_precompiles: [],
          },
          preinstalls: [],
        },
        okrw: { params: { minter_address: '' } },
        pcl: { params: { policy_admin: '', entrypoints: [] } },
        eas: { params: { schema_registry_contract: '', eas_contract: '', indexer_contract: '' } },
        agent: { params: { identity_registry_address: '', reputation_registry_address: '' } },
      },
    })
    const prevEnv = process.env.MAROO_PRIVACY_GENESIS
    process.env.MAROO_PRIVACY_GENESIS = '/should/be/unset.json'

    try {
      const extendedMarood = Instance.marood.extend({
        configToml: { 'consensus.timeout_commit': '200ms' },
      })
      expect(extendedMarood.networks.testnet.evmChainId).toBe(4100101)
      expect(extendedMarood.networks.testnet.chainId).toBe('maroo-testnet-2')

      expect(() =>
        extendedMarood({
          binary: fakeBinary,
          privacyGenesis: marooFixtures.testnetGenesis,
          evmChainId: 1234,
        } as never),
      ).toThrow(/cannot be overridden/)

      const instance = extendedMarood({
        binary: fakeBinary,
        privacyGenesis: marooFixtures.testnetGenesis,
      })
      expect(instance.denom).toBe('atmaroo')
      expect(instance.feeDenom).toBe('atokrw')
      expect(instance.evmChainId).toBe(4100101)
      expect(instance.chainId).toBe('maroo-testnet-2')

      await instance.start()
      try {
        const captured = JSON.parse(fs.readFileSync(stateOutPath, 'utf8')) as {
          args: string[]
          genesis: Cosmos.Genesis
          configToml: string
          env: { MAROO_PRIVACY_GENESIS: string | null }
        }
        const appState = captured.genesis.app_state
        expect(captured.env.MAROO_PRIVACY_GENESIS).toBeNull()
        expect(captured.args).toContain('--evm.evm-chain-id')
        expect(captured.args).toContain('4100101')
        expect(appState.staking?.params?.bond_denom).toBe('atmaroo')
        expect(appState.gov?.params?.min_deposit?.[0]?.denom).toBe('atokrw')
        expect(appState.gov?.params?.expedited_min_deposit?.[0]?.denom).toBe('atokrw')
        expect(appState.evm?.params.evm_denom).toBe('atokrw')
        expect(appState.evm?.params.extended_denom_options.extended_denom).toBe('atokrw')
        expect(appState.evm?.params.active_static_precompiles.length).toBe(
          Instance.marood.defaultPrecompiles.length,
        )
        expect(appState.evm?.preinstalls.length).toBe(Instance.marood.preinstalls.length)
        expect(appState.bank?.denom_metadata?.[0]).toEqual({
          description: 'The native token for marood.',
          denom_units: [
            { denom: 'atokrw', exponent: 0, aliases: [] },
            { denom: 'tokrw', exponent: 18, aliases: [] },
          ],
          base: 'atokrw',
          display: 'tokrw',
          name: 'Testnet OKRW',
          symbol: 'tOKRW',
          uri: '',
          uri_hash: '',
        })
        expect(appState.privacy).toBeDefined()
        expect(appState.okrw?.params).not.toHaveProperty('mint_denom')
        expect(appState.pcl?.params.entrypoints).toEqual([...Instance.marood.defaultPclEntrypoints])
        expect(appState.eas?.params.eas_contract).toBeTruthy()
        expect(appState.agent?.params.identity_registry_address).toBeTruthy()
        expect((parse(captured.configToml) as any).consensus.timeout_commit).toBe('200ms')
      } finally {
        await instance.stop()
      }
    } finally {
      if (prevEnv === undefined) delete process.env.MAROO_PRIVACY_GENESIS
      else process.env.MAROO_PRIVACY_GENESIS = prevEnv
    }
  })

  it('seeds and clones evm.preinstalls objects so later beforeGentx hooks cannot mutate caller input or sibling instances', async () => {
    const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-preinstalls-clone-'))
    tempDirs.push(outDir)
    const stateOutPathA = path.join(outDir, 'captured-a.json')
    const stateOutPathB = path.join(outDir, 'captured-b.json')
    const fakeBinaryA = createFakeChainBinary(stateOutPathA)
    const fakeBinaryB = createFakeChainBinary(stateOutPathB)
    const sample = [
      { name: 'Sample', address: '0x000000000000000000000000000000000000dEaD', code: '0x6000' },
    ]

    const chain = Cosmos.define({
      name: 'preinstall-clone-chain',
      binary: fakeBinaryA,
      defaults: { chainId: 'pre_1-1', denom: 'apre', decimals: 18 },
    })
      .extend(Evm.cosmos({ chainId: 1, preinstalls: sample }))
      .extend({
        genesis: {
          beforeGentx(genesis, resolved) {
            const first = (
              genesis.app_state.evm?.preinstalls as Array<{ code: string }> | undefined
            )?.[0]
            if (first && first.code === '0x6000' && resolved.chainId === 'mutated-1') {
              first.code = '0xdead'
            }
          },
        },
      })

    const first = chain({ binary: fakeBinaryA, chainId: 'mutated-1' })
    const second = chain({ binary: fakeBinaryB, chainId: 'clean-1' })
    await first.start()
    try {
      const capturedA = JSON.parse(fs.readFileSync(stateOutPathA, 'utf8')) as {
        genesis: Cosmos.Genesis
      }
      expect(
        (capturedA.genesis.app_state.evm?.preinstalls as Array<{ code: string }> | undefined)?.[0]
          ?.code,
      ).toBe('0xdead')
      expect(sample[0]?.code).toBe('0x6000')
    } finally {
      await first.stop()
    }
    await second.start()
    try {
      const capturedB = JSON.parse(fs.readFileSync(stateOutPathB, 'utf8')) as {
        genesis: Cosmos.Genesis
      }
      expect(capturedB.genesis.app_state.evm?.preinstalls).toEqual(sample)
    } finally {
      await second.stop()
    }
  })
})

describe('extension composition invariants', () => {
  it('resolves derived evmChainId against final context after later extensions', () => {
    const extended = Cosmos.define({
      name: 'derived-evm',
      binary: 'derivedd',
      defaultImage: 'registry/derivedd:v1',
      defaults: { chainId: 'chain_100-1', decimals: 18 },
      meta: { customTag: 'kept' },
    })
      .extend(
        Evm.cosmos({
          chainId: ({ chainId }) => Number((chainId.match(/_(\d+)-/) ?? [])[1] ?? 100),
        }),
      )
      .extend({ defaults: { chainId: 'chain_200-1' } })

    expect(extended.customTag).toBe('kept')
    const instance = extended()
    expect(instance.chainId).toBe('chain_200-1')
    expect(instance.evmChainId).toBe(200)
  })

  it('validates Cosmos.extension() and ChainFactory.extend() inputs synchronously', () => {
    expect(() => Cosmos.extension({ defaults: { chainId: 'x' } } as any)).toThrow(
      'Cosmos.extension(setup) requires a setup function. Pass plain ChainConfig objects directly to `.extend(config)`.',
    )
    expect(() => Cosmos.extension(null as any)).toThrow(
      'Cosmos.extension(setup) requires a setup function. Pass plain ChainConfig objects directly to `.extend(config)`.',
    )

    expect(() => Instance.simd.extend(null as any)).toThrow(
      'ChainFactory.extend() expects a ChainConfig object or Cosmos.extension(...) result.',
    )
    expect(() => Instance.simd.extend(undefined as any)).toThrow(
      'ChainFactory.extend() expects a ChainConfig object or Cosmos.extension(...) result.',
    )
    expect(() => Instance.simd.extend('bad' as any)).toThrow(
      'ChainFactory.extend() expects a ChainConfig object or Cosmos.extension(...) result.',
    )
    expect(() => Instance.simd.extend((() => {}) as any)).toThrow(
      'ChainFactory.extend() expects a ChainConfig object or Cosmos.extension(...) result.',
    )
  })

  it('rejects extensions attempting to shadow reserved lifecycle keys', () => {
    const broken = Cosmos.define({
      name: 'reserved-test',
      binary: 'testd',
      defaultImage: 'registry/testd:v1',
    }).extend({
      setup: () => ({ async start() {} }) as any,
    })

    expect(() => broken()).toThrow(/reserved instance property "start"/)
  })

  it('returns fresh derivation objects per instance, keeps split feeDenom, and enforces omit constraints', () => {
    const split = Cosmos.define({
      name: 'split-denom',
      binary: 'splitd',
      defaultImage: 'registry/splitd:v1',
      defaults: { denom: 'abond', feeDenom: 'afee' },
    })

    const a = split({ denom: 'custombond' })
    const b = split({ denom: 'custombond' })
    expect(a.denom).toBe('custombond')
    expect(a.feeDenom).toBe('afee')
    expect(a.derivation).not.toBe(b.derivation)

    expect(() => Instance.thornode({ denom: 'uatom' } as never)).toThrow(
      /parameter "denom" is not supported/,
    )
    expect(() => Instance.thornode.extend({ defaults: { denom: 'uatom' } })()).toThrow(
      /denom \("rune"\), feeDenom \("rune"\), and prefix \("thor"\) cannot be changed/,
    )
    expect(() => Instance.thornode.extend({ defaults: { feeDenom: 'uatom' } })()).toThrow(
      /denom \("rune"\), feeDenom \("rune"\), and prefix \("thor"\) cannot be changed/,
    )
    expect(() =>
      Instance.marood.extend({ defaults: { feeDenom: 'other' } })({
        binary: 'marood',
        privacyGenesis: marooFixtures.testnetGenesis,
      }),
    ).toThrow(/feeDenom must remain "atokrw"/)

    const lockedEvm = Cosmos.define({
      name: 'locked-runtime',
      binary: 'lockedd',
      defaultImage: 'registry/lockedd:v1',
    }).extend(Evm.cosmos({ chainId: 12, allowChainIdOverride: false }))
    expect(() => lockedEvm({ evmChainId: 13 } as never)).toThrow(
      /cannot be overridden when allowChainIdOverride is false/,
    )
  })

  it('rejects registering multiple conflicting custom validator hooks', () => {
    const first = async () => {}
    const second = async () => {}
    const broken = Cosmos.define({
      name: 'double-validators',
      binary: 'testd',
      defaultImage: 'registry/testd:v1',
      validators: first,
    }).extend({ validators: second })

    expect(() => broken()).toThrow(/cannot register multiple custom validator hooks/)
  })

  it('freezes resolved identity after construction even if caller mutates params', () => {
    const params = { chainId: 'xrplevm_1440002-1' }
    const chain = Cosmos.define({
      name: 'immutable-id',
      binary: 'testd',
      defaultImage: 'registry/testd:v1',
    }).extend(
      Evm.cosmos({
        chainId: ({ chainId }) => Number((chainId.match(/_(\d+)-/) ?? [])[1] ?? 1440000),
      }),
    )

    const instance = chain(params)
    expect(instance.evmChainId).toBe(1440002)
    params.chainId = 'xrplevm_9999999-1'
    expect(instance.evmChainId).toBe(1440002)
  })

  it('rejects reserved factory keys in define meta at runtime', () => {
    expect(() =>
      Cosmos.define({
        name: 'meta-guard',
        binary: 'testd',
        defaultImage: 'registry/testd:v1',
        meta: { extend: 'nope' } as never,
      }),
    ).toThrow(/reserved factory property "extend"/)

    expect(() =>
      Cosmos.define({
        name: 'x',
        binary: 'x',
        defaultImage: 'a:1',
        meta: { defaultImage: 'b:2' } as any,
      }),
    ).toThrow(/reserved factory property "defaultImage"/)

    expect(() =>
      Cosmos.define({
        name: 'y',
        binary: 'y',
        meta: { defaultImage: 'b:2' } as any,
      }),
    ).toThrow(/reserved factory property "defaultImage"/)

    expect(() =>
      Cosmos.define({
        name: 'meta-proto',
        binary: 'testd',
        meta: JSON.parse('{"__proto__":{"defaultImage":"b:2"}}'),
      }),
    ).toThrow(/reserved factory property "__proto__"/)
  })

  it('rejects duplicate extension instance properties at runtime', () => {
    expect(() => Instance.evmd.extend(Evm.endpoint() as any)()).toThrow(/duplicate port "evm"/)

    const dupProps = Cosmos.define({
      name: 'dup-props',
      binary: 'testd',
      defaultImage: 'registry/testd:v1',
    })
      .extend(Cosmos.extension(() => ({ customProp: 1 })))
      .extend(Cosmos.extension(() => ({ customProp: 1 })) as any)

    expect(() => dupProps()).toThrow(/duplicate instance property "customProp"/)
  })

  it('validates extension port names and rejects duplicates without overriding caller ports', () => {
    const rpcCollision = Instance.simd.extend(
      Cosmos.extension(({ plan }) => {
        plan.addPort('rpc', 4444)
      }),
    )
    expect(() => rpcCollision({ ports: { rpc: 26657 } })).toThrow(/duplicate port "rpc"/)

    for (const badName of ['', '   ', 123 as any]) {
      const badPort = Instance.simd.extend(
        Cosmos.extension(({ plan }) => {
          plan.addPort(badName)
        }),
      )
      expect(() => badPort()).toThrow(/non-empty string/)
    }

    const protoPort = Instance.simd.extend(
      Cosmos.extension(({ plan }) => {
        plan.addPort('__proto__', 4444)
      }),
    )
    expect(() => protoPort()).toThrow(/"__proto__"/)

    const dupCustomPort = Instance.simd
      .extend(
        Cosmos.extension(({ plan }) => {
          plan.addPort('custom')
        }),
      )
      .extend(
        Cosmos.extension(({ plan }) => {
          plan.addPort('custom')
        }),
      )
    expect(() => dupCustomPort()).toThrow(/duplicate port "custom"/)
  })

  it('rejects user TOML patches that collide with managed port listener keys', () => {
    const cases: Array<[string, () => unknown, string]> = [
      [
        'rpc.laddr',
        () => Instance.wasmd({ patch: { configToml: { 'rpc.laddr': 'tcp://0.0.0.0:36657' } } }),
        'wasmd: patch.configToml cannot override managed listener key "rpc.laddr"; configure "ports.rpc" instead.',
      ],
      [
        'p2p.laddr',
        () => Instance.wasmd({ patch: { configToml: { 'p2p.laddr': 'tcp://0.0.0.0:36656' } } }),
        'wasmd: patch.configToml cannot override managed listener key "p2p.laddr"; configure "ports.p2p" instead.',
      ],
      [
        'rpc.pprof_laddr',
        () => Instance.wasmd({ patch: { configToml: { 'rpc.pprof_laddr': 'localhost:6061' } } }),
        'wasmd: patch.configToml cannot override managed listener key "rpc.pprof_laddr"; configure "ports.pprof" instead.',
      ],
      [
        'rpc.pprof-laddr',
        () => Instance.wasmd({ patch: { configToml: { 'rpc.pprof-laddr': 'localhost:6061' } } }),
        'wasmd: patch.configToml cannot override managed listener key "rpc.pprof-laddr"; configure "ports.pprof" instead.',
      ],
      [
        'api.address',
        () => Instance.wasmd({ patch: { appToml: { 'api.address': 'tcp://0.0.0.0:11317' } } }),
        'wasmd: patch.appToml cannot override managed listener key "api.address"; configure "ports.api" instead.',
      ],
      [
        'grpc.address',
        () => Instance.wasmd({ patch: { appToml: { 'grpc.address': '0.0.0.0:19090' } } }),
        'wasmd: patch.appToml cannot override managed listener key "grpc.address"; configure "ports.grpc" instead.',
      ],
      [
        'grpc-web.address',
        () => Instance.wasmd({ patch: { appToml: { 'grpc-web.address': '0.0.0.0:19091' } } }),
        'wasmd: patch.appToml cannot override managed listener key "grpc-web.address"; configure "ports.grpcWeb" instead.',
      ],
      [
        'evmd json-rpc.address',
        () => Instance.evmd({ patch: { appToml: { 'json-rpc.address': '0.0.0.0:9545' } } }),
        'evmd: patch.appToml cannot override managed listener key "json-rpc.address"; configure "ports.evm" instead.',
      ],
      [
        'seid evm.http_port',
        () => Instance.seid({ patch: { appToml: { 'evm.http_port': 9545 } } }),
        'seid: patch.appToml cannot override managed listener key "evm.http_port"; configure "ports.evm" instead.',
      ],
    ]
    for (const [, create, message] of cases) {
      expect(create).toThrow(message)
    }

    expect(() =>
      Instance.wasmd({ patch: { configToml: { 'rpc.laddr': undefined as any } } }),
    ).not.toThrow()
    expect(() =>
      Instance.evmd({ patch: { appToml: { 'json-rpc.address': undefined as any } } }),
    ).not.toThrow()

    expect(() =>
      Instance.wasmd({
        patch: {
          configToml: { 'consensus.timeout_commit': '250ms' },
          appToml: { 'api.swagger': true },
        },
      }),
    ).not.toThrow()
    expect(() =>
      Instance.evmd({ patch: { appToml: { 'json-rpc.api': ['eth', 'net'] } } }),
    ).not.toThrow()
    expect(() => Instance.seid({ patch: { appToml: { 'evm.ws_enabled': true } } })).not.toThrow()

    const withMetrics = Instance.wasmd.extend(
      Cosmos.extension(({ plan }) => {
        plan.addPort('metrics', undefined, {
          configTomlKeys: ['metrics.laddr'],
          appTomlKeys: ['metrics.address'],
        })
      }),
    )
    expect(() =>
      withMetrics({ patch: { appToml: { 'metrics.address': '0.0.0.0:9100' } } }),
    ).toThrow(
      'wasmd: patch.appToml cannot override managed listener key "metrics.address"; configure "ports.metrics" instead.',
    )
    expect(() =>
      withMetrics({ patch: { configToml: { 'metrics.laddr': '0.0.0.0:9101' } } }),
    ).toThrow(
      'wasmd: patch.configToml cannot override managed listener key "metrics.laddr"; configure "ports.metrics" instead.',
    )

    expect(() => Instance.wasmd({ patch: { configToml: { rpc: 'bad' } } })).toThrow(
      /contains managed listener key "rpc\.laddr"; configure "ports\.rpc" instead/,
    )
    expect(() => Instance.evmd({ patch: { appToml: { 'json-rpc': 'bad' } } })).toThrow(
      /contains managed listener key "json-rpc\.address"; configure "ports\.evm" instead/,
    )

    const defaultMapperEmptyKeys = Instance.simd.extend(Evm.endpoint({ appTomlKeys: [] }))
    expect(() =>
      defaultMapperEmptyKeys({
        ports: { evm: 8545 },
        patch: { appToml: { 'json-rpc.address': '0.0.0.0:9545' } },
      }),
    ).toThrow(
      /cannot override managed listener key "json-rpc\.address"; configure "ports\.evm" instead/,
    )

    const defaultMapperExtraKeys = Instance.simd.extend(
      Evm.endpoint({ appTomlKeys: ['json-rpc.ws-address'] }),
    )
    expect(() =>
      defaultMapperExtraKeys({
        ports: { evm: 8545 },
        patch: { appToml: { 'json-rpc.address': '0.0.0.0:9545' } },
      }),
    ).toThrow(
      /cannot override managed listener key "json-rpc\.address"; configure "ports\.evm" instead/,
    )
    expect(() =>
      defaultMapperExtraKeys({
        ports: { evm: 8545 },
        patch: { appToml: { 'json-rpc.ws-address': '127.0.0.1:8546' } },
      }),
    ).toThrow(
      /cannot override managed listener key "json-rpc\.ws-address"; configure "ports\.evm" instead/,
    )

    const duplicateKeyOwner = Instance.wasmd.extend(
      Cosmos.extension(({ plan }) => {
        plan.addPort('custom', undefined, { configTomlKeys: ['rpc.laddr'] })
      }),
    )
    expect(() => duplicateKeyOwner()).toThrow(
      /managed configToml key "rpc\.laddr" for port "custom"; already owned by port "rpc"/,
    )
  })

  it('handles generic account derivation switching and delegates ethermint validation to Evm', () => {
    // Switching an ethermint chain back to cosmos resets hdPath and clears pkTypeUrl.
    const downgraded = Instance.xplad({ derivation: { type: 'cosmos' } })
    expect(downgraded.derivation).toEqual({
      type: 'cosmos',
      hdPath: "m/44'/118'/0'/0/0",
    })
    expect('pkTypeUrl' in downgraded.derivation).toBe(false)

    // Clearing pkTypeUrl while staying on ethermint fails in the Evm layer validator.
    expect(() => Instance.xplad({ derivation: { pkTypeUrl: undefined } })).toThrow(
      'derivation: "pkTypeUrl" is required when configuring ethermint derivation.',
    )

    // Switching a standard chain to a custom derivation type requires hdPath.
    expect(() => Instance.simd({ derivation: { type: 'custom' } })).toThrow(
      'derivation: "hdPath" is required when switching to derivation type "custom".',
    )

    const custom = Instance.simd({
      derivation: {
        type: 'custom',
        hdPath: "m/44'/999'/0'/0/0",
        pkTypeUrl: '/custom.crypto.v1.PubKey',
      },
    })
    expect(custom.derivation).toEqual({
      type: 'custom',
      hdPath: "m/44'/999'/0'/0/0",
      pkTypeUrl: '/custom.crypto.v1.PubKey',
    })
  })

  it('exposes user derivation overrides inside extension setup snapshots', () => {
    let seenDerivation: Cosmos.AccountDerivation | undefined
    const inspecting = Instance.xplad.extend(
      Cosmos.extension(({ plan }) => {
        seenDerivation = plan.context().derivation
      }),
    )

    const downgraded = inspecting({ derivation: { type: 'cosmos' } })
    expect(seenDerivation).toEqual(downgraded.derivation)
    expect(seenDerivation).toEqual({ type: 'cosmos', hdPath: "m/44'/118'/0'/0/0" })

    const overriddenPk = inspecting({ derivation: { pkTypeUrl: '/custom.PubKey' } })
    expect(seenDerivation).toEqual(overriddenPk.derivation)
    expect(seenDerivation).toEqual({
      type: 'ethermint',
      hdPath: "m/44'/60'/0'/0/0",
      pkTypeUrl: '/custom.PubKey',
    })

    // marooDomainExtension calls plan.context() before Evm.cosmos registers ethermint defaults.
    const maroodInstance = Instance.marood({
      binary: 'marood',
      privacyGenesis: marooFixtures.testnetGenesis,
      derivation: { type: 'ethermint', pkTypeUrl: '/custom.PubKey' },
    })
    expect(maroodInstance.derivation).toEqual({
      type: 'ethermint',
      hdPath: "m/44'/60'/0'/0/0",
      pkTypeUrl: '/custom.PubKey',
    })
  })
})
