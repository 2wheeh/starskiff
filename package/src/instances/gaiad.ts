import * as Cosmos from '../cosmos/index.js'

/**
 * Official Cosmos Hub image, pinned to the version running on mainnet
 * (`cosmoshub-4`). amd64-only: arm64 hosts must pre-pull with
 * `docker pull --platform linux/amd64 ghcr.io/cosmos/gaia:v29.2.1`.
 */
export const GAIAD_DEFAULT_IMAGE = 'ghcr.io/cosmos/gaia:v29.2.1'

/**
 * Defines a gaiad (Cosmos Hub) instance with IBC and CosmWasm.
 * Patches feemarket genesis to align `fee_denom` and low gas prices for testing.
 */
export const gaiad = Cosmos.define({
  name: 'gaiad',
  binary: 'gaiad',
  defaultImage: GAIAD_DEFAULT_IMAGE,
  genesis: {
    beforeGentx(genesis, { feeDenom }) {
      const feemarket = genesis.app_state.feemarket
      if (feemarket) {
        feemarket.params.fee_denom = feeDenom
        feemarket.params.min_base_gas_price = '0.001000000000000000'
        feemarket.state.base_gas_price = '0.001000000000000000'
      }
    },
  },
})

export type GaiadParameters = NonNullable<Parameters<typeof gaiad>[0]>
