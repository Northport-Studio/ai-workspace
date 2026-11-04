# What Yard takes from Eye of Horus

Eye of Horus is the earlier product Yard grew out of: a self-hosted AI
workspace with worktrees, agent chats, runners and hosted previews. Its code
is not part of this repository and nothing here depends on it. This page
records what was carried over, what is planned from it, and what else is
worth taking, so the reasoning survives without the reference checkout.

## Already carried over

Ported during the build, usually reshaped. The biggest change throughout:
in Eye of Horus the API ran git, PTYs and agent CLIs itself; in Yard the API
has no runtime and all of that moved to the runner (decision 1).

| Area | What came over | What Yard changed |
| --- | --- | --- |
| Runner link | outbound WebSocket, hello/welcome, backoff 1 s → 30 s, 60 s silence watchdog, close codes for bad hello, rejected token and superseded socket | pings from both ends, a wake check after sleep, "one runner per token" |
| Link registry (API) | pending-RPC map with timeouts, token looked up by sha256 | streams for terminals, turns and logins |
| Runner config | atomic write-then-rename, mode 0600 | the `yard` CLI, service install, self-update |
| POSIX users | one user per workspace, a group per org, chown for shared access | lives on the runner; `useradd`/`groupadd` instead of BusyBox `adduser` |
| Path safety | lstat + realpath on every component | plus `fs/safe.ts`: `O_EXCL | O_NOFOLLOW` writes renamed into place |
| Terminals | PTY wrapper with a resize channel, a scrollback ring, ref-counted attach, idle reaping | runs in the box |
| Agent sign-in | the CLI login state machines (find the auth URL in the output, feed the code back) | in a throwaway sandbox on a runner, not in the API |
| Agent turns | argv building for Claude Code and Codex, line-stream parsing | Cursor adapter is new; output is token-streamed |
| GitHub | App JWT, installation tokens, webhook verification, askpass credential injection, worktree add/remove, opening PRs | per-person GitHub connections are new |
| Accounts | sessions stored by hash, Argon2id passwords, AES-256-GCM sealing under a master key | email + password, invites by email, passkeys and TOTP |
| Realtime | a broker on the API, a ref-counted reconnecting browser socket | Yjs documents, presence |
| Web | diff parsing and highlighting, the Monaco workbench, the xterm bridge, chat composer and message rendering, rich mentions in messages (highlighted chips, grouped by kind, a context card on hover), modal and menu primitives, the screenshot capture harness | Svelte 5 runes, stateless components, tokens only; mentions are parsed from a message's text and context when it is shown, not stored |
| Automations | auto-approve a ready plan, auto-push and auto-open a pull request after a turn, acting as the worktree's owner | one set of switches per workspace instead of per repository with worktree overrides; they act as the person whose turn ended; pull requests carry the agent's summary and link to each other across repositories |
| Git state per worktree | one snapshot per worktree (ahead and behind the base, dirty, unpushed, behind the upstream, the PR with MERGEABLE / CONFLICTING / UNKNOWN), a merge or rebase left half done detected from the git dir, the conflict preview with `git merge-tree`, and one primary action from a fixed ladder | computed on the runner (`GitOps.status`, `containerStatus`); `mergeable` is stored per `container_repo`; the ladder (`git-ladder.ts`) is shared by the Git tab and the project's done bar, and uncommitted work comes before unpushed commits |
| Git actions | fetch, pull (fast-forward only), abort, a PR merge that refuses unless mergeable | "Update from `<base>`" merges the base and aborts on a conflict; no rebase, no force-push and no diverged dialog; a project's PRs merge all or none |
| Git events in the chat | pushes, pull requests opened and merged as lines in the worktree's chat | stored as `system` chat messages with `meta.git`, posted in each open chat of the project; said only when the stored state changes, so a button, the webhook and the sweep never post the same merge twice; the agent reads them in its history |
| Conflict flow | fetch the base, then a scripted chat message that has the agent merge, read every conflicted file, resolve and commit; the person pushes | `buildConflictPrompt` in `packages/shared/src/chat/`, a short form of the merge-conflict skill in the agent prompt; nothing runs in the background |
| GitHub in agent turns and terminals | `GIT_ASKPASS` (agent turns: git only, no `gh`; terminals also get `GH_TOKEN`, `GITHUB_TOKEN`) in the process's environment, nothing on disk (`buildGitToolingEnv`) | set by the runner (`git/tooling-env.ts`); the token is scrubbed from the chat stream; `yard worktree fetch` works without one (decision 19) |
| Rules | symlink-aware containment, "verify CLI output before writing a parser", headless permission mode | now in AGENTS.md |

What Yard does differently on purpose: the browser calls the API directly
with CORS and an origin guard (Eye of Horus proxied the API through
SvelteKit and relied on `SameSite=Strict` alone), Postgres with drizzle
instead of SQLite, an object store for workspace files, and email delivery
(Eye of Horus has none in its main app).

Later, from its diff view (`WorktreeDiff`): the git page asks for the file list
(numstat) and the whole diff together instead of after everything else, takes
each file's part of that diff when its lines add up to the numstat, fetches
the rest a few at a time, starts lockfiles and large diffs closed, and draws
at most 400 rows of a file until asked (todo 176).

## Planned from it

- **Hosting** — Eye of Horus's "apps runtime" is the model for
  [hosting.md](hosting.md): app kinds (`service`, `static`, `dockerfile`,
  `compose`, `database`), ports with a protocol (`http`, `ws`, `tcp`,
  `udp`), health checks before a route goes live, Traefik on a wildcard
  domain with DNS-01 or HTTP-01 certificates, a catch-all wake gateway for
  apps put to sleep after idle network traffic, deterministic host ports for
  raw TCP/UDP, database apps with credentials generated and kept by the
  control plane, volume scopes per environment, a reconciler that retries
  failed teardowns, and branch environments with a deployment state machine
  and a fingerprint of the config. In Eye of Horus the runner did both jobs
  (agent worktrees and previews); Yard splits them.
- **AI-drafted app settings** — Eye of Horus has a "Configure apps" chat
  template: the agent inspects one repository and answers with one fenced
  JSON block, the chat shows an Apply card, and the server re-reads the
  block from the stored message, validates it, and saves it. Yard plans the
  same for several repositories at once, from a canvas selection.
- **Admin panel** — Eye of Horus has `/admin` with Overview, Users, Orgs,
  Activity, AI usage, Storage, Database, Instances, Runners, Maintenance,
  Audit log, SSO, Slack and License. Its first admin is whoever completes
  setup while there are no users, guarded by an atomic "claimed" setting and
  a unique index allowing one admin. Yard's plan (roadmap) adds the console
  code and allows several admins.
- **AI usage** — one row per usage event (owner, org, chat, provider,
  model, tokens in and out, cache tokens, cost in integer micro-dollars,
  duration), with totals by user, provider, model and time bucket, and a
  log of whether a turn used a sign-in or a key and whether a person or a
  schedule started it.
- **Runner setup safety** — a boot PIN printed to the console for first
  setup (constant-time compare, locked after five tries), and an API URL
  that must be https except on loopback. The admin claim code follows the
  same idea.

## Checked against it after the 2026-10-03 round

The round's new parts were read side by side with Eye of Horus's code.
Taken from it then: a wider deny-list for API keys (members, invites,
sharing, storage credentials, admin user changes, as its CLI
tokens have), expiring CLI keys, an audit log that redacts by field name,
prompt-cache tokens counted apart and Codex's cached tokens taken out of its
input (as its usage parser does), at most ten people per mention, and its
Traefik lessons in [hosting.md](hosting.md). Where Yard went further than
Eye of Horus: keys stored only as hashes, device pinning for runners, the console code for the first admin, direct runner domains,
several API processes.

## Worth taking later

- **Audit log** — `audit_event` with actor (user, admin, system, schedule),
  kind, target and a JSON payload whose token- and secret-like keys are
  redacted; an admin view and an org view.
- **Sessions** — list your sessions with device and last use, revoke one
  (and revoking all of them also revokes CLI tokens there).
- **AI budgets and estimated cost** — Codex reports no cost; Eye of Horus
  estimates one from a price table per model and stores cost as integer
  micro-dollars; monthly budgets per org and per person with soft and hard
  limits checked before a turn starts.
- **A short-lived API token in terminals** — so agents and skills inside a
  box can call the API, with a fixed deny-list (no admin routes, no
  credential writes, cannot mint another token).
- **Org webhooks** — HMAC-SHA256 over timestamp and body, event and
  delivery headers, up to eight attempts with backoff capped at six hours,
  rotate secret, test and replay.
- **Web Push** — VAPID with the payload encryption written in-house and
  tested against the RFC vectors; a push-only service worker (no caching);
  action buttons in a notification backed by single-use tokens.
- **Budgets** — monthly AI spend per org with a soft threshold alert and an
  optional hard stop checked before each turn; the same for storage.
- **Password checks** — a breach check by k-anonymity that fails open, a
  denylist, and sign-in throttling per IP and per subnet with a growing
  delay per account instead of a lockout.
- **Preview access** — share links with an optional passphrase for hosted
  apps, enforced by forward-auth from the proxy.
- **Database browser** for preview databases (tables, rows, Redis keys).
- **Changelog** shown in the app after an update, required by policy for
  user-facing changes.
- **Skill packs** installable per user, org or instance (worktree, commit,
  merge conflict, plan mode, visual review), with an SSRF guard on install
  URLs.
- **API reference page** served from the generated OpenAPI document.

## Not taken

- No email in the product (Eye of Horus chose passkey-only accounts).
- The license server (Stripe checkout, signed license JWTs, image pull
  tokens): Yard is not licensed per seat.
- A single instance admin enforced by a unique index.
