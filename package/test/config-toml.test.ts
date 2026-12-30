import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parse } from 'smol-toml'
import { afterEach, describe, expect, it } from 'vite-plus/test'
import { patchToml } from '../src/cosmos/toml.js'

describe('typed TOML config patching', () => {
  const directories: string[] = []
  afterEach(() => {
    for (const directory of directories.splice(0))
      fs.rmSync(directory, { recursive: true, force: true })
  })

  function config(contents: string) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'starskiff-config-'))
    directories.push(directory)
    const file = path.join(directory, 'app.toml')
    fs.writeFileSync(file, contents)
    return file
  }

  const optionalDefaults = {
    'grpc.address': '0.0.0.0:19090',
    'grpc-web.address': '0.0.0.0:19091',
    'minimum-gas-prices': '0stake',
  }

  it('skips absent optional defaults (including removed gRPC sections such as Sei v6.8+) without failing', () => {
    const file = config('[api]\naddress = "tcp://localhost:1317"\n[grpc-web]\nenable = true\n')
    patchToml(file, { 'api.address': 'tcp://0.0.0.0:11317' }, 'seid', optionalDefaults)
    const parsed = parse(fs.readFileSync(file, 'utf8')) as any
    expect(parsed.api.address).toBe('tcp://0.0.0.0:11317')
    expect(parsed.grpc).toBeUndefined()
    expect(parsed['grpc-web']).toEqual({ enable: true })
  })

  it('patches present optional defaults and lets required values override them', () => {
    const file = config('[grpc-web]\naddress = "localhost:9091"\n')
    patchToml(file, {}, 'legacy', optionalDefaults)
    expect((parse(fs.readFileSync(file, 'utf8')) as any)['grpc-web'].address).toBe('0.0.0.0:19091')

    patchToml(file, { 'grpc-web.address': '127.0.0.1:29091' }, 'legacy', optionalDefaults)
    expect((parse(fs.readFileSync(file, 'utf8')) as any)['grpc-web'].address).toBe(
      '127.0.0.1:29091',
    )
  })

  it('fails fast when required keys are missing (including drifted layouts or typos)', () => {
    const file = config('[grpc-web]\nenable = true\n')
    expect(() =>
      patchToml(
        file,
        { 'api.address': 'tcp://localhost:1317', 'grpc-web.address': 'localhost:9091' },
        'marood',
        optionalDefaults,
      ),
    ).toThrow(/missing TOML key\(s\): api\.address, grpc-web\.address/)
  })

  it('serializes numbers, booleans, strings, arrays, nested sections, and 64-bit integers cleanly', () => {
    const file = config(
      [
        'mode = "full"',
        'max_int = 9223372036854775807',
        '[evm]',
        'http_enabled = false',
        'http_port = 8545',
        '[json-rpc]',
        'api = ["eth", "net"]',
        '[telemetry.prometheus]',
        'enabled = false',
      ].join('\n'),
    )

    patchToml(
      file,
      {
        mode: 'validator',
        'evm.http_enabled': true,
        'evm.http_port': 18545,
        'json-rpc.api': ['eth', 'net', 'web3', 'debug'],
        'telemetry.prometheus.enabled': true,
      },
      'seid',
    )

    const raw = fs.readFileSync(file, 'utf8')
    expect(raw).toContain('http_port = 18545')
    expect(raw).toContain('max_int = 9223372036854775807')

    const parsed = parse(raw, { integersAsBigInt: 'asNeeded' }) as any
    expect(parsed.mode).toBe('validator')
    expect(parsed.max_int).toBe(9223372036854775807n)
    expect(parsed.evm.http_enabled).toBe(true)
    expect(parsed.evm.http_port).toBe(18545)
    expect(parsed['json-rpc'].api).toEqual(['eth', 'net', 'web3', 'debug'])
    expect(parsed.telemetry.prometheus.enabled).toBe(true)
  })
})
