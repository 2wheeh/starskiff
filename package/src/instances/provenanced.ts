import * as Cosmos from '../cosmos/index.js'

/** Official Provenance v1.32.1 image (linux/amd64 and linux/arm64). */
export const PROVENANCED_DEFAULT_IMAGE =
  'provenanceio/provenance@sha256:58b18dda5c70875386654ae45e8bdf266451b57c64afda64d2602624af9d6b34'

/** An ephemeral Provenance chain, with HASH denominated in nhash (9 decimals). */
export const provenanced = Cosmos.define({
  name: 'provenanced',
  binary: 'provenanced',
  defaultImage: PROVENANCED_DEFAULT_IMAGE,
  defaults: {
    chainId: 'pio-mainnet-1',
    denom: 'nhash',
    prefix: 'pb',
    decimals: 9,
    derivation: { type: 'cosmos', hdPath: "m/44'/505'/0'/0/0" },
  },
  genesis: {
    beforeGentx(genesis, { feeDenom }) {
      // init mixes Provenance's nhash deposit with the SDK's stake default
      // for expedited proposals. Keep the expedited deposit larger.
      const gov = genesis.app_state.gov?.params
      const minAmount = gov?.min_deposit?.[0]?.amount
      if (gov && minAmount) {
        gov.expedited_min_deposit = [
          { denom: feeDenom, amount: (BigInt(minAmount) * 5n).toString() },
        ]
      }
    },
  },
})

export type ProvenancedParameters = NonNullable<Parameters<typeof provenanced>[0]>
