import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/**
 * Official XRPL EVM v11.5.0 node image (Peersyst), pinned by immutable digest.
 * linux/amd64 only; on arm64 hosts pre-pull with `--platform linux/amd64` or pass `binary`.
 */
export const XRPLEVM_DEFAULT_IMAGE =
  'peersyst/exrp@sha256:6d485c2837816c3dcd1a9c950d014d04c15b8274726c98bbd49e0f1f7906d588'

/** Default active static precompiles mirroring XRPL EVM mainnet (`xrplevm_1440000-1`). */
export const XRPLEVM_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000100', // P256
  '0x0000000000000000000000000000000000000400', // Bech32
  '0x0000000000000000000000000000000000000804', // Bank
  '0x0000000000000000000000000000000000000805', // Gov
]

const encodeInitialHeight = Cosmos.extension<{}>(({ plan }) => {
  // exrpd reads genesis through CometBFT's GenesisDoc parser, which requires
  // int64 fields to be string-encoded. SDK commands and numeric user patches
  // can leave `initial_height` as a JSON number, so re-encode it last.
  plan.afterGentx(
    (genesis) => {
      genesis.initial_height = String(genesis.initial_height ?? '1')
    },
    { afterUserPatch: true },
  )
})

/**
 * Defines an xrplevm (XRPL EVM sidechain) instance — cosmos/evm, 18-decimal `axrp`,
 * `ethm` prefix, mainnet-matching `eth_chainId` 1440000.
 */
export const xrplevm = Cosmos.define({
  name: 'xrplevm',
  binary: 'exrpd',
  defaultImage: XRPLEVM_DEFAULT_IMAGE,
  defaults: {
    chainId: 'xrplevm_1440000-1',
    denom: 'axrp',
    prefix: 'ethm',
    decimals: 18,
  },
})
  .extend(
    Evm.cosmos({
      precompiles: XRPLEVM_DEFAULT_PRECOMPILES,
      chainId: ({ chainId }) => Number((chainId.match(/_(\d+)-/) ?? [])[1] ?? 1440000),
    }),
  )
  .extend(encodeInitialHeight)
  .withMeta({ defaultPrecompiles: XRPLEVM_DEFAULT_PRECOMPILES })

export type XrplevmParameters = NonNullable<Parameters<typeof xrplevm>[0]>
