import { keccak_256 } from '@noble/hashes/sha3.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

const addressPattern = /^(0x|0X)?[0-9a-fA-F]{40}$/

/**
 * EIP-55 checksum-cases a hex address: keccak-256 the lowercase ascii hex
 * digits (no `0x`), uppercase each letter whose checksum nibble is >= 8.
 * Idempotent. Requires exactly 40 hex digits (optional `0x`/`0X` prefix) —
 * anything else throws rather than silently "checksumming" garbage.
 */
export function toChecksumAddress(address: string): string {
  if (!addressPattern.test(address)) {
    throw new Error(`toChecksumAddress: "${address}" is not a 40-hex-digit address (optionally 0x-prefixed).`)
  }

  const hex = (address.startsWith('0x') || address.startsWith('0X') ? address.slice(2) : address).toLowerCase()
  const hashHex = bytesToHex(keccak_256(utf8ToBytes(hex)))

  let checksummed = ''
  for (let i = 0; i < hex.length; i++) {
    const char = hex[i]
    checksummed += /[a-f]/.test(char) && Number.parseInt(hashHex[i], 16) >= 8 ? char.toUpperCase() : char
  }
  return `0x${checksummed}`
}

/**
 * Normalizes an `active_static_precompiles` list to the form cosmos-evm
 * genesis validation requires: EIP-55 checksummed (case-sensitive activation
 * comparison against `address.String()`) and plain-sorted (`slices.IsSorted`).
 */
export function normalizeActiveStaticPrecompiles(precompiles: readonly string[]): string[] {
  return precompiles.map((address) => toChecksumAddress(address)).sort()
}
