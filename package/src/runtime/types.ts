/**
 * Environment and read-only files required by chain commands. Environment
 * settings apply to both local processes and containers; mounts apply only to
 * containers.
 */
export type RuntimeOptions = {
  /** Explicit values. These take precedence over `unsetEnvironment`. */
  environment?: Readonly<Record<string, string>>
  /** Variables to remove unless an explicit value is also provided. */
  unsetEnvironment?: readonly string[]
  /** Read-only host directories mounted only when using a container image. */
  mounts?: readonly {
    source: string
    target: string
    readOnly: true
  }[]
}

/** Builds an isolated child environment without mutating the parent process. */
export function applyRuntimeEnvironment(
  parent: NodeJS.ProcessEnv,
  runtime?: RuntimeOptions,
): NodeJS.ProcessEnv {
  if (!runtime) return parent

  const environment = { ...parent }
  for (const name of runtime.unsetEnvironment ?? []) delete environment[name]
  Object.assign(environment, runtime.environment)
  return environment
}

/** Merges multiple RuntimeOptions objects in registration order. */
export function mergeRuntimeOptions(
  list: readonly (RuntimeOptions | undefined)[],
): RuntimeOptions | undefined {
  const defined = list.filter((item): item is RuntimeOptions => item !== undefined)
  if (defined.length === 0) return undefined

  const environment: Record<string, string> = {}
  const unset = new Set<string>()
  const mounts: NonNullable<RuntimeOptions['mounts']>[number][] = []
  let hasEnv = false

  for (const item of defined) {
    for (const name of item.unsetEnvironment ?? []) unset.add(name)
    if (item.environment) {
      hasEnv = true
      Object.assign(environment, item.environment)
    }
    if (item.mounts) mounts.push(...item.mounts)
  }

  return {
    environment: hasEnv ? environment : undefined,
    unsetEnvironment: unset.size > 0 ? [...unset] : undefined,
    mounts: mounts.length > 0 ? mounts : undefined,
  }
}
