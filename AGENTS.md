# Agent guidance for this repo

Horus is an AI workspace: a shared canvas, a spec, and isolated containers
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
| `docs/` | Architecture, development, design, roadmap, `todo.md` tracker, decisions. |

## Hard rules

- **The API has no runtime.** Nothing under `apps/api` spawns a process,
  touches workspace files or talks to Docker. It calls the runner over the
  link (`callRunner` / `openStream`).
- **Agents and code run only inside boxes.** The runner host process may use
  the path jail for file reads/writes and run `docker`, `useradd`,
  `groupadd`, `userdel`, `chown`. `git`, shells, agent CLIs, `rg` and
  anything from a repository run through `driver.exec`. The `process`
  driver exists for tests only and refuses to start without
  `HORUS_UNSAFE_NO_ISOLATION=1`.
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
  log. Never create or edit a root `.npmrc`.
- **No API proxy in the web app.** The browser calls the API origin directly
  with cookies (CORS allowlist + origin guard). No `hooks.server.ts`, no Vite
  proxy, no server routes.
- **Verify CLI output before writing a parser.** Run the real tool
  (`claude`, `codex`, `cursor-agent`, `git`, `gh`, `docker`), look at its
  stdout/stderr, and commit a fixture of it next to the parser.
- **Never** mount `docker.sock` into a box, run a box privileged, or disable
  the origin guard.

## Web conventions

- Svelte 5 runes only: `$props`, `$state`, `$derived`, `$effect`, snippets,
  `onclick`. No `export let`, no `svelte/store`.
- **Components are stateless.** Data comes in by props; events go out by
  callback props (`onclick`, `onchange(value)`). No fetches and no global
  state inside a component.
- **Logic lives in `*.svelte.ts` modules**: classes with `$state` fields,
  exported as instances or created per view.
- Reusable components live in `packages/shared/ui`; every one must appear on
  `/design-system` (`bun run check:catalog` enforces it).
- Tokens only. No raw hex in components; use the variables from
  `packages/shared/ui/tokens.css`.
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
- After changing a route or schema run `bun run codegen` and commit
  `packages/shared/src/generated/openapi.ts`.
- Schema changes: edit `apps/api/src/db/schema/*`, run `bun run db:generate`,
  commit the generated SQL. Never hand-edit or rewrite a committed migration.
- Errors are `throw new RequestError(status, code)`; the response body is
  always `{ error, code }`.

## Tests

- `bun run typecheck`, `bun run test`, `bun run e2e` and the `check:*`
  scripts must stay green.
- Add a test only for a critical path (auth, tenant isolation, path
  containment, signing, runtime lifecycle, the turn state machine) where an
  integration test catches something a reviewer would miss. No rote unit
  tests for components or getters. Never skip or weaken a test to land a
  change.
- API tests use `createTestApp()` (`apps/api/src/testing/harness.ts`):
  in-memory Postgres via PGlite, no network.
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
- Update `docs/todo.md` in the same change as the work it tracks.
