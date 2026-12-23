import { toChecksumAddress } from '../utils.js'

/**
 * Normalizes an `active_static_precompiles` list to the form cosmos-evm
 * genesis validation requires: EIP-55 checksummed (case-sensitive activation
 * comparison against `address.String()`) and plain-sorted (`slices.IsSorted`).
 */
export function normalizeActiveStaticPrecompiles(precompiles: readonly string[]): string[] {
  return precompiles.map((address) => toChecksumAddress(address)).sort()
}
