/**
 * Computes the self-delegation stake for each extra validator so the primary
 * (the only validator running a live node) keeps a supermajority of voting
 * power. Extra validators are bonded but never sign blocks, so if their
 * combined stake reaches `validatorStake / 2` the primary drops to <=2/3 and
 * CometBFT halts at genesis.
 *
 * Invariant: `primaryStake > 2 * extraValidators * extraStake` must hold.
 * Solving for `extraStake` with a 2x safety margin gives
 * `extraStake = primaryStake / (4 * extraValidators)`, which holds for any
 * `extraValidators >= 1`.
 */
export function computeExtraValidatorStake(
  validatorStake: string,
  extraValidators: number,
): bigint {
  if (extraValidators <= 0) return 0n

  const stake = BigInt(validatorStake) / (4n * BigInt(extraValidators))
  if (stake < 1n) {
    throw new Error(
      `extraValidators=${extraValidators} is too large for validatorStake=${validatorStake}: ` +
        `computed per-validator stake rounds to 0. Increase validatorStake or reduce extraValidators.`,
    )
  }
  return stake
}

/** Validates `extraValidators` against non-negative integer and custom-validator constraints. */
export function validateExtraValidators(
  extraValidators: number,
  hasCustomValidators: boolean,
): void {
  if (!Number.isSafeInteger(extraValidators) || extraValidators < 0) {
    throw new Error('extraValidators must be a finite non-negative integer.')
  }
  if (hasCustomValidators && extraValidators !== 0) {
    throw new Error('extraValidators cannot be combined with custom validator registration.')
  }
}
