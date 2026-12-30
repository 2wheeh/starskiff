import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'

/** Official Sei v6.8.1 multi-arch image, pinned by digest. */
export const SEID_DEFAULT_IMAGE =
  'ghcr.io/sei-protocol/sei@sha256:c5db874367a3a8f31af5208d639bf1473b0e78e642adadffaa4f73f0cb9aedee'

const PUBLIC_SEI_CHAIN_IDS = new Set(['pacific-1', 'atlantic-2', 'arctic-1'])

/** An ephemeral Sei chain using native Cosmos secp256k1 accounts and EVM RPC. */
export const seid = Cosmos.define({
  name: 'seid',
  binary: 'seid',
  defaultImage: SEID_DEFAULT_IMAGE,
  genesisCommand: [],
  defaults: {
    chainId: 'starskiff-sei-1',
    denom: 'usei',
    prefix: 'sei',
  },
  validate({ chainId }) {
    if (PUBLIC_SEI_CHAIN_IDS.has(chainId)) {
      throw new Error(
        'Sei embeds public-network genesis for this chainId. Use a local chain ID such as starskiff-sei-1.',
      )
    }
  },
  configToml: { mode: 'validator', 'p2p.bootstrap-peers': '' },
  genesis: {
    beforeGentx(genesis) {
      if (genesis.app_state.staking?.params) {
        genesis.app_state.staking.params.max_voting_power_ratio = '1.000000000000000000'
      }
    },
    afterGentx(genesis) {
      // Sei's Tendermint fork selects its initial consensus participants from
      // this top-level list; collect-gentxs leaves it empty.
      const genTxs = (genesis.app_state.genutil?.gen_txs ?? []) as {
        body: {
          messages: {
            pubkey: { key: string }
            value: { amount: string }
            description: { moniker: string }
          }[]
        }
      }[]
      genesis.validators = genTxs.flatMap((tx) =>
        tx.body.messages.map((msg) => ({
          pub_key: { type: 'tendermint/PubKeyEd25519', value: msg.pubkey.key },
          power: (BigInt(msg.value.amount) / 1_000_000n).toString(),
          name: msg.description.moniker,
        })),
      )
    },
  },
}).extend(
  Evm.endpoint({
    chainId: 713714,
    appToml: (port) => ({
      'evm.http_enabled': true,
      'evm.http_port': port,
      'evm.ws_enabled': false,
    }),
    appTomlKeys: ['evm.http_port'],
  }),
)

export type SeidParameters = NonNullable<Parameters<typeof seid>[0]>
