import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { parse } from 'smol-toml'
import type { Instance as CosmosInstance } from '../src/cosmos/types.js'
import { generateHermesConfig, hermes } from '../src/hermes.js'

const tempDirs: string[] = []
const makeTempDir = (prefix: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

const fakeChain = (overrides: Partial<CosmosInstance> = {}): CosmosInstance =>
  ({
    name: 'simd',
    host: 'localhost',
    port: 26657,
    grpcPort: 9090,
    chainId: 'chain-a-1',
    feeDenom: 'stake',
    prefix: 'cosmos',
    derivation: { type: 'cosmos', hdPath: "m/44'/118'/0'/0/0" },
    ...overrides,
  }) as CosmosInstance

function fakeHermes(customLogic = ''): string {
  const scriptPath = path.join(makeTempDir('starskiff-fake-hermes-'), 'fake-hermes.mjs')
  fs.writeFileSync(
    scriptPath,
    `#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
(() => {
  const configPath = process.argv[3] ?? '';
  const sub = process.argv.slice(4);
  const cmd = sub.slice(0, 2).join(' ');
  ${customLogic}
  if (cmd === 'create client') { console.log('07-tendermint-0'); process.exit(0); }
  if (cmd === 'create connection') { console.log('connection-0'); process.exit(0); }
  if (sub[0] === 'start') {
    console.log('Hermes has started');
    setInterval(() => {}, 1000);
    process.on('SIGTERM', () => process.exit(0));
    return;
  }
  process.exit(0);
})();
`,
    { mode: 0o755 },
  )
  return scriptPath
}

const hasRealHermes = () => {
  try {
    execFileSync('hermes', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

afterEach(() => {
  while (tempDirs.length > 0) fs.rmSync(tempDirs.pop()!, { recursive: true, force: true })
})

describe('generateHermesConfig', () => {
  it('serializes Cosmos and Ethermint chains, numeric gasPrice, and escaped metadata', () => {
    const cosmos = fakeChain({
      chainId: 'wasm-1',
      host: '127.0.0.1',
      prefix: 'wasm',
      feeDenom: 'uwasm',
    })
    const evm = fakeChain({
      chainId: `evmd'9001"\\`,
      port: 36657,
      grpcPort: 19090,
      prefix: 'ethm',
      feeDenom: 'aevmos',
      derivation: {
        type: 'ethermint',
        hdPath: "m/44'/60'/0'/0/0",
        pkTypeUrl: '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey',
      },
    })

    const parsed = parse(
      generateHermesConfig({ chains: [cosmos, evm], gasPrice: '0.025', telemetryPort: 3123 }),
    ) as any
    expect(parsed.telemetry.port).toBe(3123)
    expect(parsed.mode.packets.enabled).toBe(true)
    expect(parsed.chains[0]).toMatchObject({
      id: 'wasm-1',
      event_source: { mode: 'push', url: 'ws://127.0.0.1:26657/websocket', batch_delay: '500ms' },
      gas_price: { price: 0.025, denom: 'uwasm' },
      trust_threshold: { numerator: '1', denominator: '3' },
      address_type: { derivation: 'cosmos' },
    })
    expect(parsed.chains[0].address_type.proto_type).toBeUndefined()
    expect(parsed.chains[1]).toMatchObject({
      id: `evmd'9001"\\`,
      address_type: {
        derivation: 'ethermint',
        proto_type: { pk_type: '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey' },
      },
    })

    for (const [input, expected] of [
      ['0', 0],
      ['1', 1],
    ] as const) {
      const p = parse(
        generateHermesConfig({ chains: [cosmos], gasPrice: input, telemetryPort: 3001 }),
      ) as any
      expect(p.chains[0].gas_price.price).toBe(expected)
    }
  })

  it('rejects invalid or negative gasPrice values', () => {
    const chain = fakeChain()
    for (const bad of ['', '   ', 'abc', '0.025stake', '-0.1', 'Infinity', 'NaN']) {
      expect(() =>
        generateHermesConfig({ chains: [chain], gasPrice: bad, telemetryPort: 3001 }),
      ).toThrow(/Invalid Hermes gasPrice/)
    }
  })

  it('rejects empty chains, blank or duplicate chainId, and invalid ports', () => {
    expect(() =>
      generateHermesConfig({ chains: [], gasPrice: '0.025', telemetryPort: 3001 }),
    ).toThrow(/must contain at least one chain/)

    for (const badId of ['', '   ']) {
      expect(() =>
        generateHermesConfig({
          chains: [fakeChain({ chainId: badId })],
          gasPrice: '0.025',
          telemetryPort: 3001,
        }),
      ).toThrow(/must have a non-empty chainId/)
    }

    expect(() =>
      generateHermesConfig({
        chains: [
          fakeChain({ chainId: 'a' }),
          fakeChain({ chainId: ' a ', port: 36657, grpcPort: 19090 }),
        ],
        gasPrice: '0.025',
        telemetryPort: 3001,
      }),
    ).toThrow(/cannot contain leading or trailing whitespace/)

    const deduped = fakeChain({ chainId: 'same-ref-1' })
    const dedupedConfig = parse(
      generateHermesConfig({ chains: [deduped, deduped], gasPrice: '0.025', telemetryPort: 3001 }),
    ) as any
    expect(dedupedConfig.chains).toHaveLength(1)
    expect(dedupedConfig.chains[0].id).toBe('same-ref-1')

    const dupA = fakeChain({ chainId: 'chain-a-1' })
    const dupB = fakeChain({ chainId: 'chain-a-1', port: 36657, grpcPort: 19090 })
    expect(() =>
      generateHermesConfig({ chains: [dupA, dupB], gasPrice: '0.025', telemetryPort: 3001 }),
    ).toThrow(/duplicate chainId "chain-a-1" across distinct chain instances/)

    for (const badPort of [0, 65536, 70000, 1.5, -1, Number.NaN]) {
      expect(() =>
        generateHermesConfig({ chains: [fakeChain()], gasPrice: '0.025', telemetryPort: badPort }),
      ).toThrow(/Invalid port "telemetryPort"/)
    }

    for (const badPort of [0, 65536, -1, 1.5]) {
      expect(() =>
        generateHermesConfig({
          chains: [fakeChain({ port: badPort })],
          gasPrice: '0.025',
          telemetryPort: 3001,
        }),
      ).toThrow(/has no assigned RPC port/)
      expect(() =>
        generateHermesConfig({
          chains: [fakeChain({ grpcPort: badPort })],
          gasPrice: '0.025',
          telemetryPort: 3001,
        }),
      ).toThrow(/has no assigned gRPC port/)
    }
  })

  it('rejects unsupported derivation types and ethermint derivation without pkTypeUrl', () => {
    expect(() =>
      generateHermesConfig({
        chains: [fakeChain({ derivation: { type: 'custom', hdPath: "m/44'/999'/0'/0/0" } })],
        gasPrice: '0.025',
        telemetryPort: 3001,
      }),
    ).toThrow(/unsupported derivation type "custom"/)

    expect(() =>
      generateHermesConfig({
        chains: [fakeChain({ derivation: { type: 'ethermint', hdPath: "m/44'/60'/0'/0/0" } })],
        gasPrice: '0.025',
        telemetryPort: 3001,
      }),
    ).toThrow(/uses ethermint derivation without pkTypeUrl/)

    expect(() =>
      generateHermesConfig({
        chains: [
          fakeChain({
            derivation: { type: 'ethermint', hdPath: "m/44'/60'/0'/0/0", pkTypeUrl: '   ' },
          }),
        ],
        gasPrice: '0.025',
        telemetryPort: 3001,
      }),
    ).toThrow(/uses ethermint derivation without pkTypeUrl/)
  })

  it.skipIf(!hasRealHermes())('passes `hermes config validate`', () => {
    const configPath = path.join(makeTempDir('starskiff-hermes-val-'), 'config.toml')
    fs.writeFileSync(
      configPath,
      generateHermesConfig({
        chains: [
          fakeChain({ chainId: 'alpha-1' }),
          fakeChain({
            chainId: 'beta-1',
            port: 36657,
            grpcPort: 19090,
            derivation: {
              type: 'ethermint',
              hdPath: "m/44'/60'/0'/0/0",
              pkTypeUrl: '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey',
            },
          }),
        ],
        gasPrice: '0.025',
        telemetryPort: 3001,
      }),
    )
    const output = execFileSync('hermes', ['--config', configPath, 'config', 'validate'], {
      encoding: 'utf-8',
    })
    expect(output).toMatch(/SUCCESS configuration is valid/i)
  })
})

describe('Instance.hermes construction validation', () => {
  const chainA = fakeChain({ chainId: 'chain-a-1' })
  const chainB = fakeChain({ chainId: 'chain-b-1', port: 36657, grpcPort: 19090 })
  const chainC = fakeChain({ chainId: 'chain-c-1', port: 46657, grpcPort: 29090 })

  it('rejects empty channels, malformed pairs, self-pairs, duplicate chainIds, and blank chainIds synchronously', () => {
    expect(() => hermes({ channels: [], mnemonic: 'test' })).toThrow(
      /must contain at least one \[chainA, chainB\] pair/,
    )

    expect(() => hermes({ channels: [[chainA] as any], mnemonic: 'test' })).toThrow(
      /each entry in "channels" must be a \[chainA, chainB\] pair/,
    )

    expect(() => hermes({ channels: [[chainA, chainA]], mnemonic: 'test' })).toThrow(
      /cannot relay chain "chain-a-1" to itself/,
    )

    const dupA = fakeChain({ chainId: 'chain-a-1', port: 56657, grpcPort: 39090 })
    expect(() => hermes({ channels: [[chainA, dupA]], mnemonic: 'test' })).toThrow(
      /cannot relay chain "chain-a-1" to itself/,
    )

    expect(() =>
      hermes({
        channels: [
          [chainA, chainB],
          [dupA, chainC],
        ],
        mnemonic: 'test',
      }),
    ).toThrow(/duplicate chainId "chain-a-1" across distinct chain instances/)

    for (const badId of ['', '   ']) {
      expect(() =>
        hermes({ channels: [[fakeChain({ chainId: badId }), chainB]], mnemonic: 'test' }),
      ).toThrow(/must have a non-empty chainId/)
    }

    expect(() =>
      hermes({
        channels: [
          [
            fakeChain({ chainId: 'a' }),
            fakeChain({ chainId: ' a ', port: 56657, grpcPort: 39090 }),
          ],
        ],
        mnemonic: 'test',
      }),
    ).toThrow(/cannot relay chain "a" to itself/)

    expect(() => hermes({ channels: [[null as any, chainB]], mnemonic: 'test' })).toThrow(
      /each entry in "channels" must be a \[chainA, chainB\] pair/,
    )

    expect(() =>
      hermes({
        channels: [
          [chainA, chainB],
          [chainB, chainC],
        ],
        mnemonic: 'test',
      }),
    ).not.toThrow()
  })

  it('rejects whitespace-padded chainId mutated before start() and isolates channel array mutation', async () => {
    const markerFile = path.join(makeTempDir('starskiff-h-'), 'spawned.txt')
    const binary = fakeHermes(`fs.writeFileSync(${JSON.stringify(markerFile)}, 'spawned');`)

    const mutableA = fakeChain({ chainId: 'chain-a-1' })
    const mutableB = fakeChain({ chainId: 'chain-b-1', port: 36657, grpcPort: 19090 })
    const channels: [CosmosInstance, CosmosInstance][] = [[mutableA, mutableB]]
    const relayer = hermes({ binary, channels, mnemonic: 'test' })
    channels.length = 0

    mutableB.chainId = ' chain-a-1 '
    await expect(relayer.start()).rejects.toThrow(/cannot contain leading or trailing whitespace/)
    expect(fs.existsSync(markerFile)).toBe(false)
  })

  it('rejects invalid gasPrice, telemetryPort, and readyGraceMs synchronously at construction time', () => {
    expect(() =>
      hermes({ channels: [[chainA, chainB]], mnemonic: 'test', gasPrice: '-1' }),
    ).toThrow(/Invalid Hermes gasPrice/)
    expect(() =>
      hermes({ channels: [[chainA, chainB]], mnemonic: 'test', telemetryPort: 0 }),
    ).toThrow(/Invalid port "telemetryPort"/)
    expect(() =>
      hermes({ channels: [[chainA, chainB]], mnemonic: 'test', readyGraceMs: -1 }),
    ).toThrow(/Invalid Hermes readyGraceMs/)
  })

  it('allows construction with unstarted chains (port/grpcPort 0) and rejects start() before spawning binary', async () => {
    const markerFile = path.join(makeTempDir('starskiff-h-'), 'spawned.txt')
    const binary = fakeHermes(`fs.writeFileSync(${JSON.stringify(markerFile)}, 'spawned');`)

    const unstartedA = fakeChain({ chainId: 'unstarted-a-1', port: 0, grpcPort: 0 })
    const unstartedB = fakeChain({ chainId: 'unstarted-b-1', port: 0, grpcPort: 0 })
    const relayer = hermes({ binary, channels: [[unstartedA, unstartedB]], mnemonic: 'test' })
    await expect(relayer.start()).rejects.toThrow(/has no assigned RPC port \(got 0\)/)
    expect(fs.existsSync(markerFile)).toBe(false)

    const missingGrpcA = fakeChain({ chainId: 'missing-grpc-a-1', port: 26657, grpcPort: 0 })
    const missingGrpcRelayer = hermes({
      binary,
      channels: [[missingGrpcA, chainB]],
      mnemonic: 'test',
    })
    await expect(missingGrpcRelayer.start()).rejects.toThrow(/has no assigned gRPC port \(got 0\)/)
    expect(fs.existsSync(markerFile)).toBe(false)
  })
})

describe('Instance.hermes async setup and lifecycle', () => {
  const chainA = fakeChain({ chainId: 'chain-a-1' })
  const chainB = fakeChain({ chainId: 'chain-b-1', port: 36657, grpcPort: 19090 })

  it('streams ANSI-stripped handshake progress and cleans up homeDir on stop', async () => {
    const homeFile = path.join(makeTempDir('starskiff-h-'), 'home.txt')
    const binary = fakeHermes(`
      fs.writeFileSync(${JSON.stringify(homeFile)}, path.dirname(configPath));
      if (cmd === 'create connection') {
        process.stdout.write('\\u001b[32mOpenInitConnection\\u001b[0m\\nOpenAckConnection\\nOpenConfirmConnection\\nconnection-0\\n');
        process.stderr.write('\\u001b[33mOpenTryConnection\\u001b[0m\\n');
        process.exit(0);
      }
      if (cmd === 'create channel') {
        process.stdout.write('\\u001b[36mOpenInitChannel\\u001b[0m\\nOpenConfirmChannel\\n');
        process.exit(0);
      }
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandRetries: 0,
        readyGraceMs: 50,
      },
      { messageBuffer: 100, timeout: 10_000 },
    )
    const messages: string[] = []
    relayer.on('message', (m) => messages.push(m))

    await relayer.start()
    const homeDir = fs.readFileSync(homeFile, 'utf-8')
    expect(fs.existsSync(homeDir)).toBe(true)
    const joined = messages.join('')
    expect(joined).toContain('progress: connection handshake Try')
    expect(joined).toContain('summary: connection handshake init=1, try=1, ack=1, confirm=1')
    expect(joined).toContain(
      'progress: channel handshake Confirm (init=1, try=0, ack=0, confirm=1)',
    )

    await relayer.stop()
    expect(fs.existsSync(homeDir)).toBe(false)
  })

  it('kills a SIGTERM-ignoring setup command on commandTimeoutMs and retries even with inherited helper pipes', async () => {
    const dir = makeTempDir('starskiff-h-')
    const countFile = path.join(dir, 'n.txt')
    const gcPidFile = path.join(dir, 'gc.pid')
    const binary = fakeHermes(`
      if (sub[0] === 'health-check') {
        const n = fs.existsSync(${JSON.stringify(countFile)}) ? Number(fs.readFileSync(${JSON.stringify(countFile)}, 'utf-8')) + 1 : 1;
        fs.writeFileSync(${JSON.stringify(countFile)}, String(n));
        if (n === 1) {
          const gc = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { detached: true, stdio: ['ignore', process.stdout, process.stderr] });
          fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
          gc.unref();
          process.on('SIGTERM', () => {});
          setInterval(() => {}, 1000);
          return;
        }
      }
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandTimeoutMs: 500,
        commandRetries: 1,
        commandRetryDelayMs: 20,
        readyGraceMs: 50,
      },
      { timeout: 15_000 },
    )
    try {
      const start = Date.now()
      await relayer.start()
      expect(Date.now() - start).toBeLessThan(7_000)
      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(2)
      await relayer.stop()
    } finally {
      if (fs.existsSync(gcPidFile)) {
        try {
          process.kill(Number(fs.readFileSync(gcPidFile, 'utf-8')), 'SIGKILL')
        } catch {}
      }
    }
  })

  it('bounds draining and retries when a setup child exits 0 before commandTimeoutMs while a helper holds pipes open', async () => {
    const dir = makeTempDir('starskiff-h-')
    const countFile = path.join(dir, 'n.txt')
    const gcPidFile = path.join(dir, 'gc.pid')
    const binary = fakeHermes(`
      if (sub[0] === 'health-check') {
        const n = fs.existsSync(${JSON.stringify(countFile)}) ? Number(fs.readFileSync(${JSON.stringify(countFile)}, 'utf-8')) + 1 : 1;
        fs.writeFileSync(${JSON.stringify(countFile)}, String(n));
        if (n === 1) {
          const gc = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 10000)'], { detached: true, stdio: ['ignore', process.stdout, process.stderr] });
          fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
          gc.unref();
          process.exit(0);
        }
      }
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandTimeoutMs: 600,
        commandRetries: 1,
        commandRetryDelayMs: 20,
        readyGraceMs: 50,
      },
      { messageBuffer: 100, timeout: 15_000 },
    )
    const messages: string[] = []
    relayer.on('message', (m) => messages.push(m))
    try {
      const start = Date.now()
      await relayer.start()
      expect(Date.now() - start).toBeLessThan(7_000)
      expect(Number(fs.readFileSync(countFile, 'utf-8'))).toBe(2)
      expect(messages.join('')).toContain('timed out while draining output')
    } finally {
      await relayer.stop().catch(() => {})
      if (fs.existsSync(gcPidFile)) {
        try {
          process.kill(Number(fs.readFileSync(gcPidFile, 'utf-8')), 'SIGKILL')
        } catch {}
      }
    }
  })

  it('cancels hung SIGTERM-ignoring setup, isolates retries, and does not stall cleanup on helper pipes', async () => {
    const dir = makeTempDir('starskiff-h-')
    const pidFile = path.join(dir, 'pid.txt')
    const gcPidFile = path.join(dir, 'gc.pid')
    const homesFile = path.join(dir, 'homes.log')
    const binary = fakeHermes(`
      if (sub[0] === 'keys' && !fs.existsSync(${JSON.stringify(pidFile)})) {
        fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));
        fs.appendFileSync(${JSON.stringify(homesFile)}, path.dirname(configPath) + '\\n');
        const gc = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { detached: true, stdio: ['ignore', process.stdout, process.stderr] });
        fs.writeFileSync(${JSON.stringify(gcPidFile)}, String(gc.pid));
        gc.unref();
        process.on('SIGTERM', () => {});
        setInterval(() => {}, 1000);
        return;
      }
      if (sub[0] === 'health-check') fs.appendFileSync(${JSON.stringify(homesFile)}, path.dirname(configPath) + '\\n');
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandRetries: 0,
        readyGraceMs: 50,
      },
      { timeout: 1_000 },
    )
    try {
      await expect(relayer.start()).rejects.toThrow(/failed to start in time/)
      const stopStart = Date.now()
      await relayer.stop()
      expect(Date.now() - stopStart).toBeLessThan(1500)
      expect(() => process.kill(Number(fs.readFileSync(pidFile, 'utf-8')), 0)).toThrow()

      await relayer.start()
      const [firstHome, secondHome] = fs.readFileSync(homesFile, 'utf-8').trim().split('\n')
      expect(firstHome).not.toBe(secondHome)
      expect(fs.existsSync(firstHome)).toBe(false)
      expect(fs.existsSync(secondHome)).toBe(true)
      await relayer.stop()
      expect(fs.existsSync(secondHome)).toBe(false)
    } finally {
      if (fs.existsSync(gcPidFile)) {
        try {
          process.kill(Number(fs.readFileSync(gcPidFile, 'utf-8')), 'SIGKILL')
        } catch {}
      }
    }
  })

  it('cancels during retry delay without running recovery queries', async () => {
    const callsFile = path.join(makeTempDir('starskiff-h-'), 'calls.log')
    const binary = fakeHermes(`
      fs.appendFileSync(${JSON.stringify(callsFile)}, cmd + '\\n');
      if (cmd === 'create connection') { console.error('rpc error'); process.exit(1); }
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandRetries: 5,
        commandRetryDelayMs: 10_000,
      },
      { timeout: 1_500 },
    )
    await expect(relayer.start()).rejects.toThrow(/failed to start in time/)
    await relayer.stop()

    const calls = fs.readFileSync(callsFile, 'utf-8').trim().split('\n')
    expect(calls.filter((l) => l === 'create connection')).toHaveLength(1)
    expect(calls).not.toContain('query connections')
  })

  it('reuses open connection/channel using whole-token matching', async () => {
    const binary = fakeHermes(`
      if (cmd === 'create client') { console.log('07-tendermint-1'); process.exit(0); }
      if (cmd === 'create connection' || cmd === 'create channel') process.exit(1);
      if (cmd === 'query connections') { console.log('connection-1 connection-10'); process.exit(0); }
      if (cmd === 'query connection') {
        const id = sub[sub.indexOf('--connection') + 1];
        console.log(id === 'connection-10' ? 'STATE_OPEN 07-tendermint-10' : 'STATE_OPEN 07-tendermint-1');
        process.exit(0);
      }
      if (cmd === 'query channels') { console.log('channel-1 channel-2'); process.exit(0); }
      if (cmd === 'query channel') {
        const id = sub[sub.indexOf('--channel') + 1];
        console.log(id === 'channel-2' ? 'STATE_OPEN connection-10 transfer' : 'STATE_OPEN connection-1 transfer');
        process.exit(0);
      }
    `)

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandRetries: 0,
        commandRetryDelayMs: 10,
        readyGraceMs: 50,
      },
      { messageBuffer: 100, timeout: 10_000 },
    )
    await relayer.start()
    const joined = relayer.messages.get().join('')
    expect(joined).toContain('reused connection id: connection-1')
    expect(joined).toContain('reused channel id: channel-1')
    await relayer.stop()
  })

  it('rejects startup if Hermes exits during the post-ready grace delay', async () => {
    const binary = fakeHermes(`
      if (sub[0] === 'start') { console.log('Hermes has started'); setTimeout(() => process.exit(42), 50); return; }
    `)
    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test',
        commandRetries: 0,
        readyGraceMs: 250,
      },
      { timeout: 10_000 },
    )
    await expect(relayer.start()).rejects.toThrow(/hermes exited with code 42/)
  })
})
