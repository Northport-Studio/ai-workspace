# Development

## Requirements

- [Bun](https://bun.sh) 1.3.5 or newer.
- Docker, only to run a real runner. Tests and the dev API do not need it.
- No database to install: without `DATABASE_URL` the API uses an embedded
  Postgres (PGlite) stored in `apps/api/.data/pg`.

## First run

```sh
bun install
bun run dev          # API on :8787 and web on :5173
```

Open http://localhost:5173. Sign-up verification codes and invite links are
printed in the API log (`{"tag":"email",…}`); nothing is sent.

Copy `.env.example` to `.env` to change ports, origins or to point at a real
Postgres.

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev` | API + web with reload |
| `bun run dev:api` / `dev:web` / `dev:runner` | one app |
| `bun run typecheck` | all workspaces |
| `bun run test` | all unit and integration tests |
| `bun run codegen` | regenerate `packages/shared/src/generated/openapi.ts` from the API |
| `bun run db:generate` | create a migration from schema changes |
| `bun run db:migrate` | apply migrations to `DATABASE_URL` |
| `bun run check:catalog` | every shared component is shown on `/design-system` |
| `bun run capture -- --all [--split]` | screenshots at 1440×900 and 390×844 into `test-results/screenshots/` |
| `bun run check` | typecheck, tests, codegen, docs and catalog checks |
| `bun run demo` | the whole product on this machine with seeded data, a stand-in GitHub and a scripted agent (needs `bun run build:web` first) |
| `bun run e2e` | browser tests of whole journeys against the built app (`e2e/`); set `CHROMIUM_PATH` to use a system Chromium |

## Running a runner locally

Register a runner under Runners in the app, then:

```sh
# With Docker (real isolation):
docker build -t yard-box docker/box
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_POSIX_MODE=numeric bun apps/runner/src/cli.ts enroll --api http://localhost:8787 --token <token>
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_POSIX_MODE=numeric bun apps/runner/src/cli.ts start

# Without Docker (NO isolation — commands run as you; development only):
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_DRIVER=process RUNNER_UNSAFE_NO_ISOLATION=1 \
  bun apps/runner/src/cli.ts enroll --api http://localhost:8787 --token <token>
```

See [runner.md](runner.md) for servers, GPUs and the trust model.

If port 8787 is taken, start the API with `PORT=8799` and the web app with
`VITE_PUBLIC_API_URL=http://localhost:8799`. A production build can also be
re-pointed without rebuilding by editing `config.js` next to `index.html`.

## Trying things without accounts

`bun run demo` and the test suites use two stand-ins, both enabled by
`YARD_ENABLE_FAKE_AGENT=1` on the API and `RUNNER_ENABLE_FAKE_AGENT=1` on the
runner (the test stack sets both) and refused in production:

- a **scripted agent** (`docker/box/fake-agent.ts`) that follows directives
  in the message — `@@say`, `@@write <path> … @@end`, `@@todo a | b`,
  `@@ask question|option|option`, `@@sleep <ms>`, `@@fail` — or drafts a
  plausible spec and implementation on its own; its sign-in code is
  `letmein`;
- a **stand-in GitHub** (`packages/shared/src/testing/fake-github.ts`) with
  real git remotes on disk, OAuth, the App install flow and pull requests.

To use a real agent locally, run a runner with Docker (below), build the box
image, and sign in under Account → Agents.

## Tests

- Unit and integration tests sit next to the code (`*.test.ts`) and run with
  `bun test` in each workspace. API tests use an in-memory Postgres.
- `apps/runner/src/*.test.ts` include full-stack tests: a real API and a
  real runner (process driver) talking over the real link, with the stand-in
  GitHub and an in-memory S3.
- `apps/api/src/v1/authz.test.ts` lists every route with who may call it. A
  new route must be added there.
- `e2e/` drives a browser through whole journeys.

## Changing the API

1. Add or edit zod schemas in `packages/shared/src/contract/`.
2. Add the route in `apps/api/src/v1/<resource>.ts` and register it in
   `apps/api/src/v1/index.ts`.
3. `bun run codegen`, then use it from the web through `api` in
   `apps/web/src/lib/api.ts`.

## Changing the database

Edit `apps/api/src/db/schema/*`, run `bun run db:generate`, commit the new
file in `apps/api/drizzle/`. Migrations run automatically when the API boots.

## Web app notes

- SvelteKit 3: configuration is in `apps/web/vite.config.ts`.
- Import app code as `#lib/<path>.<ext>`.
- `VITE_PUBLIC_API_URL` sets the API origin baked into the build.
- `bun apps/web/scripts/serve.ts` serves the production build with the SPA
  fallback.

## Layout of a change

Reusable component → `packages/shared/ui` + a `/design-system` entry.
View logic → a `*.svelte.ts` state module in `apps/web/src/lib/state/`.
Route file → thin: creates state, passes data and callbacks to components.

## Design system and screenshots

Shared components live in `packages/shared/ui`, grouped as primitives,
controls, app, canvas and container. `/design-system` shows every one of them
in each state; `?section=<id>` shows a single group.

```sh
bun run build:web
bun run capture -- --all --split     # one image per page and per component
```

The capture fails on console errors or horizontal overflow. It uses
Playwright's Chromium; set `CHROMIUM_PATH` to use a system browser instead.
Compare the output with the prototypes in `docs/design/reference/`.
