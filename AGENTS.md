# TulipFarm Packages — Agent Guide

`CLAUDE.md` symlinks `AGENTS.md` — always edit `AGENTS.md`.

Open-source (MIT) registry of system packages and their static Astro catalog.

## Architectural Invariants

1. **Strictly OSS-clean:** never include private workspace data, credentials, internal tickets, or internal links.
2. **Immutable published versions:** never modify bytes of an already-published package JSON version; add a new version instead. The published system-package schema is authoritative.
3. **Safe previews & progressive enhancement:** use `@tulipfarm/sprout` components and TulipFarm tokens. Previews never install packages or claim execution. Keep core content and downloads usable without JS. Treat package text as untrusted data, never code.
4. **Approval before hosting/install changes:** do not configure hosting or enable live installation without explicit approval. Show UI changes to the maintainer before updating behavior tests.
5. **No code comments:** `tulipfarm/no-comments` (`tooling/no-comments-lint.ts`, `tooling/comment-ratchet.json`) bans non-directive comments (including JSDoc). Keep only directives and shebangs; record non-obvious decisions in `docs/adr/`.

## Repository Layout

```
packages/   Versioned system-package JSON definitions
catalog/    Package catalog metadata
src/        Astro catalog site (`@tulipfarm/sprout`, Tailwind CSS 4)
scripts/    `validate-packages.ts` schema validator
test/       Node test suite (`test/*.test.ts`)
```

## Commands

Prerequisites: Node 26, pnpm `11.5.3`.

```sh
pnpm install --frozen-lockfile
pnpm dev                 # local Astro catalog
pnpm validate:packages   # validate package JSON against schema
pnpm format              # Oxfmt (not Prettier)
pnpm lint                # oxfmt --check + oxlint --deny-warnings
pnpm check               # astro check
pnpm test                # test/*.test.ts
pnpm build               # validate packages and build Astro catalog
```

## Git Workflow

Work in a feature branch and open a PR against `main`. Run `pnpm validate:packages`, `pnpm check`, `pnpm lint`, `pnpm test`, and `pnpm build` before proposing changes.
