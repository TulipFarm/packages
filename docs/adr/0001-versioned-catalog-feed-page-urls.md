# 0001. Keep versioned `page` URLs in `catalog.json`

## Status

Accepted

## Context

Each package in the static catalog has a single canonical unversioned detail page at
`/packages/<slug>/` showing its newest version, while immutable versioned package documents are
served at `/packages/<slug>/<version>/package.json`.

Deployed TulipFarm applications (both hosted and self-hosted) validate the published v1
`catalog.json` feed strictly: they reject the entire feed unless every entry's `page` resolves to
`/packages/<name>/<version>/` and its `url` resolves to `/packages/<name>/<version>/package.json`.

## Decision

Keep `page` in `/catalog.json` pointing to the versioned path `/packages/<slug>/<version>/`, and
maintain the `301` redirect rule in `public/_redirects` from `/packages/:slug/:version/` to the
canonical `/packages/:slug/` detail page.

## Consequences

- Existing deployed TulipFarm apps continue to accept `catalog.json` without breaking.
- Human visitors and crawlers following a versioned `page` URL land on the canonical unversioned
  detail page via a `301` redirect.
- `test/catalog.test.mjs` enforces both the versioned feed contract and the `public/_redirects`
  redirect rule.
