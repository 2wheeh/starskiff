import * as Cosmos from '../cosmos/index.js'

/** Official THORChain mainnet v3.22.4 image (linux/amd64; arm64 needs emulation). */
export const THORNODE_DEFAULT_IMAGE =
  'registry.gitlab.com/thorchain/thornode@sha256:2ad2c48ff3e4e7c02fbf5791c4f6200376b09911eb3d8fa1840dc3605f90c2bb'

/** A single-validator THORChain node. External chains, vault signing and Bifrost are not started. */
export const thornode = Cosmos.define({
  name: 'thornode',
  binary: 'thornode',
  defaultImage: THORNODE_DEFAULT_IMAGE,
  omit: ['denom', 'prefix', 'validatorStake', 'extraValidators'],
  defaults: {
    chainId: 'thorchain-1',
    denom: 'rune',
    prefix: 'thor',
    derivation: { type: 'cosmos', hdPath: "m/44'/931'/0'/0/0" },
  },
  validate({ denom, feeDenom, prefix }) {
    if (denom !== 'rune' || feeDenom !== 'rune' || prefix !== 'thor') {
      throw new Error(
        `thornode: denom ("rune"), feeDenom ("rune"), and prefix ("thor") cannot be changed; got denom="${denom}", feeDenom="${feeDenom}", prefix="${prefix}".`,
      )
    }
  },
  runtime: ({ homeDir }) => ({
    // THORChain otherwise prompts for signer credentials even when only
    // starting its API server. Keep this local fixture non-interactive.
    environment: {
      CHAIN_HOME_FOLDER: homeDir,
      SIGNER_NAME: 'validator',
      SIGNER_PASSWD: 'starskiff',
    },
  }),
  appToml: { 'ebifrost.enabled': false },
  async validators({ genesis, run }) {
    const address = (
      await run(['keys', 'show', 'validator', '-a', '--keyring-backend', 'test'])
    ).stdout.trim()
    const pubkey = (await run(['keys', 'show', 'validator', '-p', '--keyring-backend', 'test']))
      .stdout
    const consensus = (await run(['tendermint', 'show-validator'])).stdout
    const secp256k1 = (await run(['pubkey'], { input: pubkey })).stdout.trim()
    const ed25519 = (await run(['pubkey'], { input: consensus })).stdout.trim()
    const validatorConsPubKey = (
      await run(['pubkey', '--bech', 'cons'], { input: consensus })
    ).stdout.trim()
    const version = (await run(['version'])).stdout.trim().replace(/^v/, '')

    genesis.app_state.thorchain!.node_accounts = [
      {
        node_address: address,
        version,
        ip_address: '127.0.0.1',
        status: 'Active',
        bond: '0',
        active_block_height: '0',
        bond_address: address,
        signer_membership: [],
        validator_cons_pub_key: validatorConsPubKey,
        pub_key_set: { secp256k1, ed25519 },
      },
    ]
    // THORChain uses its own send message instead of the SDK bank send.
    genesis.app_state.bank!.params!.default_send_enabled = false
  },
})

export type ThornodeParameters = NonNullable<Parameters<typeof thornode>[0]>
