import type { ChainContext, Genesis, GenesisHook } from './types.js'

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

/**
 * Recursively merges plain objects into `target`; arrays and primitives replace
 * the existing value so Cosmos genesis lists (e.g. `min_deposit`, precompiles)
 * are never accidentally concatenated.
 */
export function deepMergeGenesis<T extends Record<string, unknown>>(
  target: T,
  patch: Record<string, unknown>,
): T {
  for (const [key, value] of Object.entries(patch)) {
    if (FORBIDDEN_KEYS.has(key) || value === undefined) continue
    const existing = target[key]
    if (isPlainObject(value) && isPlainObject(existing)) {
      deepMergeGenesis(existing, value)
    } else if (isPlainObject(value)) {
      target[key as keyof T] = deepMergeGenesis({}, value) as T[keyof T]
    } else if (Array.isArray(value)) {
      target[key as keyof T] = structuredClone(value) as T[keyof T]
    } else {
      target[key as keyof T] = value as T[keyof T]
    }
  }
  return target
}

/** Applies a declarative object patch or callback patch (returning `Genesis | void`). */
export function applyGenesisPatch(
  genesis: Genesis,
  patch: GenesisHook,
  context?: ChainContext,
): Genesis {
  if (typeof patch === 'function') {
    const next = patch(genesis, context!)
    return next === undefined ? genesis : next
  }
  return deepMergeGenesis(genesis, patch as Record<string, unknown>)
}

/** Computes decimal-scaled validator funding and self-delegation defaults. */
export function defaultValidatorAmounts(decimals: number): {
  balance: string
  stake: string
} {
  if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new Error(`Invalid decimals=${decimals}: expected an integer between 0 and 36.`)
  }
  const unit = 10n ** BigInt(decimals)
  return {
    balance: (100_000n * unit).toString(),
    stake: (10_000n * unit).toString(),
  }
}

/**
 * Patches common denom fields across Cosmos SDK versions, distinguishing
 * staking/bond denom from fee/governance denom for split-denom chains.
 */
export function patchDenom(genesis: Genesis, bondDenom: string, feeDenom: string): Genesis {
  if (genesis.app_state.staking?.params) {
    genesis.app_state.staking.params.bond_denom = bondDenom
    if (genesis.app_state.staking.params.key_rotation_fee) {
      genesis.app_state.staking.params.key_rotation_fee.denom = bondDenom
    }
  }
  if (genesis.app_state.mint?.params) {
    genesis.app_state.mint.params.mint_denom = bondDenom
  }
  if (genesis.app_state.crisis?.constant_fee) {
    genesis.app_state.crisis.constant_fee.denom = feeDenom
  }
  if (genesis.app_state.gov?.deposit_params?.min_deposit?.[0]) {
    genesis.app_state.gov.deposit_params.min_deposit[0].denom = feeDenom
  } else if (genesis.app_state.gov?.params?.min_deposit?.[0]) {
    genesis.app_state.gov.params.min_deposit[0].denom = feeDenom
  }
  if (genesis.app_state.gov?.params?.expedited_min_deposit?.[0]) {
    genesis.app_state.gov.params.expedited_min_deposit[0].denom = feeDenom
  }
  return genesis
}
