import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'smol-toml';
import type { Instance as CosmosInstance } from '../src/cosmos/types.js';
import { generateHermesConfig, hermes } from '../src/instances/hermes.js';

function fakeChain(overrides: Partial<CosmosInstance> = {}): CosmosInstance {
  return {
    name: 'simd',
    host: 'localhost',
    port: 26657,
    grpcPort: 9090,
    apiPort: 1317,
    rpcUrl: 'http://localhost:26657',
    grpcUrl: 'http://localhost:9090',
    apiUrl: 'http://localhost:1317',
    chainId: 'chain-a-1',
    denom: 'stake',
    feeDenom: 'stake',
    prefix: 'cosmos',
    decimals: 6,
    derivation: { type: 'cosmos', hdPath: "m/44'/118'/0'/0/0" },
    status: 'started',
    messages: { clear() {}, get: () => [] },
    async start() {},
    async stop() {},
    async restart() {},
    on() {},
    off() {},
    async [Symbol.asyncDispose]() {},
    ...overrides,
  };
}

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFakeHermes(scriptBody: string): string {
  const dir = makeTempDir('starskiff-fake-hermes-');
  const scriptPath = path.join(dir, 'fake-hermes.mjs');
  fs.writeFileSync(
    scriptPath,
    `#!/usr/bin/env node\nimport fs from 'node:fs';\nimport path from 'node:path';\n(() => {\n${scriptBody}\n})();\n`,
    { mode: 0o755 },
  );
  return scriptPath;
}

function hasRealHermes(): boolean {
  try {
    execFileSync('hermes', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('generateHermesConfig', () => {
  it('generates semantically valid TOML for Cosmos and Ethermint chains', () => {
    const cosmosChain = fakeChain({
      chainId: 'wasm-1',
      host: '127.0.0.1',
      port: 26657,
      grpcPort: 9090,
      prefix: 'wasm',
      feeDenom: 'uwasm',
      derivation: { type: 'cosmos', hdPath: "m/44'/118'/0'/0/0" },
    });
    const evmChain = fakeChain({
      chainId: 'evmd_9001-1',
      host: 'localhost',
      port: 36657,
      grpcPort: 19090,
      prefix: 'ethm',
      feeDenom: 'aevmos',
      derivation: {
        type: 'ethermint',
        hdPath: "m/44'/60'/0'/0/0",
        pkTypeUrl: '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey',
      },
    });

    const toml = generateHermesConfig({
      chains: [cosmosChain, evmChain],
      gasPrice: '0.025',
      telemetryPort: 3123,
    });
    const parsed = parse(toml) as Record<string, any>;

    expect(parsed.global).toEqual({ log_level: 'info' });
    expect(parsed.mode).toEqual({
      clients: { enabled: true, refresh: true, misbehaviour: false },
      connections: { enabled: false },
      channels: { enabled: false },
      packets: { enabled: true, clear_interval: 100, clear_on_start: true, tx_confirmation: false },
    });
    expect(parsed.rest).toEqual({ enabled: false, host: '127.0.0.1', port: 3000 });
    expect(parsed.telemetry).toEqual({ enabled: false, host: '127.0.0.1', port: 3123 });
    expect(parsed.chains).toHaveLength(2);

    expect(parsed.chains[0]).toMatchObject({
      id: 'wasm-1',
      type: 'CosmosSdk',
      rpc_addr: 'http://127.0.0.1:26657',
      grpc_addr: 'http://127.0.0.1:9090',
      event_source: { mode: 'push', url: 'ws://127.0.0.1:26657/websocket', batch_delay: '500ms' },
      account_prefix: 'wasm',
      gas_price: { price: 0.025, denom: 'uwasm' },
      trust_threshold: { numerator: '1', denominator: '3' },
      address_type: { derivation: 'cosmos' },
    });
    expect(parsed.chains[0].address_type.proto_type).toBeUndefined();

    expect(parsed.chains[1]).toMatchObject({
      id: 'evmd_9001-1',
      rpc_addr: 'http://localhost:36657',
      grpc_addr: 'http://localhost:19090',
      event_source: { mode: 'push', url: 'ws://localhost:36657/websocket', batch_delay: '500ms' },
      account_prefix: 'ethm',
      gas_price: { price: 0.025, denom: 'aevmos' },
      address_type: {
        derivation: 'ethermint',
        proto_type: { pk_type: '/cosmos.evm.crypto.v1.ethsecp256k1.PubKey' },
      },
    });
  });

  it('serializes integer and zero gasPrice values as TOML numbers', () => {
    const chain = fakeChain();
    for (const [input, expected] of [['0', 0], ['1', 1], ['0.001', 0.001]] as const) {
      const parsed = parse(generateHermesConfig({ chains: [chain], gasPrice: input, telemetryPort: 3001 })) as any;
      expect(parsed.chains[0].gas_price.price).toBe(expected);
      expect(typeof parsed.chains[0].gas_price.price).toBe('number');
    }
  });

  it('rejects invalid or negative gasPrice values', () => {
    const chain = fakeChain();
    for (const invalid of ['', '   ', 'abc', '0.025stake', '-0.1', 'Infinity', 'NaN']) {
      expect(() => generateHermesConfig({ chains: [chain], gasPrice: invalid, telemetryPort: 3001 })).toThrow(
        /Invalid Hermes gasPrice/,
      );
    }
  });

  it('properly escapes quotes and special characters in chain metadata', () => {
    const chain = fakeChain({
      chainId: `chain'with"quotes\\and\nline`,
      feeDenom: `u'denom"`,
      prefix: `pre'fix`,
    });

    const parsed = parse(generateHermesConfig({ chains: [chain], gasPrice: '0.025', telemetryPort: 3001 })) as any;
    expect(parsed.chains[0].id).toBe(`chain'with"quotes\\and\nline`);
    expect(parsed.chains[0].gas_price.denom).toBe(`u'denom"`);
    expect(parsed.chains[0].account_prefix).toBe(`pre'fix`);
  });

  it.skipIf(!hasRealHermes())('passes `hermes config validate` against the installed binary', () => {
    const dir = makeTempDir('starskiff-hermes-validate-');
    const configPath = path.join(dir, 'config.toml');
    fs.writeFileSync(
      configPath,
      generateHermesConfig({
        chains: [
          fakeChain({ chainId: 'alpha-1', port: 26657, grpcPort: 9090 }),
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
    );

    const output = execFileSync('hermes', ['--config', configPath, 'config', 'validate'], {
      encoding: 'utf-8',
    });
    expect(output).toMatch(/SUCCESS configuration is valid/i);
  });
});

describe('Instance.hermes async setup and lifecycle', () => {
  const chainA = fakeChain({ chainId: 'chain-a-1', port: 26657, grpcPort: 9090 });
  const chainB = fakeChain({ chainId: 'chain-b-1', port: 36657, grpcPort: 19090 });

  it('streams ANSI-stripped handshake progress, completes setup, and cleans up on stop', async () => {
    const stateDir = makeTempDir('starskiff-hermes-state-');
    const logPath = path.join(stateDir, 'calls.log');
    const configRecordPath = path.join(stateDir, 'config-path.txt');

    const binary = writeFakeHermes(`
      const args = process.argv.slice(2);
      const configIdx = args.indexOf('--config');
      const configPath = configIdx >= 0 ? args[configIdx + 1] : '';
      const sub = args.slice(configIdx >= 0 ? configIdx + 2 : 0);
      fs.appendFileSync(${JSON.stringify(logPath)}, sub.join(' ') + '\\n');
      fs.writeFileSync(${JSON.stringify(configRecordPath)}, configPath);

      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('SUCCESS CreateClient(07-tendermint-0)');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'connection') {
        process.stdout.write('\\u001b[32mOpenInitConnection\\u001b[0m\\n');
        process.stderr.write('\\u001b[33mOpenTryConnection\\u001b[0m\\n');
        process.stdout.write('OpenAckConnection\\nOpenConfirmConnection\\n');
        process.stdout.write('SUCCESS Connection { connection-0 }\\n');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'channel') {
        process.stdout.write('\\u001b[36mOpenInitChannel\\u001b[0m\\nOpenConfirmChannel\\n');
        process.exit(0);
      }
      if (sub[0] === 'start') {
        console.log('Hermes has started');
        setInterval(() => {}, 1000);
        process.on('SIGTERM', () => process.exit(0));
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic words',
        commandRetries: 0,
      },
      { messageBuffer: 100, timeout: 10_000 },
    );

    const messages: string[] = [];
    relayer.on('message', (msg) => messages.push(msg));

    await relayer.start();
    const configPath = fs.readFileSync(configRecordPath, 'utf-8');
    const homeDir = path.dirname(configPath);
    expect(fs.existsSync(configPath)).toBe(true);

    const joined = messages.join('');
    expect(joined).toContain('progress: connection handshake Init');
    expect(joined).toContain('progress: connection handshake Try');
    expect(joined).toContain('progress: connection handshake Ack');
    expect(joined).toContain('progress: connection handshake Confirm');
    expect(joined).toContain('summary: connection handshake init=1, try=1, ack=1, confirm=1');
    expect(joined).toContain('progress: channel handshake Confirm (init=1, try=0, ack=0, confirm=1)');

    await relayer.stop();
    expect(fs.existsSync(homeDir)).toBe(false);
  });

  it('kills a SIGTERM-ignoring setup command on commandTimeoutMs and retries', async () => {
    const stateDir = makeTempDir('starskiff-hermes-timeout-');
    const counterPath = path.join(stateDir, 'attempts.txt');

    const binary = writeFakeHermes(`
      const args = process.argv.slice(2);
      const sub = args.slice(2);
      if (sub[0] === 'health-check') {
        const count = fs.existsSync(${JSON.stringify(counterPath)})
          ? Number(fs.readFileSync(${JSON.stringify(counterPath)}, 'utf-8')) + 1
          : 1;
        fs.writeFileSync(${JSON.stringify(counterPath)}, String(count));
        if (count === 1) {
          process.on('SIGTERM', () => {});
          setInterval(() => {}, 1000);
          return;
        }
      }
      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('07-tendermint-0');
      } else if (sub[0] === 'create' && sub[1] === 'connection') {
        console.log('connection-0');
      } else if (sub[0] === 'start') {
        console.log('Hermes has started');
        setInterval(() => {}, 1000);
        process.on('SIGTERM', () => process.exit(0));
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandTimeoutMs: 500,
        commandRetries: 1,
        commandRetryDelayMs: 20,
      },
      { timeout: 15_000 },
    );

    await relayer.start();
    expect(Number(fs.readFileSync(counterPath, 'utf-8'))).toBe(2);
    await relayer.stop();
  });

  it('cancels a hung SIGTERM-ignoring setup command when instance timeout expires and cleans up homeDir', async () => {
    const stateDir = makeTempDir('starskiff-hermes-abort-');
    const pidPath = path.join(stateDir, 'child.pid');
    const homeRecordPath = path.join(stateDir, 'home.txt');

    const binary = writeFakeHermes(`
      const args = process.argv.slice(2);
      const configPath = args[1];
      const sub = args.slice(2);
      fs.writeFileSync(${JSON.stringify(homeRecordPath)}, path.dirname(configPath));
      if (sub[0] === 'keys') {
        fs.writeFileSync(${JSON.stringify(pidPath)}, String(process.pid));
        process.on('SIGTERM', () => {});
        setInterval(() => {}, 1000);
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandTimeoutMs: 30_000,
        commandRetries: 3,
        commandRetryDelayMs: 10_000,
      },
      { timeout: 600 },
    );

    const start = Date.now();
    await expect(relayer.start()).rejects.toThrow(/failed to start in time/);
    expect(Date.now() - start).toBeLessThan(3000);

    // Wait briefly for stopCleanupOperation to finish joining the killed setup child.
    await relayer.stop();

    const pid = Number(fs.readFileSync(pidPath, 'utf-8'));
    expect(() => process.kill(pid, 0)).toThrow();
    const homeDir = fs.readFileSync(homeRecordPath, 'utf-8');
    expect(fs.existsSync(homeDir)).toBe(false);
  });

  it('cancels during retry delay without running recovery queries or extra attempts', async () => {
    const stateDir = makeTempDir('starskiff-hermes-retry-abort-');
    const callsPath = path.join(stateDir, 'calls.log');

    const binary = writeFakeHermes(`
      const args = process.argv.slice(2);
      const sub = args.slice(2);
      fs.appendFileSync(${JSON.stringify(callsPath)}, sub.join(' ') + '\\n');
      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('07-tendermint-0');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'connection') {
        console.error('transient rpc failure');
        process.exit(1);
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandRetries: 5,
        commandRetryDelayMs: 10_000,
      },
      { timeout: 1_500 },
    );

    const start = Date.now();
    await expect(relayer.start()).rejects.toThrow(/failed to start in time/);
    expect(Date.now() - start).toBeLessThan(4000);
    await relayer.stop();

    const calls = fs.readFileSync(callsPath, 'utf-8').trim().split('\n');
    expect(calls.filter((line) => line.startsWith('create connection'))).toHaveLength(1);
    expect(calls.some((line) => line.startsWith('query connections'))).toBe(false);
  });

  it('reuses existing open connection and channel when creation fails', async () => {
    const binary = writeFakeHermes(`
      const sub = process.argv.slice(4);
      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('07-tendermint-7');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'connection') {
        console.error('connection already exists');
        process.exit(1);
      }
      if (sub[0] === 'query' && sub[1] === 'connections') {
        console.log('connection-3');
        process.exit(0);
      }
      if (sub[0] === 'query' && sub[1] === 'connection' && sub[2] === 'end') {
        console.log('STATE_OPEN 07-tendermint-7');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'channel') {
        console.error('channel already exists');
        process.exit(1);
      }
      if (sub[0] === 'query' && sub[1] === 'channels') {
        console.log('channel-4');
        process.exit(0);
      }
      if (sub[0] === 'query' && sub[1] === 'channel' && sub[2] === 'end') {
        console.log('STATE_OPEN connection-3 transfer');
        process.exit(0);
      }
      if (sub[0] === 'start') {
        console.log('Hermes has started');
        setInterval(() => {}, 1000);
        process.on('SIGTERM', () => process.exit(0));
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandRetries: 0,
        commandRetryDelayMs: 10,
      },
      { messageBuffer: 100, timeout: 10_000 },
    );

    await relayer.start();
    const joined = relayer.messages.get().join('');
    expect(joined).toContain('reused connection id: connection-3');
    expect(joined).toContain('reused channel id: channel-4');
    await relayer.stop();
  });

  it('rejects startup if Hermes exits during the post-ready grace delay', async () => {
    const binary = writeFakeHermes(`
      const sub = process.argv.slice(4);
      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('07-tendermint-0');
        process.exit(0);
      }
      if (sub[0] === 'create' && sub[1] === 'connection') {
        console.log('connection-0');
        process.exit(0);
      }
      if (sub[0] === 'start') {
        console.log('Hermes has started');
        setTimeout(() => process.exit(42), 100);
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandRetries: 0,
      },
      { timeout: 10_000 },
    );

    await expect(relayer.start()).rejects.toThrow(/hermes exited with code 42/);
  });

  it('isolates attempts so a timed-out start cannot delete a retry home directory', async () => {
    const stateDir = makeTempDir('starskiff-hermes-retry-iso-');
    const attemptPath = path.join(stateDir, 'attempt.txt');
    const homesPath = path.join(stateDir, 'homes.log');

    const binary = writeFakeHermes(`
      const configPath = process.argv[3];
      const sub = process.argv.slice(4);
      if (sub[0] === 'health-check') {
        const count = fs.existsSync(${JSON.stringify(attemptPath)})
          ? Number(fs.readFileSync(${JSON.stringify(attemptPath)}, 'utf-8')) + 1
          : 1;
        fs.writeFileSync(${JSON.stringify(attemptPath)}, String(count));
        fs.appendFileSync(${JSON.stringify(homesPath)}, path.dirname(configPath) + '\\n');
        if (count === 1) {
          setInterval(() => {}, 1000);
          return;
        }
      }
      if (sub[0] === 'create' && sub[1] === 'client') {
        console.log('07-tendermint-0');
      } else if (sub[0] === 'create' && sub[1] === 'connection') {
        console.log('connection-0');
      } else if (sub[0] === 'start') {
        console.log('Hermes has started');
        setInterval(() => {}, 1000);
        process.on('SIGTERM', () => process.exit(0));
        return;
      }
      process.exit(0);
    `);

    const relayer = hermes(
      {
        binary,
        channels: [[chainA, chainB]],
        mnemonic: 'test mnemonic',
        commandRetries: 0,
      },
      { timeout: 3_500 },
    );

    await expect(relayer.start()).rejects.toThrow(/failed to start in time/);
    await relayer.stop();

    await relayer.start();

    const [firstHome, secondHome] = fs.readFileSync(homesPath, 'utf-8').trim().split('\n');
    expect(firstHome).not.toBe(secondHome);
    expect(fs.existsSync(firstHome)).toBe(false);
    expect(fs.existsSync(secondHome)).toBe(true);

    await relayer.stop();
    expect(fs.existsSync(secondHome)).toBe(false);
  });
});
