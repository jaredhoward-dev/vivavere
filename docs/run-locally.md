# Run the site locally

## What you need

- **Node 22 or newer** (`engines.node` in `package.json`). CI and the deploy
  build use Node 22.
- **pnpm 10**, at the exact version in `package.json`'s `packageManager`
  field (`pnpm@10.33.2` at the time of writing). Two ways to get it:
  - Corepack, which ships with Node and reads that field:

    ```
    corepack enable
    ```

    After that, `pnpm` in this folder is the pinned version.
  - Or without installing anything, prefix each command with npx:

    ```
    npx --yes pnpm@10.33.2 install
    ```

Nothing else: no database, no environment variables, no accounts. The Terraform
in `infra/` is separate and has its own instructions in
[`../infra/README.md`](../infra/README.md).

## Install

```
pnpm install
```

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Dev server with live reload at http://localhost:7780 |
| `pnpm build` | Production build: every page prerendered into `build/` |
| `pnpm preview` | Serves the built `build/` at http://localhost:8880. Run `pnpm build` first. |
| `pnpm check` | Type and Svelte diagnostics (`svelte-check`) |
| `pnpm test` | Unit tests (Vitest), including the copy rules in `src/lib/site.test.ts` |
| `pnpm test:scripts` | Checks the script layout of `package.json` |
| `pnpm test:build` | Checks the built `build/`: head tags, internal links and anchors, the sitemap, no third-party requests. Run `pnpm build` first. |

## Ports

| Port | Used by |
|---|---|
| 7780 | `pnpm dev` |
| 8880 | `pnpm preview` |

Both are set in `package.json`. If a port is taken, Vite picks the next free
one and prints the address it chose.

## Before a PR

The same four steps CI runs, in the same order:

```
pnpm check && pnpm test:scripts && pnpm test && pnpm build
```

CI then searches `build/` for `fonts.googleapis`, `fonts.gstatic` and
`cdn.tailwindcss` and fails on a match. To run that check yourself after a
build:

```
grep -rInE 'fonts\.googleapis|fonts\.gstatic|cdn\.tailwindcss' build/
```

No output means it passes.

## Checking the build the way it is served

`pnpm preview` serves `build/` as plain files, which is close to production.
Two things differ there, both handled by CloudFront (`infra/site.tf`): `www.`
redirects to the apex, and the security headers (including the content security
policy) are added at the edge. A resource the policy would block still loads in
the preview.

## Brand assets

The icons and the social card in `static/` are generated from the SVG sources
in `brand/` and committed. After editing a source, regenerate them:

```
bash scripts/build_brand.sh
```

It needs Inkscape 1.x, ImageMagick 7 (`magick`), fontconfig and python3, plus
`node_modules` installed (it reads the fonts from there). The build and CI
never run it.
