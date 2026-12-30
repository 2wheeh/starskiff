# starskiff

Real Cosmos SDK nodes as ephemeral child processes (`package/` npm package, `docs/` vocs site).

## Public API Layers

- `Instance` (`package/src/instance/index.ts`) — low-level `Instance.define` lifecycle and built-in chain factories.
- `Cosmos` (`package/src/cosmos/`) — `Cosmos.define` and `.extend(configOrExtension)` for declarative `ChainConfig` presets and dynamic `Cosmos.extension` composition.
- `Evm` (`package/src/evm/`) — `Evm.cosmos` (`cosmos/evm`), `Evm.ethermint` (legacy Ethermint), and `Evm.endpoint` (custom EVM JSON-RPC listener).
- `starskiff/hermes` (`package/src/hermes.ts`) — host-binary Hermes IBC relayer subpath export.

## Source & Runtime Policy

- **Image-first, single source:** every chain resolves exactly one runtime via `resolveInstanceImage` (`package/src/runtime/docker.ts`) with no fallback chain.
- Chains with a usable pinned image expose `defaultImage` and accept optional `image` or `binary` overrides; chains without one require mutually exclusive `image` or `binary` at compile time and runtime.
- **Attached child process, no orchestrator:** container runs execute `docker run` attached with a host temp home bind-mounted at `/chain`, 1:1 `127.0.0.1` port publishing, and host-side genesis/TOML patching.
- `hermes` runs directly as a host binary outside the container runtime.
- Omitted ports auto-allocate on `start()` (reading `0` and throwing on URL getters beforehand); user `patch.configToml` / `patch.appToml` cannot override managed port listener keys or their ancestors.

## Adding a Chain

- Follow an existing thin wrapper in `package/src/instances/` (`wasmd.ts` for plain Cosmos, `evmd.ts` for `Evm.cosmos`, `cronosd.ts` for `Evm.ethermint`, `seid.ts` for `Evm.endpoint`).
- Set `defaultImage` only when a usable pinned image exists; omit unsupported base parameters via `Cosmos.define({ omit })` and attach factory constants via `Cosmos.define({ meta })`.
- Declare `appTomlKeys` on custom `Evm.endpoint` mappers (and `configTomlKeys`/`appTomlKeys` on `plan.addPort`) so user TOML patches cannot conflict with managed ports.
- Re-export the factory and parameter type from `package/src/instance/index.ts`.

## Config & Guardrails

- `config/images.json` — public GHCR publish allowlist (consult before editing publish targets or `evmd` digests). **Hard rule:** publish only explicitly approved chains listed in `scripts/check-image-allowlist.mjs`; never add `maroo`/`marood` (private node source).
- `config/binaries.json` — CI-provisioned upstream host binaries (`cronosd`, `dydxprotocold`, `hermes`), each with a `reason` to re-verify on version bumps.

## Verification & Scope

- Use Node.js 22.18.0+ (22.x), 24.11.0+ (24.x), or 26.0.0+ for Vite+ workspace development.
- Run `vp check`, `vp run build` (which also runs `publint` and `attw`), and `vp run test:unit` before finishing package changes; see `package.json` and `package/package.json` for integration, IBC, and docs scripts (`vp run docs:dev` / `vp run docs:build` build the package first for Twoslash).
- Keep `docs/` site updates separate from code PRs unless explicitly asked.
