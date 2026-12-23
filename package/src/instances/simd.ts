import * as Cosmos from '../cosmos/index.js'

/**
 * Official Cosmos SDK simapp image. Pinned to a MINOR line (`v0.55`), not a
 * patch — `ghcr.io/cosmos/simapp` only tags minor lines. Used unless the
 * caller opts into a binary.
 */
export const SIMD_DEFAULT_IMAGE = 'ghcr.io/cosmos/simapp:v0.55'

/**
 * Defines a simd (Cosmos SDK simapp) instance.
 *
 * Container-first on the official simapp image (`Instance.simd.defaultImage`) —
 * pass `binary` to run a local executable or `image` to bind your own.
 */
export const simd = Cosmos.define({
  name: 'simd',
  binary: 'simd',
  defaultImage: SIMD_DEFAULT_IMAGE,
})

export type SimdParameters = NonNullable<Parameters<typeof simd>[0]>
