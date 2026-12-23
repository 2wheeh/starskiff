import * as Cosmos from '../cosmos/index.js'

/**
 * Official CosmWasm image, pinned to an exact release tag. Used unless the
 * caller opts into a binary.
 */
export const WASMD_DEFAULT_IMAGE = 'cosmwasm/wasmd:v0.80.0'

/**
 * Defines a wasmd (CosmWasm + IBC) instance.
 *
 * Container-first on `Instance.wasmd.defaultImage` — pass `binary` to run a
 * local executable or `image` to bind your own.
 */
export const wasmd = Cosmos.define({
  name: 'wasmd',
  binary: 'wasmd',
  defaultImage: WASMD_DEFAULT_IMAGE,
})

export type WasmdParameters = NonNullable<Parameters<typeof wasmd>[0]>
