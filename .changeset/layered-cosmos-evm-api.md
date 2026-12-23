---
"starskiff": minor
---

**Breaking:** Replaced `cosmosBase` and `cosmosEvmBase` with layered `Cosmos` and `Evm` namespaces, unified per-chain file patching under `patch`, switched omitted ports to auto-allocation on `start()`, replaced `relayerHints` with `derivation`, and moved chain constants onto their `Instance.*` factories.

Migrate custom chain definitions from `cosmosBase` / `cosmosEvmBase` to `Cosmos.define(...)` and `.extend(Evm.*)`:

```diff
-import { Instance, cosmosBase, cosmosEvmBase } from 'starskiff'
-
-const myevmd = Instance.define((params) =>
-  cosmosEvmBase({ binary: 'myevmd', name: 'myevmd', ...params }),
-)
+import { Cosmos, Evm } from 'starskiff'
+
+const myevmd = Cosmos.define({
+  name: 'myevmd',
+  binary: 'myevmd',
+  defaultImage: 'ghcr.io/org/myevmd:v1.0.0',
+  defaults: { chainId: 'myevm_12345-1', denom: 'atoken', prefix: 'my', decimals: 18 },
+}).extend(Evm.cosmos({ chainId: 12345 }))
```

Migrate instance parameters (`*Port`, `relayerHints`, `patchGenesis`) to `ports`, `derivation`, and `patch`, and read URL getters (`rpcUrl`, `grpcUrl`, `apiUrl`, `evmUrl`) after `await instance.start()` unless explicit ports are passed:

```diff
 const chain = Instance.xplad({
-  rpcPort: 26657,
-  evmPort: 8545,
-  relayerHints: { pkTypeUrl: '/ethermint.crypto.v1.ethsecp256k1.PubKey' },
-  patchGenesis: (g) => {
-    g.app_state.gov.params.voting_period = '5s'
-    return g
-  },
+  ports: { rpc: 26657, evm: 8545 },
+  derivation: { pkTypeUrl: '/ethermint.crypto.v1.ethsecp256k1.PubKey' },
+  patch: {
+    genesis: { app_state: { gov: { params: { voting_period: '5s' } } } },
+    configToml: { 'consensus.timeout_commit': '500ms' },
+  },
 })
```

Migrate root chain constants and `findFreePorts()` keys (`rpcPort` → `rpc`, `evmPort` → `evm`, etc.) to factory metadata (`Instance.xplad.defaultImage`, `Instance.xplad.defaultPrecompiles`, `Instance.marood.networks`, `Instance.marood.preinstalls`). `patchMaroodGenesis` is no longer exported from the package root, and missing required TOML keys now throw instead of warning (`smol-toml` is added as a runtime dependency).
