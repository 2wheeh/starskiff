import fs from 'node:fs'
import path from 'node:path'
import * as Cosmos from '../cosmos/index.js'
import * as Evm from '../evm/index.js'
import type { RuntimeOptions } from '../runtime/types.js'
import { MAROO_PREINSTALLS, type EvmPreinstall } from './marood-preinstalls.js'

export type { EvmPreinstall }
export { MAROO_PREINSTALLS }

/** Network preset selector for marood instances. */
export type MaroodNetwork = 'mainnet' | 'testnet'

/** Chain identity + denom set selected by a {@link MaroodNetwork}. */
export type MaroodNetworkPreset = {
  /** EIP-155 EVM chain id, exposed as `eth_chainId`. */
  evmChainId: number
  /** Cosmos chain id. */
  chainId: string
  /** Staking/bond denom (gentx, `staking.params.bond_denom`). */
  bondDenom: string
  /** Fee + EVM denom (18 decimals; gov and `evm.params.evm_denom`). */
  feeDenom: string
  /** Display unit of the fee denom (exponent 18). */
  displayDenom: string
  /** Bank metadata symbol of the native currency. */
  symbol: string
  /** Bank metadata name of the native currency. */
  currencyName: string
}

/**
 * maroo network presets (`mainnet` 815 / `testnet` 450815 matching viem's `marooTestnet`).
 */
export const MAROO_NETWORKS: Record<MaroodNetwork, MaroodNetworkPreset> = {
  mainnet: {
    evmChainId: 815,
    chainId: 'maroo_815-1',
    bondDenom: 'amaroo',
    feeDenom: 'aokrw',
    displayDenom: 'okrw',
    symbol: 'OKRW',
    currencyName: 'OKRW Token',
  },
  testnet: {
    evmChainId: 450815,
    chainId: 'maroo_450815-1',
    bondDenom: 'atmaroo',
    feeDenom: 'atokrw',
    displayDenom: 'tokrw',
    symbol: 'tOKRW',
    currencyName: 'Testnet OKRW',
  },
}

/** Default active static precompiles for marood (without Vesting, ICS20, Bank, ICS02; P256 is native in Osaka). */
export const MAROO_DEFAULT_PRECOMPILES: readonly string[] = [
  '0x0000000000000000000000000000000000000400', // Bech32
  '0x0000000000000000000000000000000000000800', // Staking
  '0x0000000000000000000000000000000000000801', // Distribution
  '0x0000000000000000000000000000000000000805', // Gov
  '0x0000000000000000000000000000000000000806', // Slashing
  '0x1000000000000000000000000000000000000001', // OKRW
  '0x1000000000000000000000000000000000000005', // PCL
  '0x1000000000000000000000000000000000000009', // EAS
  '0x100000000000000000000000000000000000000A', // Agent
  '0x100000000000000000000000000000000000000b', // Privacy
]

const MAROO_AGENT_IDENTITY_REGISTRY = 'maroo1sqzqqqqqqqqqqqqqqqqqqqqqqqqqqqqplfm99t'
const MAROO_AGENT_REPUTATION_REGISTRY = 'maroo1sqzqqqqqqqqqqqqqqqqqqqqqqqqqqqqz36wnt5'
const MAROO_EAS_SCHEMA_REGISTRY_CONTRACT = 'maroo1zqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqxckxhzt'
const MAROO_EAS_CONTRACT = 'maroo1zqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq89qjzle'
const MAROO_EAS_INDEXER_CONTRACT = 'maroo1zqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqg6dp7qp'

/** Default ERC-4337 v0.6, v0.8, and v0.9 entrypoints, in bech32. */
export const MAROO_DEFAULT_PCL_ENTRYPOINTS: readonly string[] = [
  'maroo1tlcn049slhx5nh9rp3702ljh3gpx6fufd52r78',
  'maroo1gvmssnv7y40lqupyv88c39wwnca4luggmf5lq0',
  'maroo1gvmsjqymsvc0mgerz803c2h6gqhd35qfx3tslf',
]

export type MaroodPrivacyZkArtifacts = {
  /** Absolute host directory containing a Clairveil v0.6.1 audit-field bundle. */
  directory: string
}

export type MaroodDomainParameters = {
  /**
   * Absolute host path to a fresh Privacy GenesisStateV4 JSON file.
   * Its audit PoP must bind to this instance's chainId and initial height 1;
   * its native asset must use the selected network's fee denom.
   */
  privacyGenesis: string
  /** External Clairveil v0.6.1 audit-field artifacts directory (omit for self-contained images). */
  privacyZkArtifacts?: MaroodPrivacyZkArtifacts
  /** Network preset selecting chain ids and denoms. @default "testnet" */
  network?: MaroodNetwork
  /** Contracts preinstalled at genesis (`evm.preinstalls`). Pass `[]` to disable. */
  preinstalls?: readonly EvmPreinstall[]
  /** Bech32 address for `pcl.params.policy_admin` and Privacy contract-policy owner. */
  policyAdmin?: string
  /** Bech32 address for `okrw.params.minter_address`. */
  minterAddress?: string
  /** Bech32 addresses written to `pcl.params.entrypoints`. */
  entrypoints?: readonly string[]
}

const PRIVACY_ZK_CONTAINER_DIRECTORY = '/starskiff/privacy-zk-artifacts'
const PRIVACY_ZK_ARTIFACT_DIR_ENV = 'CLAIRVEIL_PRIVACY_ZK_ARTIFACT_DIR'
const PRIVACY_ZK_PREFLIGHT_MODE_ENV = 'CLAIRVEIL_PRIVACY_ZK_PREFLIGHT_MODE'
const PRIVACY_ZK_RUNTIME_ENVIRONMENT_ENV = 'CLAIRVEIL_PRIVACY_ZK_RUNTIME_ENVIRONMENT'
const MAROO_PRIVACY_PRECOMPILE = 'maroo1zqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqt575gw7'

/** Configures artifact access and keeps init independent of inherited genesis paths. */
export function resolveMaroodPrivacyZkRuntime(
  artifacts: MaroodPrivacyZkArtifacts | undefined,
  containerRuntime: boolean,
): RuntimeOptions {
  const unsetEnvironment = ['MAROO_PRIVACY_GENESIS']
  if (!artifacts) return { unsetEnvironment }

  if (typeof artifacts.directory !== 'string' || !path.isAbsolute(artifacts.directory)) {
    throw new Error('marood: privacyZkArtifacts.directory must be an absolute host path.')
  }

  let isDirectory = false
  try {
    isDirectory = fs.statSync(artifacts.directory).isDirectory()
  } catch {
    // Use the same actionable error for missing and unreadable paths.
  }
  if (!isDirectory) {
    throw new Error(
      `marood: privacyZkArtifacts.directory is not an existing directory: ${artifacts.directory}`,
    )
  }

  const artifactDirectory = containerRuntime
    ? PRIVACY_ZK_CONTAINER_DIRECTORY
    : artifacts.directory

  return {
    environment: {
      [PRIVACY_ZK_ARTIFACT_DIR_ENV]: artifactDirectory,
      [PRIVACY_ZK_PREFLIGHT_MODE_ENV]: 'strict',
      [PRIVACY_ZK_RUNTIME_ENVIRONMENT_ENV]: 'development',
    },
    unsetEnvironment,
    mounts: containerRuntime
      ? [{ source: artifacts.directory, target: PRIVACY_ZK_CONTAINER_DIRECTORY, readOnly: true }]
      : undefined,
  }
}

/** Options for {@link patchMaroodGenesis}. */
export type PatchMaroodGenesisOptions = {
  preset: MaroodNetworkPreset
  preinstalls: readonly EvmPreinstall[]
  privacyGenesis: string
  policyAdmin?: string
  minterAddress?: string
  entrypoints?: readonly string[]
}

/**
 * marood's genesis patch, extracted for unit testing. Installs the supplied
 * fresh Privacy V4 genesis and seeds EVM denom/metadata, preinstalls, and
 * okrw/pcl/eas/agent module params.
 */
export function patchMaroodGenesis(genesis: Cosmos.Genesis, opts: PatchMaroodGenesisOptions): Cosmos.Genesis {
  const { preset, preinstalls, privacyGenesis, policyAdmin, minterAddress, entrypoints } = opts
  const feeDenom = preset.feeDenom

  if (typeof privacyGenesis !== 'string' || !path.isAbsolute(privacyGenesis)) {
    throw new Error('marood: privacyGenesis must be an absolute host path to a fresh Privacy V4 JSON file.')
  }
  const privacy = JSON.parse(fs.readFileSync(privacyGenesis, 'utf-8'))
  if (privacy?.format_version !== 4 || privacy.mode !== 'FRESH' || privacy.initial_height !== 1) {
    throw new Error('marood: privacyGenesis must describe FRESH Privacy V4 genesis at initial_height 1.')
  }
  if (!Array.isArray(privacy.asset_registry) || !privacy.asset_registry.some(
    (asset: { canonical_denom?: string } | null) => asset?.canonical_denom === feeDenom,
  )) {
    throw new Error(`marood: privacyGenesis must register the native fee denom ${feeDenom}.`)
  }
  genesis.app_state.privacy = privacy

  const gov = genesis.app_state.gov
  if (gov?.params?.min_deposit?.[0]) gov.params.min_deposit[0].denom = feeDenom
  if (gov?.params?.expedited_min_deposit?.[0]) {
    gov.params.expedited_min_deposit[0].denom = feeDenom
  }

  const evm = genesis.app_state.evm
  if (evm?.params) {
    evm.params.evm_denom = feeDenom
    if (evm.params.extended_denom_options) {
      evm.params.extended_denom_options.extended_denom = feeDenom
    }
    evm.preinstalls = [...preinstalls]
  }

  if (genesis.app_state.bank) {
    genesis.app_state.bank.denom_metadata = [
      {
        description: 'The native token for marood.',
        denom_units: [
          { denom: feeDenom, exponent: 0, aliases: [] },
          { denom: preset.displayDenom, exponent: 18, aliases: [] },
        ],
        base: feeDenom,
        display: preset.displayDenom,
        name: preset.currencyName,
        symbol: preset.symbol,
        uri: '',
        uri_hash: '',
      },
    ]
  }

  const okrw = genesis.app_state.okrw
  if (okrw?.params) {
    // Maroo v0.12 removed okrw.params.mint_denom (OKRW now derives its denom
    // from evm.params.evm_denom); only patch it when present on older genesis.
    if ('mint_denom' in okrw.params) okrw.params.mint_denom = feeDenom
    if (minterAddress) okrw.params.minter_address = minterAddress
  }

  const pcl = genesis.app_state.pcl
  if (pcl?.params) {
    if (policyAdmin) pcl.params.policy_admin = policyAdmin
    pcl.params.entrypoints = [...(entrypoints ?? MAROO_DEFAULT_PCL_ENTRYPOINTS)]
  }

  if (policyAdmin && pcl?.params) {
    const policies: { config: { contract: string; admin: string }; policies?: unknown[] }[] =
      pcl.contract_policies ??= []
    const privacyPolicy = policies.find((policy) => policy.config.contract === MAROO_PRIVACY_PRECOMPILE)
    if (privacyPolicy) {
      privacyPolicy.config.admin = policyAdmin
    } else {
      policies.push({ config: { contract: MAROO_PRIVACY_PRECOMPILE, admin: policyAdmin }, policies: [] })
    }
  }

  const eas = genesis.app_state.eas
  if (eas?.params) {
    eas.params.schema_registry_contract = MAROO_EAS_SCHEMA_REGISTRY_CONTRACT
    eas.params.eas_contract = MAROO_EAS_CONTRACT
    eas.params.indexer_contract = MAROO_EAS_INDEXER_CONTRACT
  }

  const agent = genesis.app_state.agent
  if (agent?.params) {
    agent.params.identity_registry_address = MAROO_AGENT_IDENTITY_REGISTRY
    agent.params.reputation_registry_address = MAROO_AGENT_REPUTATION_REGISTRY
  }

  return genesis
}

const marooDomainExtension = Cosmos.extension<MaroodDomainParameters>(({ params, plan }) => {
  const preset = MAROO_NETWORKS[params.network ?? 'testnet']
  const {
    privacyGenesis,
    privacyZkArtifacts,
    preinstalls = MAROO_PREINSTALLS,
    policyAdmin,
    minterAddress,
    entrypoints,
  } = params

  if (typeof privacyGenesis !== 'string' || !path.isAbsolute(privacyGenesis)) {
    throw new Error('marood: privacyGenesis must be an absolute host path to a fresh Privacy V4 JSON file.')
  }

  const privacyZkRuntime = resolveMaroodPrivacyZkRuntime(
    privacyZkArtifacts,
    Boolean(plan.context().image),
  )

  plan.defaults({
    chainId: preset.chainId,
    denom: preset.bondDenom,
    displayDenom: preset.displayDenom,
    currencySymbol: preset.symbol,
    currencyName: preset.currencyName,
    minimumGasPrices: `0${preset.feeDenom}`,
  })
  plan.override({ feeDenom: preset.feeDenom })
  plan.runtime(privacyZkRuntime)
  plan.beforeGentx((genesis) =>
    patchMaroodGenesis(genesis, {
      preset,
      preinstalls,
      privacyGenesis,
      policyAdmin,
      minterAddress,
      entrypoints,
    }),
  )
})

/**
 * Defines a marood (maroo v0.12) instance — split bond/fee denom model
 * (`(at)maroo` / `a(t)okrw`), private node source (requires `image` or `binary`),
 * Privacy V4 genesis, and maroo preinstalls/precompiles.
 */
export const marood = Cosmos.define({
  name: 'marood',
  binary: 'marood',
  defaults: {
    prefix: 'maroo',
    decimals: 18,
  },
})
  .extend(marooDomainExtension)
  .extend(
    Evm.cosmos({
      precompiles: MAROO_DEFAULT_PRECOMPILES,
      allowChainIdOverride: false,
      seedDenomMetadata: false,
      chainId: ({ feeDenom }) =>
        feeDenom === MAROO_NETWORKS.mainnet.feeDenom
          ? MAROO_NETWORKS.mainnet.evmChainId
          : MAROO_NETWORKS.testnet.evmChainId,
    }),
  )
  .withMeta({
    networks: MAROO_NETWORKS,
    defaultPrecompiles: MAROO_DEFAULT_PRECOMPILES,
    preinstalls: MAROO_PREINSTALLS,
    defaultPclEntrypoints: MAROO_DEFAULT_PCL_ENTRYPOINTS,
  })

export type MaroodParameters = Parameters<typeof marood>[0]
