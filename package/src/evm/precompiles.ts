import { keccak_256 } from '@noble/hashes/sha3.js'

const addressPattern = /^(0x|0X)?[0-9a-fA-F]{40}$/

/**
 * EIP-55 checksum-cases a hex address: keccak-256 the lowercase ascii hex
 * digits (no `0x`), uppercase each letter whose checksum nibble is >= 8.
 * Idempotent. Requires exactly 40 hex digits (optional `0x`/`0X` prefix) —
 * anything else throws rather than silently "checksumming" garbage.
 */
export function toChecksumAddress(address: string): `0x${string}` {
  if (!addressPattern.test(address)) {
    throw new Error(
      `toChecksumAddress: "${address}" is not a 40-hex-digit address (optionally 0x-prefixed).`,
    )
  }

  const hex = (
    address.startsWith('0x') || address.startsWith('0X') ? address.slice(2) : address
  ).toLowerCase()
  const hash = keccak_256(Buffer.from(hex, 'ascii'))
  const chars = hex.split('')

  for (let i = 0; i < 40; i += 2) {
    const byte = hash[i >> 1]!
    if (byte >> 4 >= 8) chars[i] = chars[i]!.toUpperCase()
    if ((byte & 0x0f) >= 8) chars[i + 1] = chars[i + 1]!.toUpperCase()
  }

  return `0x${chars.join('')}`
}

/**
 * Normalizes an `active_static_precompiles` list to the form cosmos-evm
 * genesis validation requires: EIP-55 checksummed (case-sensitive activation
 * comparison against `address.String()`) and plain-sorted (`slices.IsSorted`).
 */
export function normalizeActiveStaticPrecompiles(precompiles: readonly string[]): string[] {
  return precompiles.map((address) => toChecksumAddress(address)).sort()
}
