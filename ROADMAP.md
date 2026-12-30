# Roadmap to v1.0

> Starskiff boots real Cosmos SDK nodes as small, deterministic test dependencies across local and CI environments.

## Runtime and lifecycle

- [x] Serialize instance timeout cleanup before allowing another start
- [x] Hide local-binary and Docker execution behind one cancellable internal adapter
- [x] Apply runtime options to every Cosmos genesis and start command
- [x] Reject node exits before readiness regardless of exit code
- [x] Preserve startup failures with the active phase, logical command, and a bounded output tail
- [x] Make Hermes setup commands asynchronous, cancellable, and bounded by the instance timeout
- [x] Fail early when required TOML keys drift from supported chain layouts
- [x] Validate `extraValidators` as a finite non-negative integer
- [x] Auto-allocate omitted ports on `start()` and reject user TOML overrides of managed listener keys
- [ ] Align Hermes telemetry readiness with its exposed endpoint

## Public interface

- [x] Replace `Instance.define` parameter and option guessing with an explicit v1 contract
- [x] Encode the `image` or `binary` choice in types as well as runtime validation
- [x] Centralize Cosmos EVM chain ID handling while keeping wrapper defaults explicit
- [x] Keep generic runtime options on custom-chain builders and out of high-level Instance parameters
- [x] Make `start()` resolve without a redundant stop function and support `Symbol.asyncDispose`
- [x] Compose Cosmos and EVM chains via layered `Cosmos` / `Evm` namespaces, typed `patch`, and factory metadata
- [x] Move the host-binary Hermes relayer to the `starskiff/hermes` subpath export
- [ ] Expose the Hermes connection and channel mapping created during setup
- [ ] Stabilize the public API and document the v1 compatibility policy

## Images and artifacts

- [x] Publish the multi-arch `evmd` image and pin its manifest digest
- [x] Use official images for Gaia, Provenance, Sei, THORChain, XPLA, MANTRA, and XRPL EVM
- [x] Remove or redefine the unused `binaries/latest` publishing lane
- [ ] Replace the floating `simd` minor tag with an explicit artifact policy

## Distribution and release

- [x] Gate publishing on Node 22 and 24 checks, docs, integration, and feature tests
- [x] Verify downloaded CI binaries with pinned SHA-256 checksums
- [x] Add packed-package acceptance tests for the ESM export and type surface
- [ ] Pin third-party GitHub Actions to reviewed commit SHAs
- [ ] Sync the `docs/` site with the current `Cosmos`, `Evm`, `Instance`, and `starskiff/hermes` APIs
- [ ] Upgrade the `docs/` stack and clear remaining docs dependency advisories
- [ ] Configure the documentation base URL, sitemap generation, and site deployment
- [ ] Publish v1.0 after the public API, docs, and artifact policy are stable
