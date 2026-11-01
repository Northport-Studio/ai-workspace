# Yard

An AI workspace for planning software work and having agents carry it out.

Say what needs doing on Home and drag in what it needs: docs, files, repositories
with the lines that matter, other projects. Yard opens a project with its own
directory and an isolated container, with the chat on the left and the work on the
right. An agent works across git worktrees, with a spec first when you want one. It
ends with pull requests opened by a person, as themselves. A goal carries something
bigger through a board of such projects.

- Everything is live: canvas, notes and specs are edited together.
- Agents (Claude Code, Codex, Cursor) run only inside containers, with each
  person's own agent account.
- Workspaces live on **runners** you start on any machine: a server, a cloud
  VM, or the PC with a GPU under your desk.

## Try it

```sh
bun install
bun run build:web
bun run demo
```

This starts the whole product on your machine — API, a stand-in GitHub, a
runner with a scripted agent, and a seeded organization — and prints where
to open it. Nothing needs installing besides [Bun](https://bun.sh); nothing
is kept when it stops.

## Develop

```sh
bun install
bun run dev        # API on :8787, web on :5173
bun run check      # typecheck, tests, generated types, docs, component catalog
bun run e2e        # browser tests against the built app (bun run build:web first)
```

See [docs/development.md](docs/development.md).

## What is where

| Path | What |
| --- | --- |
| `apps/web` | SvelteKit interface (a static app that calls the API directly) |
| `apps/api` | Accounts, organizations, workspaces, chat, projects, GitHub, signed upload URLs, realtime relay. Runs no files, git or containers |
| `apps/runner` | The daemon that owns workspace files, POSIX users, containers, worktrees, terminals and agents |
| `packages/shared` | API contract and generated types, wire protocols, canvas model, UI components |
| `docker/box` | The image every workspace and project container runs |
| `deploy` | Compose file, runner installer, web server config |
| `e2e` | Browser tests of whole journeys |

## Documentation

- [Architecture](docs/architecture.md) — the pieces and how they talk
- [Agents, chat and projects](docs/agents.md)
- [Runners](docs/runner.md) — install, GPU, screenshots, trust model
- [GitHub App](docs/github-app.md)
- [Deploying](docs/deploy.md)
- [Security](docs/security.md)
- [Design](docs/design/README.md) — tokens, screens, and how the build differs from the prototype
- [Roadmap](docs/roadmap.md): everything still to build or to prove
