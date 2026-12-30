import { defineConfig } from 'vite-plus'

export default defineConfig({
  pack: {
    entry: ['src/**/*.ts'],
    root: 'src',
    format: 'esm',
    target: 'es2024',
    fixedExtension: false,
    unbundle: true,
    sourcemap: true,
    dts: { sourcemap: true },
    publint: { level: 'warning', strict: true },
    attw: { profile: 'esm-only', level: 'error' },
  },
  test: {
    testTimeout: 30_000,
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'test/Instance.test.ts',
            'test/command.test.ts',
            'test/command-runtime.test.ts',
            'test/smoke.test.ts',
            'test/ports.test.ts',
            'test/accounts.test.ts',
            'test/extra-validator-stake.test.ts',
            'test/images-manifest.test.ts',
            'test/docker-runtime.test.ts',
            'test/sort-coins.test.ts',
            'test/marood-genesis.test.ts',
            'test/config-toml.test.ts',
            'test/checksum-precompiles.test.ts',
            'test/ensure-image.test.ts',
            'test/cosmos-composition.test.ts',
            'test/hermes.test.ts',
          ],
        },
      },
      {
        test: {
          name: 'integration',
          include: [
            'test/simd.test.ts',
            'test/wasmd.test.ts',
            'test/xplad.test.ts',
            'test/evmd.test.ts',
          ],
          fileParallelism: false,
          globalSetup: './test/global-setup.ts',
        },
      },
      {
        test: {
          name: 'ibc',
          include: ['test/ibc.test.ts'],
          fileParallelism: false,
          globalSetup: './test/ibc-setup.ts',
        },
      },
      {
        // Self-contained: boots its own dedicated instance, no shared global-setup.
        test: {
          name: 'feature',
          include: [
            'test/extra-validators.test.ts',
            'test/marood.test.ts',
            'test/xplad-docker.test.ts',
            'test/evmd-docker.test.ts',
            'test/xrplevm-docker.test.ts',
            'test/mantra-docker.test.ts',
            'test/cosmos-chains.test.ts',
          ],
          fileParallelism: false,
        },
      },
    ],
    reporters: ['default', 'verbose'],
  },
})
