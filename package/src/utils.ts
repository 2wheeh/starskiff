type ParsedCoin = { amount: string; denom: string }

/** Parses one comma-separated coin string into `{amount, denom}` entries. */
function parseCoins(coins: string): ParsedCoin[] | undefined {
  const entries = coins.split(',').map((entry) => entry.trim())
  const parsed: ParsedCoin[] = []

  for (const entry of entries) {
    const match = entry.match(/^(\d+)(.+)$/)
    if (!match) return undefined
    parsed.push({ amount: match[1], denom: match[2] })
  }

  return parsed
}

/**
 * Sorts a comma-separated coin string ascending by denom in byte order —
 * `genesis add-genesis-account` rejects unsorted multi-coin strings. Input
 * that doesn't parse as `{amount}{denom}` entries is returned unchanged; the
 * chain CLI stays the validator of record.
 */
export function sortCoins(coins: string): string {
  const parsed = parseCoins(coins)
  if (!parsed) return coins

  return parsed
    .slice()
    .sort((a, b) => (a.denom < b.denom ? -1 : a.denom > b.denom ? 1 : 0))
    .map((coin) => `${coin.amount}${coin.denom}`)
    .join(',')
}
