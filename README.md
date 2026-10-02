# Horus

An AI workspace for planning software work and having agents carry it out.
Teams collect project context on a shared canvas, turn a selection into a
spec, and an isolated container implements it across git worktrees and ends
with pull requests.

- `apps/web` — SvelteKit interface.
- `apps/api` — auth, database, signed upload URLs, realtime relay. Runs no files or containers.
- `apps/runner` — the daemon that owns workspace files, containers, worktrees, terminals and agents.
- `packages/shared` — API contract, generated types, wire protocols and UI components.

See [docs/development.md](docs/development.md) to run it locally,
[docs/architecture.md](docs/architecture.md) for how the pieces fit, and
[docs/todo.md](docs/todo.md) for what is built so far.
