# starskiff

Real Cosmos SDK nodes as ephemeral test instances — run from a local binary or an official chain image, no Kubernetes.

- **Package**: [`package/`](./package) ([npm](https://www.npmjs.com/package/starskiff))
- **Docs**: [`docs/`](./docs)
- **Roadmap**: [`ROADMAP.md`](./ROADMAP.md)

```bash
pnpm add -D starskiff
```

See the [package README](./package/README.md) for full usage.

## Development

Use Node.js 22.18.0+ (22.x), 24.11.0+ (24.x), or 26.0.0+ for workspace development.

Install the [Vite+ CLI](https://viteplus.dev/guide/), then run from the workspace root.

```sh
vp install
vp check
vp run build
vp run test:unit
vp run docs:dev
```

The unit suite includes a smoke test against the built package. The documentation tasks build the package before compiling Twoslash examples.

After a docs build, `vp run docs:preview` serves the Vocs production output, including Markdown responses.
