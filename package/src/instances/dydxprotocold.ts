import * as Cosmos from '../cosmos/index.js'

/**
 * dYdX v4 consensus and SDK APIs. Supply a v9.11.1 binary or image.
 * External price, bridge, liquidation and oracle daemons are disabled.
 */
export const dydxprotocold = Cosmos.define({
  name: 'dydxprotocold',
  binary: 'dydxprotocold',
  genesisCommand: [],
  defaults: {
    chainId: 'dydx-mainnet-1',
    denom: 'adydx',
    prefix: 'dydx',
    decimals: 18,
  },
  genesis: {
    beforeGentx(genesis, { denom }) {
      if (genesis.app_state.rewards?.params) {
        genesis.app_state.rewards.params.denom = denom
      }
      if (Array.isArray(genesis.app_state.vest?.vest_entries)) {
        for (const entry of genesis.app_state.vest.vest_entries) entry.denom = denom
      }
      // init supplies BTC/ETH prices but omits the Slinky market map they
      // reference. Seed that map while leaving external oracle polling off.
      const prices = genesis.app_state.prices as
        | { market_params: { pair: string; exponent: number }[] }
        | undefined
      const marketmap = genesis.app_state.marketmap as
        | { market_map: { markets: Record<string, unknown> } }
        | undefined
      if (prices && marketmap) {
        for (const market of prices.market_params) {
          const [base, quote] = market.pair.split('-')
          marketmap.market_map.markets[`${base}/${quote}`] = {
            ticker: {
              currency_pair: { Base: base, Quote: quote },
              decimals: -market.exponent,
              min_provider_count: 1,
              enabled: true,
            },
            provider_configs: [{ name: 'coinbase_ws', off_chain_ticker: market.pair }],
          }
        }
      }
    },
  },
  startArgs: ({ homeDir }) => [
    '--price-daemon-enabled=false',
    '--bridge-daemon-enabled=false',
    '--liquidation-daemon-enabled=false',
    '--panic-on-daemon-failure-enabled=false',
    '--oracle.enabled=false',
    '--unix-socket-address',
    `${homeDir}/daemons.sock`,
  ],
})

export type DydxprotocoldParameters = Parameters<typeof dydxprotocold>[0]
