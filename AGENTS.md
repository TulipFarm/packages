# AGENTS.md — TulipFarm Packages

> Open-source (MIT) registry of system packages and their static Astro catalog.

## Hard Rules

1. **Stay strictly OSS-clean.** Never include private workspace data, credentials, internal tickets,
   or internal links.
2. **Immutable published versions.** Never modify the bytes of an already-published package JSON
   version; add a new version instead. The published system-package schema is authoritative.
3. **Safe previews & progressive enhancement.** Use `@tulipfarm/sprout` components and TulipFarm
   tokens. Previews never install packages or claim a package has run. Keep essential content and
   downloads usable without JavaScript. Treat package text as untrusted data, never code to execute.
4. **Approval before hosting/install changes.** Do not configure hosting or enable live
   installation without explicit approval. Show UI behavior to the maintainer before adding or
   changing behavior tests.
5. **No code comments.** Non-directive comments (including JSDoc) are banned by the
   `tulipfarm/no-comments` Oxlint rule (`tooling/no-comments-lint.ts`, ratcheted via
   `tooling/comment-ratchet.json`). Preserve only compiler/linter directives and shebangs. Record
   genuinely non-obvious architectural decisions in `docs/adr/`.

## Repository Layout

| Path        | Purpose                                                  |
| ----------- | -------------------------------------------------------- |
| `packages/` | Versioned system-package JSON definitions                |
| `catalog/`  | Package catalog metadata                                 |
| `src/`      | Astro catalog site (`@tulipfarm/sprout`, Tailwind CSS 4) |
| `scripts/`  | `validate-packages.ts` schema validator                  |
| `test/`     | Node test suite (`test/*.test.mjs`)                      |

## Commands & Verification

Prerequisites: Node 26, pnpm `11.5.3`. Format with Oxfmt and lint with Oxlint (not Prettier/ESLint).

```sh
pnpm install --frozen-lockfile
pnpm dev                 # start local Astro catalog
pnpm validate:packages   # validate package JSON files against schema
pnpm format              # format with Oxfmt
pnpm lint                # Oxfmt check + Oxlint (--deny-warnings)
pnpm check               # astro check
pnpm test                # run test/*.test.mjs
pnpm build               # validate packages and build Astro catalog
```

## Git Workflow

Work in branches and open pull requests against `main`. Run `pnpm validate:packages`, `pnpm check`,
`pnpm lint`, `pnpm test`, and `pnpm build` before proposing changes.
