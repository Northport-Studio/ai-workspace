# Contributing

Yard is in beta and its source is not under an open licence yet (see [README.md](README.md#license)). Before you
spend time on a change, open an issue or ask first, so we can agree on the change and on how it can be accepted.

## Set up

You need [Bun](https://bun.sh) 1.3.5 or newer. Docker is only needed to run a real runner, and no database is needed:
without `DATABASE_URL` the API uses an embedded Postgres (PGlite).

```sh
bun install
bun run dev          # API on :8787, web app on :5173
```

Open http://localhost:5173. Sign-up verification codes and invite links are printed in the API log, and no email is
sent. Copy `.env.example` to `.env` to change ports or origins, or to use a real Postgres.

Other ways to run it:

- `bun run build:web && bun run demo`: the whole product with seeded data, a stand-in GitHub and a scripted agent.
- `./yard server instance --runner`: the self-hosted server with a runner on this machine ([docs/self-hosting.md](docs/self-hosting.md)).
- A runner of your own, with or without Docker: [docs/development.md](docs/development.md#running-a-runner-locally).

## Test

| When | Run |
| --- | --- |
| While working | `bun run typecheck` and the unit tests next to what you changed (`bun test apps/api/src/v1/apps.test.ts`) |
| Before you open a pull request | `bun run check` (typecheck, tests, codegen, docs, catalog, overlays, tokens, stateless, unused code, licences) and `bun run e2e:changed --quick` |
| For a change to the test stack, or when asked | `bun run e2e` (every browser journey, 10 to 20 minutes) |

The browser tests need Chromium once (`bunx playwright install chromium`) and run against the built web app
(`bun run build:web`). Setup and debugging: [docs/development.md → Browser tests](docs/development.md#browser-tests-e2e).

What gets a test, in which layer, and what does not get one at all: [docs/development.md → Test
policy](docs/development.md#test-policy). In short: test what a person or a client relies on, once, in the cheapest
layer that can see it. Every new API route goes into `apps/api/src/v1/authz.test.ts`.

A dependency change also changes `THIRD_PARTY_LICENSES.md`: run `bun run licenses` and commit the result.

## Commits

- One subject line, a plain sentence that says what the change does: `Give the doc's editor its mods' views through
  the page`. Use the prefix `fix: ` for a bug fix and `docs: ` for a change to documentation only; no other prefixes.
- No attribution trailers (`Co-Authored-By` and the like).
- A change to what runs on a runner (`apps/server`, `docker/box`, `packages/shared/src/protocol`) bumps
  `apps/server/src/version.ts` in the same change: see [AGENTS.md](AGENTS.md#commits-and-docs) and
  [docs/runner.md](docs/runner.md) → Versions.
- Update [docs/roadmap.md](docs/roadmap.md) in the same change: take out what you finished (it goes to
  [docs/changelog.md](docs/changelog.md)) and add what you found still open.

The code conventions (paths, security rules, components, styling) are in [AGENTS.md](AGENTS.md) and
[docs/design/](docs/design/README.md).

## Security

Report a vulnerability in a private security advisory on the repository, not in a public issue
([docs/security.md](docs/security.md#reporting)).
