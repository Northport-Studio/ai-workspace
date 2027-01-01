# Agent guidance for this repo

Yard is an AI workspace: a shared canvas, a spec, and isolated containers
where agents do the work. Read `docs/architecture.md` first. The design is
the visual contract: `docs/design/`.

## Repo map

| Path | What it is |
| --- | --- |
| `apps/api` | Hono + OpenAPI. Auth, Postgres (drizzle), signed URLs, realtime relay. |
| `apps/runner` | Daemon on any machine. Owns files, POSIX users, containers, git, terminals, agents. |
| `apps/web` | SvelteKit 3 static SPA, Svelte 5 runes, Tailwind 4. |
| `packages/shared` | Contract schemas, generated OpenAPI types + client, wire protocols, UI components (`ui/`). |
| `docker/box` | Image every workspace/container box runs. |
| `docs/` | Architecture, development, design, decisions, and `roadmap.md`: the one list of open work. |
| `docs/legal/` | Terms of Service and Privacy Policy as Markdown with front matter; the web app renders them at build time (`docs/legal/README.md`). |
| `docs/public/` | The product docs at `/docs`, Markdown with front matter (`docs/public/README.md`); `/docs/api` is generated from the OpenAPI document. |

## Hard rules

- **The API has no runtime.** Nothing under `apps/api` spawns a process,
  touches workspace files or talks to Docker. It calls the runner over the
  link (`callRunner` / `openStream`).
- **Agents and code run only inside boxes.** The runner host process may use
  the path jail for file reads/writes and run `docker`, `useradd`,
  `groupadd`, `userdel`, `chown`. `git`, shells, agent CLIs, `rg` and
  anything from a repository run through `driver.exec`. The `process`
  driver exists for tests only and refuses to start without
  `RUNNER_UNSAFE_NO_ISOLATION=1`.
- **Path safety.** Every path that arrives over the wire goes through
  `apps/runner/src/fs/jail.ts`, which `lstat`s and `realpath`s every
  component. Never `resolve()` + `startsWith()` alone: a committed symlink
  walks straight through it.
- **The runner never follows a path a box can influence.** Files in a
  workspace home belong to the workspace user, who can plant symlinks. Code
  on the runner host reads and writes them only through
  `apps/runner/src/fs/safe.ts` (`safeRead`, `safeWrite`, `safeCopy`, …),
  never with `readFileSync` / `writeFileSync` on a joined path. Ids and
  paths stored in canvas documents come from browsers: validate them in the
  schema (`BlockId`, `BlockPath`, `NoteFile`) before they become file names.
- **Authorise with the caller, route with the row.** Resolve the org and
  workspace from the database row, never from request fields. Cross-tenant
  access returns 404, not 403.
- **Secrets.** Tokens, bucket keys and agent credential bundles are sealed at
  rest and passed to runners per call. Never write a token to a file or a
  log; the two exceptions (the runner's own saved token, and the `yard`
  CLI's API key where there is no OS keychain, both 0600) are decision 17.
  Never create or edit a root `.npmrc`.
- **API keys.** What a `yard_…` key may call is decided in one place,
  `keyRefusal` in `apps/api/src/lib/api-keys.ts`, before any route runs. A
  new route that manages credentials, sessions or sign-ins goes on its
  deny-list.
- **No API proxy in the web app.** The browser calls the API origin directly
  with cookies (CORS allowlist + origin guard). No `hooks.server.ts`, no Vite
  proxy, no server routes.
- **Verify CLI output before writing a parser.** Run the real tool
  (`claude`, `codex`, `cursor-agent`, `git`, `docker`), look at its
  stdout/stderr, and commit a fixture of it next to the parser.
- **Docs pages.** When a change alters behaviour that a `docs/public` page
  describes (its `covers` lists the code), update the page and its `updated`
  date in the same change. `bun run check:docs` warns about pages older than
  the code they cover.
- **Edit with the edit tools.** Your edit tool for one or two edits;
  `yard edit` for more, in one call (`docker/box/yard-edit.ts`; outside a
  box, `bun docker/box/yard.ts edit`). Your write tool for a new file or a
  full rewrite. Renames with `yard edit --all`, structural changes with
  `ast-grep`, then verify with `rg`. No throwaway scripts in any language
  to edit source files.
- **Never** mount `docker.sock` into a box, run a box privileged, or disable
  the origin guard. Docker for a workspace runs only in its Sysbox sidecar
  (`apps/runner/src/box/docker-sidecar.ts`, `--runtime sysbox-runc`), never
  with the host's socket, `--privileged` or an added capability; boxes only
  get the sidecar's socket directory, network and `DOCKER_HOST`.

## Web conventions

- Svelte 5 runes only: `$props`, `$state`, `$derived`, `$effect`, snippets,
  `onclick`. No `export let`, no `svelte/store`.
- **Components are stateless.** Data comes in by props; events go out by
  callback props (`onclick`, `onchange(value)`). No fetches and no global
  state inside a component. A shared component (`packages/shared/ui`) keeps
  no data of its own: no `$state` copied from a prop, no fetch, socket or web
  storage, and a view component (`packages/shared/ui/view`) keeps no `$state`
  at all. An app component (`apps/web`, also a route's own components) imports
  neither `#lib/api.ts` nor `#lib/state`, does no fetch, socket or web
  storage, and copies no prop into `$state` unmarked: its system lives in a
  `*.svelte.ts` next to it, made by the `+page`/`+layout` (or the parent) and
  passed in as a prop. State only the component can know (a menu that is
  open, the tab shown, a form's draft) is marked `// ui-state: <why>` on its
  line. `bun run check:stateless` enforces it, against a baseline
  (`scripts/stateless-baseline.txt`) that may only shrink; it also fails on
  code that compares provider names (`=== "claude"`): what an agent can do
  is read from `AGENT_CATALOG`'s capabilities.
- **Logic lives in `*.svelte.ts` modules**: classes with `$state` fields,
  exported as instances or created per view.
- Reusable components live in `packages/shared/ui`; every one must appear on
  `/design-system` (`bun run check:catalog` enforces it): named in one
  section's `covers`, with a story (or a `<Demo>`) that really imports and
  draws it.
- Tokens only. No raw hex in components; use Pane (`@yard/pane`) classes and
  variables, which `packages/shared/ui/tokens.css` imports.
- SvelteKit 3: config lives in `apps/web/vite.config.ts`; the lib alias is
  `#lib/…` and imports include the file extension (`#lib/api.ts`).
- After any change under `apps/web` or `packages/shared/ui`, capture
  screenshots (`bun run capture`) at 1440×900 and 390×844, look at them next
  to the design reference, fix what differs, capture again.

## API conventions

- One file per resource in `apps/api/src/v1/`, exporting
  `register<X>Routes(v1, deps)` and using `createRoute` + `v1.openapi`.
  Plain routes only for webhooks, browser redirects and raw bodies.
- Request/response schemas live in `packages/shared/src/contract/` with a
  `.meta({ id })` so they become named OpenAPI components.
- After changing a route or schema run `bun run codegen`. Its output,
  `packages/shared/src/generated/`, is not committed: `bun install`, the web
  build and `bun run check` regenerate it.
- Schema changes: edit `apps/api/src/db/schema/*`, run `bun run db:generate`,
  commit the generated SQL. Never hand-edit or rewrite a committed migration.
- Errors are `throw new RequestError(status, code)`; the response body is
  always `{ error, code }`.

## Tests

- `bun run typecheck`, `bun run test`, the browser tests and the `check:*`
  scripts must stay green. CI checks are temporarily off on pull requests
  and only run on `main` after merge (every journey), so the
  `bun run check` and `e2e:changed --quick` below are the only checks
  before merge. You do not have to repeat that work on every step. **Test
  in proportion to the step:**

  | When | Run |
  | --- | --- |
  | While working, after each step | `bun run typecheck`, and the unit tests next to what you changed (`bun test apps/api/src/v1/items.test.ts`, or `bun --filter @yard/api test`). If the step changed something a browser sees: `bun run e2e:step` (before committing it), or the one journey you are working on (`bun test ./e2e/notes.test.ts --timeout 180000`). |
  | Once, before you report the work as done | `bun run check` and `bun run e2e:changed --quick`. |
  | Only when asked, or for a change to the harness or test stack itself | `bun run e2e:changed` without `--quick`, or the full `bun run e2e` (10 to 20 minutes). |

- `e2e:changed` runs only the `e2e/` files your changes can break (mapped in
  `e2e/coverage.ts`) and prints why; `--dry-run` shows the choice first,
  `--base HEAD` limits it to uncommitted work. A change to shared
  infrastructure (the contract, the API or runner core, dependencies) maps to
  every journey; `--quick` then runs only the journeys mapped directly plus
  `smoke`, and leaves the rest to the pull request. `e2e:step` is
  `--base HEAD --quick`.
- A browser journey that fails outside the area you changed: run that file
  alone once. If it still fails and nothing you changed maps to it, report it
  with the test's name and the first error, and move on: the pull request's
  checks show whether `main` has it too. Do not spend the turn chasing it,
  and never skip or weaken it.
- When `e2e:changed` lists a file as unmapped, add its area to
  `e2e/coverage.ts` in the same change. A new e2e file gets an area there too.
  Setup (Playwright's Chromium) and what a failure leaves in
  `test-results/e2e-failures/`: `docs/development.md` → Browser tests.
- Add a test only for a critical path (auth, tenant isolation, path
  containment, signing, runtime lifecycle, the turn state machine) where an
  integration test catches something a reviewer would miss. No rote unit
  tests for components or getters. Never skip or weaken a test to land a
  change.
- API tests use `createTestApp()` (`apps/api/src/testing/harness.ts`):
  in-memory Postgres via PGlite, no network. `TEST_DATABASE_URL=postgres://…`
  runs them on a real server through postgres-js instead
  (`docs/development.md` → Tests).
- **Every new route goes into `apps/api/src/v1/authz.test.ts`** with its
  policy and a valid sample request. The test fails for a route that is not
  listed, and calls each one as an anonymous visitor, a member of another
  organization, a viewer, a member and an admin.
- Full-stack tests (`apps/runner/src/*.test.ts`) boot a real API and a real
  runner with the process driver, a stand-in GitHub and an in-memory S3
  (`apps/runner/src/testing/stack.ts`). Agent behaviour is driven by the
  scripted agent (`docker/box/fake-agent.ts`).
- Browser journeys live in `e2e/` and use `e2e/harness.ts`. Wait on
  conditions, not on time.
- Changing a prompt, an agent adapter or a sign-in driver: update the
  captured samples in `apps/runner/src/agent/adapters/__fixtures__/` from
  the real CLI first.

## Commits and docs

- Plain conventional commit messages, no attribution trailers.
- **Runner version.** A change to what runs on a runner (`apps/runner`,
  `docker/box`, the link protocol and contract in
  `packages/shared/src/protocol`) bumps the root `VERSION` file in the same
  change (`bun run release version set <v>`, which also writes
  `apps/runner/src/version.ts` and the desktop app's version; `bun run check`
  fails when they differ), or runners are never offered the build. Use a **patch** for a
  small fix older runners can do without until the next minor. Use a
  **minor** when the API now needs something from the runner (a new link
  method or stream, changed params, a box tool the prompts rely on); older
  runners must update, and the API degrades with a clear message for them.
  **Major** is a stable release published by hand: never bump it yourself.
  Details: `docs/runner.md` → Versions.
- Update `docs/roadmap.md` in the same change as the work: take out what you finished, add what you found still open.
- `.context/` is local and not versioned (plans, scratch scripts, a
  reference checkout of Eye of Horus). Never make code or docs depend on it;
  what is worth keeping from Eye of Horus is written up in
  `docs/eye-of-horus.md`.

## Working alongside other agents

Large changes are often split between several agents in one working tree.

- **Stay in your area.** A brief or round file lists who owns which paths.
  A file outside yours: re-read it right before editing, make the smallest
  change, and never reformat, rewrite or revert someone else's work.
- Shared append-only files (`apps/web/src/lib/catalog/targets.ts`, the
  catalog covers): append, do not reorder.
- Type errors or failing tests in files another agent is changing are
  theirs: say so in your report instead of fixing them. A real bug you find
  outside your area: write the smallest failing test or exact steps, and
  report it.
- Do not commit, stash, check out or reset unless told to; do not add
  dependencies or leave servers running.
- **Writing a brief** for another agent: the repo root; what already exists
  and is tested; the paths it owns and the ones it must not touch; what to
  read first; the rules that matter for the area; the commands that verify
  the work; and the shape of the final report.
- **The final report:** what was built, decisions made, files changed,
  tests run with their results, what could not be done or verified, and
  notes for the roadmap.
