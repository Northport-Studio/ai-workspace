# Yard (beta)

An AI workspace for planning software work and having agents carry it out. Agents (Claude Code, Codex, Cursor) work
in isolated containers on **runners** you start on any machine, and the work ends in pull requests a person opens.

> **Beta.** Yard is beta software, provided as is, without warranty. Keep backups of what matters and review what
> agents do before you merge it.

## What is in this repository

| Path | What |
| --- | --- |
| `apps/api` | The API: accounts, organizations, workspaces, chat, projects, GitHub, realtime relay. Runs no files, git or containers |
| `apps/web` | The web app: a static SvelteKit app that calls the API directly |
| `apps/server` | Yard Server, the `yard` executable everything runs off: the runner daemon (files, containers, worktrees, terminals, agents), the CLI, and `yard server instance`, which serves the API and web app too |
| `apps/desktop` | Yard Desktop: a Tauri shell around `yard desktop` |
| `packages/shared` | API contract and generated types, wire protocols, canvas model, UI components |
| `packages/monitors` | Flows, cron monitors and insights |
| `docker/box`, `deploy`, `e2e` | The workspace container image; Compose and installers; browser tests |

## Run it

```sh
./yard server instance --runner              # a release's yard executable: everything on this machine, at http://localhost:8080
bun install && bun run dev          # from a checkout: API on :8787, web app on :5173
```

`bun run build:web && bun run demo` starts the whole product with seeded data and a scripted agent. Hosted:
[useyard.app](https://useyard.app).

## Documentation

[Self-hosting](docs/self-hosting.md) · [Development](docs/development.md) · [Contributing](CONTRIBUTING.md) ·
[Architecture](docs/architecture.md) · [Agents](docs/agents.md) · [Runners](docs/runner.md) ·
[GitHub App](docs/github-app.md) · [Deploying](docs/deploy.md) · [Security](docs/security.md) ·
[Design](docs/design/README.md) · [Roadmap](docs/roadmap.md) · [Changelog](docs/changelog.md) ·
[Third-party licences](THIRD_PARTY_LICENSES.md)

## License

Copyright © 2026 Northport Studio. All rights reserved. No license is granted
yet: you may read this code, but not use, copy, change or distribute it
without written permission.
