# Decisions

Short records of choices that shape the codebase. Add one when introducing a
dependency or departing from an existing pattern.

| # | Decision | Why |
| --- | --- | --- |
| 1 | The API has no runtime; runners own files, git and containers | A runner can live on any machine (server, GPU desktop); the API stays a stateless broker and never executes untrusted code |
| 2 | The runner drives Docker through the `docker` CLI | Present wherever Docker is, makes `--gpus` and interactive `exec` trivial, no SDK to track |
| 3 | The web app is a static SPA that calls the API directly (CORS + cookie) | No proxy layer to keep in sync; deployable to any static host; web and API must share a parent domain |
| 4 | Yjs for canvas, notes and spec, persisted by the runner as plain files under git | Live collaboration with files as the durable, agent-editable form |
| 5 | PGlite when `DATABASE_URL` is unset (development and tests) | Zero-setup Postgres semantics; production always uses a real server |
| 6 | Agent credentials are a sealed bundle in the API database, materialised on a runner only for the duration of a turn | A user's account works on any runner; tokens are not left on disk |
| 7 | The canvas is hand-written DOM + SVG | Blocks are rich DOM (editors, code); a canvas library would fight that |
| 8 | Tiptap (headless) for rich text | Collaborative rich-text editing is not reasonable to rewrite; all chrome and styling stay ours |
| 9 | One POSIX user per workspace, group per org, home = workspace | Kernel-level isolation between workspaces; `~` is the workspace, `~/<container>` a task |
| 10 | SigV4 presigning is written in-repo | ~100 lines with WebCrypto; avoids pulling the AWS SDK into the API |
| 11 | Every agent turn is self-contained: the prompt carries the recent conversation instead of resuming the CLI's own session | A chat is shared: the next message may come from another person, with another account or agent, on another runner. CLI session files also live beside the credentials, which exist in a box only for one turn |
| 12 | One deployment-wide GitHub App, plus each person's own GitHub connection | Pushes, pull requests and merges are made as the person who pressed the button; a personal token is the fallback when no App is configured |
| 13 | Agents never push or open pull requests | People do that from Yard with their own token after reviewing the diff, which also limits what prompt injection can reach |
| 14 | Chat and container state changes go through one place each (`ChatEngine`, `Containers`) with hooks between them | The stage machine stays small and testable; nothing else writes those rows |
| 15 | End-to-end tests are `bun test` files that boot the API, a stand-in GitHub, a runner and a browser in one process | The stack needs Bun at runtime; no database, Docker, GitHub or bucket is needed to run them |
| 16 | markdown-it (no raw HTML) renders chat and notes | Already needed for the note ↔ markdown conversion; with HTML off its output needs no separate sanitiser |
| 17 | API keys are bearer secrets checked in one place, and the `yard` CLI keeps its key in the OS keychain, or else in a 0600 file | Scripts and the CLI need a credential without a browser; what a key may call (scopes, a fixed deny-list, an org key's one organization) is decided by `keyRefusal` before any route runs. A CLI on a server has no keychain, so like the runner's own saved token the key may live in a file only its user can read: the one exception to "never write a token to a file" besides the runner's token |
| 18 | A box reaches the API only through its runner's link (`box.call`), with a signed per-turn or per-terminal box session and a fixed list of operations | The `yard` command in a box needs Yard (worktrees, projects) without an API key that would work from anywhere; the runner already holds the only connection, and naming the box's workspace itself keeps a session from reaching another |
| 19 | Agent turns and terminals get a GitHub token in their process environment (`GH_TOKEN`, `GITHUB_TOKEN`, `GIT_ASKPASS` + `YARD_GIT_TOKEN`) | An agent that cannot `git fetch` cannot merge the base or resolve a conflict, and `gh pr view` is how it reads a review. The token is the person's own (who sent the message or opened the terminal), else the installation's for a mounted repository; it lives in that process's environment only, is never written to a file, is scrubbed from logs and from the turn's chat stream, and a shell keeps the one it started with. Decision 13 stands as a rule of the prompt and of review, no longer as something the box cannot do: the person's token can push, so an agent's turn has the reach of the person who started it on GitHub |
| 20 | Hosting routes app traffic through Traefik v3 (`traefik:v3.4`) in a container, configured by files the runner writes | Proven for wildcard previews in Eye of Horus. Routes are file-provider entries, one router per host (`Host()` per public port), written only after the app's health check and only for hosts under the runner's verified domain or its edge names, so the internet-facing proxy needs no Docker socket and asks for no stray certificates; `team` hosts use forward-auth to the runner, which listens only on the proxy network's gateway. Read, write and idle timeouts are off on the `web` entrypoint, so WebSockets and dev servers are not cut. Without Docker a runner runs no apps |
| 21 | Hosting is a feature of the runner, not a separate daemon; free names on a public edge (`yrd.sh`) reach the customer's runner by an outbound tunnel (or by proxy to its address), and Yard never runs customer apps itself | One machine, one enrolment, one link and one settings page instead of two of each; an app on its workspace's runner needs no bucket. The old reason for separate hosters (an internet-facing proxy beside workspace files) is kept as an option, not a default: **Use for workspaces** off makes a hosting-only runner, and every former hoster became one. Domains serve only after a DNS TXT proof, so no org can claim another's. The edge only forwards (no app, source, database or body), so it is cheap to run and holds nothing worth stealing; tunnels let machines with no inbound port get a URL, with a one-minute API-signed ticket in the subprotocol, the same design as direct-address tickets. Proxy mode is signed per request so the edge's limits cannot be bypassed. Cookie isolation between free names needs `yrd.sh` on the Public Suffix List (an operations task) |

## Allowed third-party UI/runtime libraries

Svelte, SvelteKit, Tailwind, Geist fonts (self-hosted), Monaco, xterm.js,
Yjs, Tiptap core + ProseMirror, highlight.js, markdown-it, Hono, zod,
drizzle, postgres.js, PGlite, openapi-fetch, Playwright (tests and
screenshots only). Anything else needs a row above. No design frameworks and
no icon packages.
