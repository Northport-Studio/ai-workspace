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

Open http://localhost:5173. Sign-up verification codes (required before the
app opens) and invite links are printed in the API log (`{"tag":"email",…}`);
nothing is sent.

Copy `.env.example` to `.env` to change ports, origins or to point at a real
Postgres.

## Commands

| Command | What it does |
| --- | --- |
| `bun run dev` | API + web with reload |
| `bun run dev:api` / `dev:web` / `dev:runner` | one app |
| `bun run typecheck` | all workspaces |
| `bun run test` | all unit and integration tests |
| `bun run codegen` | regenerate `packages/shared/src/generated/` (types and document, not committed) from the API; `bun install` and the web build run it |
| `bun run db:generate` | create a migration from schema changes |
| `bun run db:migrate` | apply migrations to `DATABASE_URL` |
| `bun run check:catalog` | every shared component is shown on `/design-system` |
| `bun run check:stateless` | components keep no data of their own and compare no provider names (baseline `scripts/stateless-baseline.txt`, which may only shrink) |
| `bun run check:unused` | knip: no unused files, exports, types or dependencies (config in `knip.json`; a file only a test or script loads by path is an `entry` there) |
| `bun run check:overlays` / `check:overlay-contained` | `/design-system` opens no dialog by itself; overlay stories stay in their frame and close with Escape |
| `bun run capture -- --all [--split]` | screenshots at 1440×900 and 390×844 into `test-results/screenshots/` |
| `bun run check` | typecheck, tests, codegen, docs, catalog, overlay, token and stateless checks |
| `bun run demo` | the whole product on this machine with seeded data, a stand-in GitHub and a scripted agent (needs `bun run build:web` first) |
| `bun run e2e:changed` | the browser journeys (`e2e/`) the changes on this branch can break; see [Browser tests](#browser-tests-e2e) |
| `bun run e2e:step` | the journeys the uncommitted work can break, without fanning out to every journey (one work step) |
| `bun run e2e` | every browser journey against the built app (CI on `main`, before a release, infrastructure changes) |

## Running a runner locally

Add a computer under Computers in the app (it shows its enroll token), then:

```sh
# With Docker (real isolation):
docker build -t yard-box docker/box
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_POSIX_MODE=numeric bun apps/runner/src/cli.ts enroll --server http://localhost:8787 --token <token>
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_POSIX_MODE=numeric bun apps/runner/src/cli.ts start

# Without Docker (NO isolation — commands run as you; development only):
RUNNER_DATA_DIR=$PWD/.data/runner RUNNER_DRIVER=process RUNNER_UNSAFE_NO_ISOLATION=1 \
  bun apps/runner/src/cli.ts enroll --server http://localhost:8787 --token <token>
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

### Test policy

A test earns its place by failing when something a person or a client relies
on breaks: user-visible behaviour, or a data contract (an API response, a
link message, a stored document, a migration). Each behaviour is tested in
**one** layer, the cheapest one that can see it:

| Layer | Tests | Where |
| --- | --- | --- |
| Unit | logic: parsers, reducers, state machines, path and permission rules, formatting with real cases | `*.test.ts` next to the code |
| API / full stack | wiring: a route with its auth, tenancy and database; the API and a runner over the real link | `apps/api/src/**/*.test.ts` (`createTestApp`), `apps/runner/src/*.test.ts` (`bootStack`) |
| Browser (e2e) | critical journeys only: sign-in, a project from spec to pull request, the canvas, chat turns, the things a regression would make unusable | `e2e/` |

What does not get a test:

- **UI wording and constants.** A test that compares a label, a message or
  a constant's value (`expect(UNDO_MS).toBe(10_000)`) restates the code; it
  fails on every edit and never on a bug.
- **Source or config greps.** A test that reads a source file, a
  Dockerfile or a workflow to look for a string checks the text, not the
  behaviour. When a rule must hold across the code, it is a `check:*`
  script (`check-stateless`, `check-tokens`), not a test.
- **The same behaviour twice.** When an e2e journey covers a case, drop the
  unit or API test that only repeats it, and the reverse: keep the one in
  the cheaper layer unless only the browser can see it.
- **Removed code.** A one-time migration's tests go with the migration.

Shared fakes live in `@yard/shared/testing` (the fake GitHub and S3), and
the scripted agent in `docker/box/fake-agent.ts`: use them instead of a
hand-rolled server in one test file.

### Running tests

- Unit and integration tests sit next to the code (`*.test.ts`) and run with
  `bun test` in each workspace. API tests use an in-memory Postgres
  (PGlite) by default.
- **API tests on real Postgres.** Production reaches Postgres through
  `postgres-js`, which refuses some parameters PGlite accepts (a JS `Date`
  inside a raw `sql` template, for one: pass `date.toISOString()` there, or
  use `gt()`/`lt()` on the column). Set `TEST_DATABASE_URL` to a
  Postgres server and every test app (`createTestApp`) makes a fresh
  database on it, migrates it and drops it when it closes, so files can run
  together. In a Yard box `yard pg start` prints a server:

  ```bash
  cd apps/api
  TEST_DATABASE_URL=$(yard pg url | tail -1) bun run test:postgres   # the files CI runs on Postgres
  TEST_DATABASE_URL=$(yard pg url | tail -1) bun test src/v1/authz.test.ts
  ```

  Outside a box, with Docker, the `dev` profile of `compose.yml` starts the
  same server CI uses:

  ```bash
  docker compose --profile dev up -d
  cd apps/api && TEST_DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres bun run test:postgres
  ```

  CI runs `test:postgres` against a `postgres:17` service after the PGlite
  run. `apps/api/src/lib/monitors/scheduler-postgres.test.ts` needs it too
  and skips without it. A run killed midway leaves its `test_…` databases
  behind; drop them or `yard pg reset`. `MONITORS_PG_URL` is something else:
  a database the runner's insights stack and the e2e stats journeys query as
  a user's data source (`e2e/stats.test.ts`, `apps/runner/src/insights-stack.test.ts`).
- `apps/runner/src/*.test.ts` include full-stack tests: a real API and a
  real runner (process driver) talking over the real link, with the stand-in
  GitHub and an in-memory S3.
- `apps/api/src/v1/authz.test.ts` lists every route with who may call it. A
  new route must be added there.
- `e2e/` drives a browser through whole journeys (below).

### Memory a check needs

Measured on 2026-10-06 inside a Yard box (Linux, 36 cores), sampling the
box's cgroup every 100 ms while the command ran
(`.yard/sources/memory-peak/measure.sh` in the project that measured it): the
highest `memory.current` and anonymous memory (`memory.stat` `anon`) above
what the box used before it started. The box had a 4 GB limit, so page cache
was squeezed at the top; anonymous memory is what the kernel cannot reclaim,
and what ends a process when it does not fit.

| Command | Anonymous memory, rise | Box total, highest | Notes |
| --- | --- | --- | --- |
| `bun run typecheck` | 3.1 GB | 3.3 GB anon, 3.96 GB with cache | every package's type check at once |
| `bun run check` | 3.3 GB | 3.5 GB anon, 4.0 GB with cache (at the limit) | no process was killed; the box ran at its limit |

With the agent program beside it (about 0.4 GB), a repository-wide check of
this repository needs about **3.5 GB**, so the smallest memory limit
Settings → Resources offers is 4 GB, and 8 GB leaves the page cache room.
Below 4 GB the limit field says so. In a box with less, run the packages one
at a time (`bun --filter @yard/api test`), or use `yard run --memory`.

## Browser tests (e2e)

Each `e2e/*.test.ts` file boots the whole product in the test process (API on
an in-memory Postgres, a stand-in GitHub, one runner with the process driver
and the scripted agent; `apps/web/scripts/stack.ts`), serves the built web
app and drives Chromium with Playwright. Nothing else to start: no database,
Docker or network.

Set up once:

```sh
bun install
bunx playwright install chromium            # macOS, or Linux with the libraries already there
bunx playwright install --with-deps chromium  # Linux (Ubuntu/Debian): also installs the system libraries (sudo)
```

The machine also needs `git`, `bash`, `python3` and `tar` (the terminal and
the runner's file transfers use them); macOS and Ubuntu have them. To use a
browser of your own instead of Playwright's, set `CHROMIUM_PATH` to its
binary (for example in an Alpine container, where Playwright's build does
not run).

Run:

```sh
bun run build:web                  # the tests run the built app, not the dev server
bun run e2e:changed                # what this branch can break (rebuilds the web app if it is older than its sources)
bun run e2e:changed --dry-run      # only print what would run and why
bun run e2e:changed --base HEAD    # only uncommitted and new files
bun run e2e:changed --quick        # shared infrastructure changed: only the journeys mapped directly, plus smoke
bun run e2e:step                   # one work step: --base HEAD --quick
bun test ./e2e/notes.test.ts --timeout 180000   # one file
bun run e2e                        # every file (10 to 20 minutes)
```

`e2e:changed` compares with the merge-base of `HEAD` and `origin/main` (or
`main`; `--base <ref>` for another), adding uncommitted and untracked
files, and maps each changed file to journeys with `e2e/coverage.ts`: an
ordered list of path globs, first match wins. A changed e2e file runs
itself, and a file an e2e file imports runs that file. Docs and unit tests
run nothing; shared infrastructure (the harness, the test stack, the API
and runner core, the contract and protocol, dependencies, design tokens and
primitives) runs everything; a file the map does not know runs everything
and is printed, so add it to the map. `--list` shows which areas run each
file and any tracked file that is not mapped. The selection is unit-tested
in `scripts/lib/e2e-select.test.ts`.

CI runs every file on a push to `main`. The checks workflow, including
`e2e:changed` against the base branch, is temporarily off on pull requests
(see the `TODO` in `.github/workflows/checks.yml`). Work in progress does
not rerun the whole selection on every step: `--quick` keeps
the journeys a change maps to directly plus `smoke` when infrastructure
would pull in everything, and `e2e:step` (`--base HEAD --quick`) checks only
the uncommitted step. `AGENTS.md` → Tests says what to run when.

### Browser tests in a Yard box

An agent (or a terminal) in a Yard box can run the e2e suite as it is: no
`playwright install`, no `sudo`.

- **Browser.** The box image has Debian's Chromium and sets
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=/usr/bin/chromium`, which the harness
  uses (`browserPath` in `e2e/harness.ts`). Leave `CHROMIUM_PATH` unset.
- **Memory and CPU.** The test process holds the API, the runner, an
  in-memory Postgres and Chromium at once: give the project's box at least
  8 GB and 4 CPUs (Settings → Resources, or that project's own limits under
  **Projects**). With less, run one file at a time, or borrow memory for the
  run: `yard run --memory -- bun run e2e:changed --quick`.
- **`/dev/shm`.** Chromium keeps its shared memory there. A box gets 1 GB by
  default (at most half its memory limit). Each browser's share is what
  counts: `e2e:changed` runs several files at once (`--jobs`, default up to
  6) and tells each one how many share it (`E2E_JOBS`). With 512 MB or more
  per browser the harness launches Chromium without
  `--disable-dev-shm-usage`; under that it adds the flag and uses /tmp
  instead, which is slower but does not crash tabs ("Target crashed").
- **Tasks.** A box may start at most so many processes and threads (the
  cgroup's `pids.max`), and one file's stack and Chromium take about 1,150
  of them. `e2e:changed` runs no more files at once than fit (it says when it
  lowers `--jobs`): past the limit nothing can start a thread and Chromium's
  tabs die with "Target crashed". The runner gives a box 8192, and raises
  a box made with less (2048 before) in place, running or stopped, the next
  time it uses it: the box is not recreated.
- **Core dumps.** `e2e:changed` runs `bun test` with core dumps off, so a
  browser that crashes leaves no `core` file in the checkout; a stray one is
  ignored by git all the same.
- **Which tests.** In a work step, `bun run e2e:step` (`--base HEAD --quick`);
  before finishing, `bun run e2e:changed --quick` once. `bun run build:web`
  first if `e2e:changed` says the build is stale. `yard tests compare
  ai-workspace` tells failures this branch caused from those `main` has too.

When a test fails, `test-results/e2e-failures/` gets, per failure,
`<file>-<test>-<n>.png` (each page), `<file>-<test>-<n>.console.txt` (its
address, console lines, uncaught errors and failed requests) and
`<file>-<test>.stack.log` (the latest API and runner log lines); a stack that
does not come up leaves `<file>-startup.log`. CI uploads the folder as the
`e2e-failures` artifact. The tests wait on conditions, not on time; a test
that only fails on a slow machine is a bug in the test.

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
  A path (`/api`) is on the page's own origin. Hosted by Yard, the dev server
  forwards `/api` to the api app and uses that path (docs/hosting.md, "Web calls api").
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
Compare the output with the principles and screens in `docs/design/`.
