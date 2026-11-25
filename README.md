# Yard (beta)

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

> **Beta.** Yard is beta software, provided as is, without warranty. Keep
> backups of what matters and review what agents do before you merge it.

## License

Yard is **source-available**, not open source. It is free for personal use,
for freelancers and small companies (under 100 people and 1M USD revenue),
and for charities, schools and public bodies, under the
[PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0)
or [PolyForm Small Business 1.0.0](https://polyformproject.org/licenses/small-business/1.0.0)
license, whichever fits. Larger companies need a commercial license: see
[LICENSING.md](LICENSING.md). The full text is in [LICENSE.md](LICENSE.md).

## Use it

- **Hosted:** sign up at [useyard.app](https://useyard.app) and connect a
  runner (your own computer with Yard for desktop, or any server).
- **Self-hosted, one command:** the `yard` executable from the releases holds
  the runner, the API, the web app and its database.

  ```sh
  ./yard server --runner     # then open http://localhost:8080
  ```

  The desktop app can also start a server on your computer, or connect to
  your team's: Help & logs → Server. Everything about running your own
  instance, Docker Compose included: [docs/self-hosting.md](docs/self-hosting.md).

## Try it from a checkout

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
bun run build:runner --host   # the yard executable for this machine, in dist/runner
```

See [docs/development.md](docs/development.md). Contributions are welcome;
by opening a pull request you agree to the terms in [LICENSING.md](LICENSING.md#contributions).

## What is where

| Path | What |
| --- | --- |
| `apps/web` | SvelteKit interface (a static app that calls the API directly) |
| `apps/api` | Accounts, organizations, workspaces, chat, projects, GitHub, signed upload URLs, realtime relay. Runs no files, git or containers |
| `apps/runner` | The `yard` executable: the runner daemon (workspace files, POSIX users, containers, worktrees, terminals, agents), the CLI, and `yard server` |
| `apps/desktop` | Yard for desktop: a Tauri shell around `yard desktop` |
| `packages/shared` | API contract and generated types, wire protocols, canvas model, UI components |
| `packages/monitors` | Flows, cron monitors and insights |
| `docker/box` | The image every workspace and project container runs |
| `deploy` | Compose file, runner installer, web server config |
| `e2e` | Browser tests of whole journeys |

## Documentation

- [Self-hosting](docs/self-hosting.md) — `yard server`, Docker Compose, pointing clients at your instance
- [Architecture](docs/architecture.md) — the pieces and how they talk
- [Agents, chat and projects](docs/agents.md)
- [Runners](docs/runner.md) — install, GPU, screenshots, trust model
- [GitHub App](docs/github-app.md)
- [Deploying](docs/deploy.md)
- [Security](docs/security.md)
- [Design](docs/design/README.md) — tokens, screens, and how the build differs from the prototype
- [Roadmap](docs/roadmap.md): everything still to build or to prove
