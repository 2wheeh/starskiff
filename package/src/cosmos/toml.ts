import fs from 'node:fs'
import path from 'node:path'
import { parse, stringify } from 'smol-toml'
import type { TomlPatch, TomlValue } from './types.js'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isTable(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function locateKey(
  root: Record<string, unknown>,
  dottedKey: string,
): { parent: Record<string, unknown>; leaf: string } | undefined {
  const segments = dottedKey.split('.')
  if (segments.some((segment) => segment === '' || FORBIDDEN_KEYS.has(segment))) {
    return undefined
  }

  let current: Record<string, unknown> = root
  for (let i = 0; i < segments.length - 1; i++) {
    const next = current[segments[i]]
    if (!isTable(next)) return undefined
    current = next
  }

  const leaf = segments[segments.length - 1]
  if (!Object.prototype.hasOwnProperty.call(current, leaf)) return undefined
  return { parent: current, leaf }
}

function cloneTomlValue(value: TomlValue): unknown {
  return Array.isArray(value) ? [...value] : value
}

/**
 * Patches a Cosmos TOML configuration file (`config.toml` or `app.toml`) using
 * a real TOML parser.
 *
 * - `optionalDefaults` are applied only when the target key already exists in
 *   the generated config template (tolerates SDK layout differences such as
 *   legacy `grpc-web.address` or `pprof_laddr` vs `pprof-laddr`).
 * - `patches` are strictly required: any missing key fails fast with an
 *   actionable error instead of silently drifting into a startup timeout.
 */
export function patchToml(
  filePath: string,
  patches: TomlPatch,
  binary: string,
  optionalDefaults: TomlPatch = {},
): void {
  const source = fs.readFileSync(filePath, 'utf-8')
  const document = parse(source, { integersAsBigInt: 'asNeeded' }) as Record<string, unknown>

  for (const [key, value] of Object.entries(optionalDefaults)) {
    if (value === undefined) continue
    const target = locateKey(document, key)
    if (target) target.parent[target.leaf] = cloneTomlValue(value)
  }

  const missing: string[] = []
  for (const [key, value] of Object.entries(patches)) {
    if (value === undefined) continue
    const target = locateKey(document, key)
    if (!target) {
      missing.push(key)
      continue
    }
    target.parent[target.leaf] = cloneTomlValue(value)
  }

  if (missing.length > 0) {
    throw new Error(
      `[starskiff:${binary}] ${path.basename(filePath)}: missing TOML key(s): ${missing.join(', ')} ` +
      '(SDK config layout may have drifted)',
    )
  }

  fs.writeFileSync(filePath, stringify(document))
}
