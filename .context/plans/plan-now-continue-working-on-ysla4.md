---
state: completed
last_updated: 2026-10-04T07:00:00Z
last_action: Finished phase 13 (scale-out first part: registry, forwarded runner calls, hub events across processes, leader jobs); all 13 phases done, with what could not be run here listed in docs/todo.md.
progress: 71/71
phases: 13
current_phase: 13
auto_continue: true
---

# Roadmap round of 2026-10-03: delivery, keys, fleet, admin, workspace, comments, scale-out

## Summary

Builds the "Next" section of [docs/roadmap.md](../../docs/roadmap.md) one phase per item: structured legal docs, Postmark email, API keys, runner device pinning, direct runner domains, the admin panel, storage buckets, a feedback button, the `yard` CLI (`login`, `workspace`), hosters in the CLI, the reworked workspace (todo steps 116–126), comments on blocks and spec/note lines, and a scale-out API. Anything that cannot be proven in this sandbox (no Docker, no root, no public IP, no real provider accounts, no multi-instance deployment) goes into `docs/todo.md` → "Needs a manual check" so it can be run later on another machine.

## Approach

`docs/roadmap.md` already holds the designs ("Next: delivery, keys, admin and the fleet", "Next: the workspace, reworked", "Needs another environment") and [docs/hoster.md](../../docs/hoster.md) holds the hoster plan; this plan turns them into ordered steps and does not repeat the designs. Big phases (5, 6, 7, 10, 11, 13) start by writing a **subplan** under `.context/plans/now-continue-working-on-ysla4/` that expands that phase from the roadmap text, so each phase's implementing context stays small (plan mode only allowed this one file today). Order deviates from the request in one place: **device pinning comes before direct domains**, because the roadmap makes a direct domain belong to a pinned machine. Hosters are limited to hoster.md "Order of work" item 1 (enrolment, link, CLI, Hosters page, one static app); items 2–7 stay tracked. Out of scope: billing, integrations, HTML email bodies, the Postmark bounce webhook, built-in ACME.

## Codebase context

- `docs/todo.md` — one line per build step, `bun run check:docs` (`scripts/check-docs.ts:11-17`) requires steps 1..N in order exactly once. Planned steps end at 132 (Phase 41, storage buckets). Steps 116–126 are the workspace rework (Phases 36–37). "Needs a manual check" starts at line ~303.
- `apps/web/src/routes/(legal)/terms/+page.svelte`, `privacy/+page.svelte` — 144/143 lines of hand-written HTML using `LEGAL` from `apps/web/src/lib/marketing/legal.ts` (operator, site, effective, emails); `(legal)/+layout.svelte` styles everything through `.legal :global(h1|h2|.meta|.summary…)`; `(legal)/+layout.ts` prerenders. Headings carry ids (`id="agreement"`). `markdown-it@14` is already a web dependency (used by `apps/web/src/lib/chat/markdown.ts`).
- `apps/web/Dockerfile` copies only `packages/shared` and `apps/web` before `bun --filter @yard/web build` — docs/legal must be copied too.
- `e2e/coverage.ts:44` maps `docs/**` to `none` (first match wins); `:169` maps `(legal)/**` and `lib/marketing/**` to `smoke`.
- `apps/api/src/lib/email.ts` — `transportFor(env, fetcher)` with `console | smtp | resend`; `Mailer` keeps an in-memory outbox (200). `apps/api/src/env.ts:36` `EMAIL_TRANSPORT` enum.
- `apps/api/src/middleware/auth.ts` — `sessionLoader` (cookie only), `requireAuth`, `requireInstanceAdmin` (flag or `ADMIN_EMAILS`). `apps/api/src/auth/session.ts:57` `resolveSessionToken` returns `{ user, sessionId }`. `apps/api/src/v1/feedback.ts` already uses `requireInstanceAdmin` for `GET /admin/feedback` (the roadmap's note that it only checks the flag is stale).
- `apps/api/src/db/schema/` — `runner.ts` (`runner`: scope, orgId, tokenHash, capabilities, version, lastSeenAt), `agent.ts` (`feedback`, `notification`, `chat*`), `storage.ts` (`org_storage`), `auth.ts` (`user.isAdmin`). Migrations go up to `apps/api/drizzle/0010_round6.sql`.
- `packages/shared/src/ids.ts:2` `ID_PREFIXES` (no `key`, `hst`, `app`, `cmt`, …).
- `packages/shared/src/protocol/link.ts:8` `LINK_PROTOCOL_VERSION = 1`, `LinkHello` at :34, close codes incl. `duplicate: 4011`; `apps/api/src/ws/runner-link.ts` resolves the runner by token hash (:44), waits for hello, sends `welcome` (:87).
- `packages/shared/src/protocol/hoster.ts` — types-only reserved hoster contract (`HosterHello`, `HosterAppSpec`, …), "no runtime code imports this file".
- `apps/runner/src/cli.ts` (813 lines) — the `yard` CLI; `main()` at ~:626 answers `login`/`workspace` with "not available yet" (:630); `RUNNER_COMMANDS` set.
- In-process API state blocking scale-out: `lib/link-registry.ts:92-98` (connections, pending, streams), `ws/doc-rooms.ts:55` (Yjs rooms), `ws/hub.ts:41` (presence), `ws/broker.ts:10` (channels), `ws/terminal.ts:31`, `lib/chat/engine.ts:70-108` (live turns), `lib/agents.ts:86-90` (logins, turns, writes), `lib/terminals.ts:14`, `lib/workspaces.ts:22,259` (placement cache, mirroring timers), `lib/containers.ts:46,766` (timers), `lib/one-time.ts`, `v1/workspace-content.ts:81` (pending uploads). `lib/rate-limit.ts` is already Postgres-backed.
- No comment model exists anywhere (`packages/shared/src` has no "comment").

## Phases

### Phase 1: Tracker entries and structured legal docs

#### 1. Add the round's planned steps to the tracker

- **File:** `docs/todo.md` (modified)
- **Why:** every phase below flips its own step; `check:docs` needs them in order.
- **Change:** after Phase 41 append planned phases with steps (numbering continues from 132):
  - Phase 42 — Planned: email, keys and the fleet → `133.` Postmark transport · `134.` API keys and CLI device login · `135.` Runner device pinning · `136.` Direct runner domains
  - Phase 43 — Planned: the admin panel → `137.` Admin claim, panel, audit log, AI usage
  - Phase 44 — Planned: feedback from anywhere → `138.` Feedback button
  - Phase 45 — Planned: the `yard` CLI beyond runners → `139.` `yard login`, `yard workspace`, `yard org`
  - Phase 46 — Planned: hosters, first slice → `140.` Hoster enrolment, link, `yard hoster`, Hosters page, one static app
  - Phase 47 — Planned: comments → `141.` Comments on blocks, spec lines and note blocks
  - Phase 48 — Planned: more than one API process → `142.` Scale-out API
  - Phase 49 — Planned: legal pages from Markdown → `143.` Legal docs in `docs/legal/`
  Each as `- [ ] N. <one sentence from the roadmap>`. Under "## Needs a manual check" add a subheading `### Round of 2026-10-03` (empty for now; later phases append to it).
- **Verify:** `bun run check:docs` prints `docs ok — …/143 steps done`.
- **Depends on:** —

#### 2. Move the legal texts into Markdown under `docs/legal/`

- **File:** `docs/legal/terms.md`, `docs/legal/privacy.md`, `docs/legal/README.md` (new)
- **Why:** structured legal docs that are edited as text, not Svelte.
- **Change:** convert each page's `<article>` body 1:1 (no wording changes). Front matter:
  ```yaml
  ---
  title: Terms of Service
  slug: terms
  description: The terms for using Yard: accounts and organizations, …   # the Seo description
  effective: 2026-10-02
  version: 1
  summary:
    - Your content and code stay yours. We only use them to run the Service for you.
    - …
  ---
  ```
  Body: `## 1. The agreement {#agreement}` (explicit anchor keeps today's ids), lists/emphasis as Markdown, facts as placeholders `{{operator}}`, `{{site}}`, `{{privacyEmail}}`, `{{legalEmail}}`, `{{supportEmail}}`, `{{effective}}`. README.md: the front-matter fields, placeholder list, "have a lawyer review; bump `version` and `effective` on every material change".
- **Verify:** every `id="…"` in the old Svelte page has a matching `{#…}` in the Markdown (`grep -o 'id="[a-z-]*"'` vs `grep -o '{#[a-z-]*}'`).
- **Depends on:** —

#### 3. Load and render legal docs at build time

- **File:** `apps/web/src/lib/marketing/legal-docs.ts` (new), `apps/web/src/lib/marketing/legal.ts` (modified), `apps/web/vite.config.ts` (modified)
- **Why:** the pages read the Markdown dynamically (any new file in `docs/legal/` becomes a page) while staying prerendered static HTML.
- **Change:** `const files = import.meta.glob("../../../../../docs/legal/*.md", { query: "?raw", import: "default", eager: true })`; skip `README.md`. A small front-matter parser (string scalars and one `summary:` list; no new dependency). Render with `new MarkdownIt({ html: false, linkify: true, typographer: false })` plus a core rule that strips a trailing ` {#id}` from heading text and sets it as the heading `id`. Substitute `{{key}}` from `LEGAL` before rendering; unknown keys throw at build. Export `legalDocs(): LegalDoc[]` and `legalDoc(slug): LegalDoc` (`{ slug, title, description, effective, version, summary, html }`). `LEGAL.effective` stays as a fallback only. In `vite.config.ts` add `server: { …, fs: { allow: ["../.."] } }` so the dev server may read `docs/`.
- **Verify:** `bun --filter @yard/web typecheck`; `bun --filter @yard/web build` succeeds.
- **Depends on:** 2

#### 4. Render `/terms`, `/privacy` and `/legal/[slug]` from the docs

- **File:** `apps/web/src/routes/(legal)/terms/+page.svelte`, `privacy/+page.svelte` (modified), `apps/web/src/routes/(legal)/legal/[slug]/+page.svelte` + `+page.ts` (new), `apps/web/src/lib/marketing/LegalArticle.svelte` (new)
- **Why:** same look, content from Markdown.
- **Change:** `LegalArticle` (props: `doc`) renders exactly today's structure: `<article><h1>{doc.title}</h1><p class="meta">Effective {date}</p><div class="summary"><p><strong>In short.</strong></p><ul>{#each doc.summary}…</ul></div>{@html doc.html}</article>` and `<Seo title="{doc.title} · Yard" description={doc.description} path="/{slug}" />`. Terms/privacy pages become `<LegalArticle doc={legalDoc("terms")} />`. `[slug]/+page.ts`: `export const entries = () => legalDocs().map(d => ({ slug: d.slug }))`, `load` throws `error(404)` for unknown slugs. The layout's `.legal :global(...)` styles apply unchanged.
- **Verify:** visual-review capture of `/terms` and `/privacy` at 1440×900 and 390×844 before (from `main`) and after: identical apart from nothing. Anchor links `/terms#agents` still scroll.
- **Depends on:** 3

#### 5. Ship docs/legal in the web image and map it in e2e coverage

- **File:** `apps/web/Dockerfile`, `e2e/coverage.ts`, `AGENTS.md`, `docs/todo.md` (modified)
- **Why:** the image build reads `docs/legal`; legal edits must run the smoke journey.
- **Change:** Dockerfile: `COPY docs/legal docs/legal` before `RUN bun --filter @yard/web build`. `e2e/coverage.ts`: add `"docs/legal/**"` to the public-pages rule at :169 **and** insert that rule before the `docs/**` → `none` rule at :44 (first match wins) — simplest: a new rule `{ why: "legal texts", paths: ["docs/legal/**"], run: ["smoke"] }` placed above :44. AGENTS.md repo map: `docs/legal/` — "terms and privacy, rendered by the web app". Tick step 143 `[x]`. Add to "Round of 2026-10-03": "**Web image with docs/legal (143).** `docker build -f apps/web/Dockerfile .` and open /terms — no Docker here."
- **Verify:** `bun run e2e:changed --dry-run` lists `smoke` for a change to `docs/legal/terms.md`; `bun run check:docs`.
- **Depends on:** 4

### Phase 2: Email through Postmark

#### 6. Add the Postmark transport

- **File:** `apps/api/src/env.ts`, `apps/api/src/lib/email.ts` (modified)
- **Why:** roadmap → "Email through Postmark".
- **Change:** env: `EMAIL_TRANSPORT: z.enum(["console","smtp","resend","postmark"])`, `POSTMARK_SERVER_TOKEN: optional`, `POSTMARK_MESSAGE_STREAM: z.string().default("outbound")`. In `transportFor` add a `postmark` branch: boot error without token; deliver = `POST https://api.postmarkapp.com/email`, headers `X-Postmark-Server-Token`, `Accept`/`Content-Type: application/json`, body `{ From, To, Subject, TextBody, MessageStream, Tag: message.kind, TrackOpens: false, TrackLinks: "None" }`, `AbortSignal.timeout(20_000)`. On non-2xx read `{ ErrorCode, Message }` and throw `Postmark refused (${ErrorCode}): ${Message}`; one retry on 5xx or timeout only. Update the `Mailer` doc comment.
- **Verify:** `bun --filter @yard/api typecheck`.
- **Depends on:** —

#### 7. Test, document and track Postmark

- **File:** `apps/api/src/lib/email.test.ts`, `docs/deploy.md`, `docker-compose.yml`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** in `email.test.ts`, next to the Resend stand-in test, one test: request shape (headers, tracking off, stream), a 406 refusal recorded as `error` without throwing, a 500 then 200 retried once, boot failure without token. deploy.md Email table: a `postmark` row (`POSTMARK_SERVER_TOKEN`, `POSTMARK_MESSAGE_STREAM`, sender signature). Pass the two vars through in `docker-compose.yml` api env. Roadmap: move Postmark to "Done" with *Verify elsewhere*. Todo: 133 `[~]`; manual check "**Postmark (133).** `EMAIL_TRANSPORT=postmark`, real server token, sign up and invite; check Postmark's activity shows no open/link tracking."
- **Verify:** `bun --filter @yard/api test email`.
- **Depends on:** 6

### Phase 3: API keys and CLI device login

#### 8. Schema for API keys and CLI logins

- **File:** `apps/api/src/db/schema/auth.ts`, `packages/shared/src/ids.ts` (modified); migration via `bun run db:generate`
- **Change:** `ID_PREFIXES` += `"key"`, `"cli"`. Tables per roadmap "API keys → Data": `api_key` (id `key`, ownerKind `user|org`, userId → user cascade, orgId → org cascade nullable, name, prefix, tokenHash unique, previousTokenHash nullable, previousExpiresAt nullable, scopes text[], role nullable, expiresAt, lastUsedAt, lastUsedIp, createdBy, revokedAt, createdAt). `cli_login` (id `cli`, codeHash unique, deviceTokenHash unique, hostname, requestedScopes text[], userId nullable, keyId nullable, sealedKey text nullable — the minted key sealed for one pickup, approvedAt, expiresAt 10 min, pickedUpAt). DB-backed, not `OneTime`, so it works with several API processes (phase 13).
- **Verify:** `bun run db:generate` writes `0011_*.sql`; `bun --filter @yard/api typecheck`.
- **Depends on:** —

#### 9. Key minting and bearer authentication

- **File:** `apps/api/src/lib/api-keys.ts` (new), `apps/api/src/middleware/auth.ts`, `apps/api/src/auth/session.ts`, `apps/api/src/middleware/origin-guard.ts` (modified)
- **Change:** `api-keys.ts`: `mintKey(kind)` → `yard_pk_` / `yard_ok_` + base32(32 bytes) + `_` + 6-char CRC32 checksum; `hashKey` sha256; `resolveApiKey(db, token)` (live hash, or previous hash while `previousExpiresAt > now`; refuses revoked/expired; org keys: refuses when the creator is no longer an org member; role = min(key.role, creator's current role)); `touch` writes `lastUsedAt/Ip` at most once a minute. `AuthContext` gains `apiKey?: { id, scopes, ownerKind, orgId, role }`. `sessionLoader`: when `Authorization: Bearer yard_…` is present and no cookie, resolve the key instead. `requireAuth` then applies (a) the scope rule: `GET/HEAD` need `read`, others `write`, `/v1/orgs/*/runners*` and `/v1/admin/runners*` need `runners`, `/v1/admin/*` need `admin` (personal key of an admin only); (b) the deny-list `KEY_FORBIDDEN` (`/v1/me/api-keys*`, `/v1/orgs/*/api-keys*`, sessions, password, passkeys, two-factor, agent sign-in, `/v1/admin/claim*`) → 403 `key_not_allowed`; (c) org keys: any scope resolving to another org → 404 (in `lib/scope.ts`/`workspace-scope.ts` compare `auth.apiKey.orgId`). Per-key rate limit via `limiter.hit("key:"+id, { max: 600, windowMs: 60_000 })`. Origin guard: skip only for requests with a bearer key and no cookie.
- **Verify:** typecheck; step 11's test.
- **Depends on:** 8

#### 10. API key and CLI login routes

- **File:** `packages/shared/src/contract/api-key.ts` (new, exported from `contract/index.ts`), `apps/api/src/v1/api-keys.ts`, `apps/api/src/v1/cli-login.ts` (new), `apps/api/src/v1/index.ts`, `apps/api/src/v1/authz.test.ts` (modified); `bun run codegen`
- **Change:** schemas `ApiKey`, `CreateApiKeyBody { name, scopes, expiresInDays?, role? }`, `CreatedApiKey { key: ApiKey, secret }`, `RotateApiKeyBody { graceHours = 24 }`, `CliLoginStart`, `CliLoginPoll`, `CliLoginApprove`, each with `.meta({ id })`. Routes: `GET/POST /v1/me/api-keys`, `DELETE /v1/me/api-keys/{id}`, `POST /v1/me/api-keys/{id}/rotate`; same under `/v1/orgs/{org}/api-keys` (org admin; role ≤ creator's). `POST /v1/cli/login/start` (anonymous, rate-limited by IP) → `{ code: "XXXX-XXXX", deviceToken, verifyUrl: PUBLIC_WEB_URL + "/cli/login?code=…", interval: 2 }`; `POST /v1/cli/login/poll { deviceToken }` → `{ status: "pending" | "denied" | "expired" }` or `{ status: "approved", key }` exactly once; `GET /v1/cli/login/{code}` (session) shows hostname + scopes; `POST /v1/cli/login/{code}/approve|deny` (session) mints the personal key "yard CLI on <hostname>". Every route in `authz.test.ts` with its policy and a sample request.
- **Verify:** `bun run codegen && bun --filter @yard/api test authz`.
- **Depends on:** 9

#### 11. Integration test for keys

- **File:** `apps/api/src/v1/api-keys.test.ts` (new)
- **Why:** auth + tenant isolation is a critical path (AGENTS.md "Tests").
- **Change:** with `createTestApp()`: a personal `read` key lists workspaces and is refused a POST (403); a key is refused `/v1/me/api-keys` (key_not_allowed); an org key cannot see another org's workspace (404); a member demoted to viewer: their `write` key can no longer write; revoke → 401; rotate with grace: both secrets work, after grace only the new one; device login: start → approve → poll returns the key once, second poll does not.
- **Verify:** `bun --filter @yard/api test api-keys`.
- **Depends on:** 10

#### 12. Account and org "API keys" pages, and the `/cli/login` confirmation page

- **File:** `apps/web/src/routes/(app)/account/api-keys/+page.svelte`, `apps/web/src/routes/(app)/[org]/settings/api-keys/+page.svelte`, `apps/web/src/routes/(app)/cli/login/+page.svelte` (new), `apps/web/src/lib/settings/api-keys.svelte.ts` (new), `packages/shared/ui/settings/ApiKeyRow.svelte`, `ApiKeyCreated.svelte` (new), `packages/shared/ui/settings.ts`, `apps/web/src/lib/catalog/targets.ts` (append), account/org settings nav (modified)
- **Change:** list (name, prefix, scopes, last used, expires), create dialog (name, scopes checkboxes, expiry), secret shown once with copy, rotate (grace select), revoke. `/cli/login?code=` shows hostname, requested scopes, Approve / Deny. Logic in the `*.svelte.ts` class; components stateless; tokens only.
- **Verify:** `bun run check:catalog`; visual-review of the three pages at both sizes; `bun run e2e:changed`.
- **Depends on:** 10

#### 13. Decision record and docs for keys

- **File:** `docs/decisions/0001-cli-credentials.md` (new), `docs/decisions/README.md`, `AGENTS.md`, `docs/security.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** decision: the CLI keeps its key in the OS keychain (macOS Keychain via `security`, libsecret via `secret-tool`, Windows Credential Manager), else a 0600 `~/.config/yard/credentials.json`; same exception as the runner's saved token. AGENTS.md "Secrets" bullet names this one exception. security.md: bearer keys, scopes, deny-list, origin guard skip. Roadmap: API keys → Done. Todo: 134 `[x]`.
- **Verify:** `bun run check:docs`.
- **Depends on:** 11, 12

### Phase 4: Runner device pinning

#### 14. Link protocol v2: device and challenge

- **File:** `packages/shared/src/protocol/link.ts` (modified)
- **Change:** `LINK_PROTOCOL_VERSION = 2`. `LinkHello.device` optional `{ publicKey (base64 Ed25519 raw), machineIdHash, hostname, os, arch }`. New frames `{ type: "challenge", nonce }` (API→runner) and `{ type: "proof", signature }` (runner→API), `{ type: "pending", reason: "device_change" }`, `{ type: "approved" }`. Close code `deviceRejected` (next free 40xx after the existing ones). Export a `deviceProofMessage(runnerId, nonce)` string builder used by both sides.
- **Verify:** `bun --filter @yard/shared typecheck`.
- **Depends on:** —

#### 15. Runner device identity

- **File:** `apps/runner/src/device.ts` (new), `apps/runner/src/link.ts` (modified)
- **Change:** `loadDevice(dataDir, runnerId)`: Ed25519 key in `<dataDir>/device.key` (0600, created on first use with `crypto.subtle.generateKey`); machine id from `/etc/machine-id` (Linux), `ioreg -rd1 -c IOPlatformExpertDevice` `IOPlatformUUID` (macOS), `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid` (Windows) via `HostExec` (system tools, not repository code); `machineIdHash = sha256(runnerId + ":" + id)`. Commit fixtures of the three outputs under `apps/runner/src/__fixtures__/device/` (macOS/Windows written from docs → manual check). `link.ts`: send `device` in hello, sign `challenge`, on `pending` log `link_pending_approval` once and keep pinging until `approved`/`welcome`; on `deviceRejected` exit 78 like a refused token.
- **Verify:** `bun --filter @yard/runner typecheck`.
- **Depends on:** 14

#### 16. API: pin, hold and approve

- **File:** `apps/api/src/db/schema/runner.ts`, `apps/api/src/ws/runner-link.ts`, `apps/api/src/lib/link-registry.ts`, `apps/api/src/lib/notify.ts` (modified); migration
- **Change:** `runner` += `devicePublicKey`, `deviceMachineIdHash`, `devicePinnedAt`, `deviceResetAt`; new table `runner_device_change` (id `rdc` prefix, runnerId, publicKey, machineIdHash, hostname, os, arch, ip, firstSeenAt, decidedAt, decision `approved|rejected|null`, decidedBy). In `runner-link.ts` after hello: protocol 1 → welcome as today, mark `unpinned`; protocol 2 → `challenge` → verify `proof` with the hello's key → no pin or after reset: pin and welcome; same key + same machine hash: welcome; else insert/refresh a `runner_device_change`, send `pending`, register in `LinkRegistry` as `pending` (`callRunner` throws 503 `runner_pending`; placement skips it), notify org admins (instance admins for official). A second connection with the same token now goes to `pending` instead of the 4011 takeover when its device differs. `LinkRegistry.approve(runnerId)` flips live and sends `approved` + `welcome`.
- **Verify:** typecheck.
- **Depends on:** 14

#### 17. Device routes and the Runners page

- **File:** `apps/api/src/v1/runners.ts`, `packages/shared/src/contract/runner.ts`, `apps/api/src/v1/authz.test.ts` (modified); `packages/shared/ui/app/RunnerRow.svelte`, `apps/web/src/routes/(app)/[org]/runners/` (modified), `packages/shared/ui/app/RunnerDeviceChange.svelte` (new, catalogued)
- **Change:** `GET /v1/orgs/{org}/runners/{id}/device`, `POST …/device-changes/{cid}/approve`, `POST …/device-changes/{cid}/reject` (closes the link with `deviceRejected`, response suggests rotating), `POST …/reset-device`; `/v1/admin/runners/{id}/…` equivalents. `Runner` DTO += `device: { state: "pinned"|"unpinned"|"pending", hostname, os, pinnedAt, pendingChange? }`. Runners page: banner "This runner connected from another machine" (old vs new hostname/os/IP, first seen) with Approve / Reject; "Reset device" in the row menu; "update to pin this runner" for protocol-1 runners. `bun run codegen`.
- **Verify:** `bun --filter @yard/api test authz`; visual-review of the Runners page with a pending change.
- **Depends on:** 16

#### 18. Pinning tests, compose mount and docs

- **File:** `apps/runner/src/link.test.ts`, `docker-compose.runner.yml`, `deploy/runner-compose.yml`, `docs/runner.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** full-stack tests (runner auth is critical): first connection pins; a copied data dir with another machine hash → pending, no RPC reaches it, approve → live without reconnect; reject → closed, runner exits 78; reset → next device pinned on trust; a protocol-1 hello still connects unpinned; token rotation keeps the pin. Compose files mount `/etc/machine-id:/etc/machine-id:ro`. runner.md trust model paragraph. Todo 135 `[~]`; manual check "**Device pinning on real machines (135).** macOS `IOPlatformUUID`, Windows `MachineGuid` (replace fixtures if they differ), compose runner with the host machine-id mount survives a container recreate without a device change; copy a data dir to a second machine and approve it."
- **Verify:** `bun --filter @yard/runner test link`.
- **Depends on:** 15, 17

### Phase 5: Direct runner domains

#### 19. Write the direct-domains subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/05-direct-domains.md` (new)
- **Why:** this phase spans API, runner, web and CLI; keep its detail out of this file.
- **Change:** expand roadmap "Direct runner domains" into steps 20–25 below with exact files after reading `apps/runner/src/pty/`, `apps/runner/src/fs/`, `apps/api/src/ws/terminal.ts`, `apps/web/src/lib/terminal/`, `apps/web/src/lib/realtime/` and the screenshot/download routes. Keep this plan's step numbers.
- **Verify:** subplan lists files and verify commands for each of 20–25.
- **Depends on:** 18

#### 20. Tickets: signing key, table, route and `direct.authorize`

- **File:** `apps/api/src/lib/direct-tickets.ts` (new), `apps/api/src/db/schema/runner.ts`, `packages/shared/src/protocol/link.ts`, `packages/shared/src/protocol/methods.ts` (modified)
- **Change:** Ed25519 ticket key sealed in `secret` (`direct-ticket`, with `kid`, rotatable); `welcome` carries `directKeys: [{ kid, publicKey }]` and `webOrigins`. `runner` += `directUrl`, `directStatus` (`unverified|ok|unreachable`), `directCheckedAt`, `directPublicKey`. Table `direct_ticket` (id, runnerId, userId, workspaceId, containerId, role, purpose, expiresAt 60 s, usedAt). `POST /v1/workspaces/{ws}/direct { purpose }` → `{ url, ticket, expiresAt }` (404 when the runner has no ok domain). API method `direct.authorize { ticketId }` → current user/role still valid and ticket unused → marks used.
- **Verify:** typecheck; authz entry.
- **Depends on:** 19

#### 21. Runner direct server

- **File:** `apps/runner/src/direct/server.ts` (new), `apps/runner/src/config.ts`, `apps/runner/src/runner.ts` (modified)
- **Change:** `Bun.serve` on `--listen` (default off) with optional `--cert/--key`; `GET /.well-known/yard-runner` answers the API's signed challenge; every other route requires a ticket (`Authorization: Yard-Ticket …`, WebSocket subprotocol `yard-ticket.<b64>`), checks signature/audience/expiry offline, then `direct.authorize` over the link once per connection. Routes reuse existing handlers: terminal attach (pty), file read/write, download/upload (through `fs/jail.ts` + `fs/safe.ts`), screenshot. CORS only for `webOrigins`; per-IP rate limit; logs never contain tickets.
- **Verify:** typecheck; step 25 test.
- **Depends on:** 20

#### 22. Domain registration and verification

- **File:** `apps/api/src/v1/runners.ts` (modified)
- **Change:** `PUT /v1/orgs/{org}/runners/{id}/direct { url }`, `DELETE …/direct`, `POST …/direct/verify`; verify sends a nonce over the link, fetches `https://<domain>/.well-known/yard-runner`, checks the runner's signature; re-checked hourly (leader-only job once phase 13 lands) and on reconnect. Only pinned runners may register a domain (409 `runner_not_pinned`).
- **Verify:** authz entries; `bun --filter @yard/api test runners`.
- **Depends on:** 20

#### 23. Web: direct when it answers, relay otherwise

- **File:** `apps/web/src/lib/realtime/direct.svelte.ts` (new), terminal/file/screenshot clients (modified per subplan), `apps/web/src/lib/workspace/WorkspaceFooter.svelte`, `deploy/Caddyfile.web` (modified)
- **Change:** probe `/.well-known/yard-runner` (1.5 s) when `directStatus === "ok"`; use direct with a fresh ticket per connection; a dropped direct socket falls back to the relay and reattaches the same terminal session; re-probe after 5 min. Footer shows "direct" / "relayed". Caddy `connect-src` adds `https: wss:`.
- **Verify:** visual-review of the footer; `bun run e2e:changed`.
- **Depends on:** 21, 22

#### 24. CLI: `yard runner direct`

- **File:** `apps/runner/src/cli.ts` (or `cli/runner.ts` after phase 9) (modified)
- **Change:** `yard runner direct set <url> [--listen …] [--cert … --key …]`, `yard runner direct off`; `doctor` checks DNS resolves, TLS valid, well-known answers.
- **Verify:** `yard runner direct --help` output.
- **Depends on:** 21

#### 25. Direct-mode tests and tracking

- **File:** `apps/runner/src/direct.test.ts` (new), `docs/runner.md`, `docs/security.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** full-stack (security critical): a ticket opens a terminal directly; a replayed ticket refused; a member removed after the ticket was issued refused at `direct.authorize`; a ticket for runner A refused by runner B; a non-allowed origin refused. Docs: trust model (inbound port). Todo 136 `[~]`; manual check "**Direct domains (136).** A runner behind Caddy/a tunnel at `runner-1.<domain>` with a real certificate; terminal and download direct in Chrome, Firefox and Safari (wss), footer says direct; kill the proxy → relay fallback reattaches."
- **Verify:** `bun --filter @yard/runner test direct`.
- **Depends on:** 23, 24

### Phase 6: Admin panel and claiming the first admin

#### 26. Write the admin subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/06-admin.md` (new)
- **Change:** expand roadmap "Admin panel and claiming the first admin" into steps 27–32 with exact files (read `apps/api/src/v1/runners.ts:140-160`, `v1/feedback.ts`, `lib/agents.ts` usage events, `apps/runner/src/agent/adapters/` usage emission, the org settings layout for page structure).
- **Depends on:** —

#### 27. Claim flow and `IGNORE_INITIAL_ADMIN`

- **File:** `apps/api/src/lib/admin-claim.ts`, `apps/api/src/v1/admin.ts` (new), `apps/api/src/env.ts`, `apps/api/src/index.ts` (modified)
- **Change:** `GET /v1/admin/claim` → `{ open, method: "code"|"button" }`; `POST /v1/admin/claim/request` prints `admin claim code for <email>: NNNN-NNNN (expires in 10 minutes)` to stdout (the documented exception to "never log a token"); code hashed in an `admin_claim` table (userId, codeHash, tries ≤5, expiresAt) so any API process can check it; `POST /v1/admin/claim { code }` sets `isAdmin` with `UPDATE … WHERE NOT EXISTS (SELECT 1 FROM "user" WHERE is_admin)` (race-safe). `IGNORE_INITIAL_ADMIN=1` skips the code; boot warning while set and no admin exists; refused when `PUBLIC_WEB_URL` is not localhost unless `IGNORE_INITIAL_ADMIN=force` (resolves the roadmap's open question conservatively).
- **Verify:** test in step 32.
- **Depends on:** 26

#### 28. Audit log, email log and AI usage recording

- **File:** `apps/api/src/db/schema/admin.ts` (new), `apps/api/src/lib/audit.ts` (new), `apps/api/src/lib/email.ts`, `apps/api/src/lib/chat/engine.ts` (modified); migration
- **Change:** tables `audit_event` (actor, action, target kind/id, redacted payload via `lib/redact.ts`, ip, at), `email_event` (to, kind, subject, transport, status, error, at — never the text), `agent_usage` (org, workspace, user, chat, provider, model, accountKind `signin|key`, inputTokens, outputTokens, costUsd, durationMs, at). `Mailer.send` writes `email_event` (optional dep, so tests without a DB still work); the chat engine records the adapters' `usage` event at turn end instead of dropping it. `feedback` += `status` (`new|seen|done`), `context` jsonb (used by phase 8).
- **Verify:** `bun run db:generate`; typecheck.
- **Depends on:** 26

#### 29. Admin routes

- **File:** `apps/api/src/v1/admin.ts`, `packages/shared/src/contract/admin.ts` (new), `apps/api/src/v1/runners.ts`, `v1/feedback.ts`, `v1/authz.test.ts` (modified)
- **Change:** `GET /v1/admin/overview`, `/orgs`, `/users`, `PATCH /users/{id}` (isAdmin, disabled; last admin cannot be demoted → 409), `DELETE /users/{id}/sessions`, `/runners` (fleet: official + org, version, online, last seen, device state), `/usage/ai?groupBy=org|user|provider|model|day&since=`, `PATCH /feedback/{id}`, `/email`, `POST /email/test`, `/audit`, `/system` (version, migrations, configured settings, master key source). Every mutating route writes `audit_event`. Policy `instance.admin` in `authz.test.ts` for all but the claim routes. `bun run codegen`.
- **Verify:** `bun --filter @yard/api test authz`.
- **Depends on:** 27, 28

#### 30. `/admin` pages

- **File:** `apps/web/src/routes/(app)/admin/+layout.svelte`, `+page.svelte` (overview), `orgs/`, `users/`, `runners/`, `usage/`, `feedback/`, `email/`, `audit/`, `system/` (new); `apps/web/src/lib/admin/*.svelte.ts` (new); `packages/shared/ui/admin/*` (new, catalogued)
- **Change:** claim screen when `open`; otherwise a left nav of the panels from the roadmap ("Panels"). Metadata and counts only, never workspace content. Hoster fleet is added in phase 10, Storage in phase 7.
- **Verify:** `bun run check:catalog`; visual-review of each panel at both sizes.
- **Depends on:** 29

#### 31. Move official-runner registration into /admin

- **File:** `apps/web/src/routes/(app)/admin/runners/+page.svelte` (modified)
- **Change:** "Register official runner" dialog calling the existing `POST /v1/admin/runners`; rotate token via `POST /v1/admin/runners/{id}/rotate-token`; device approve/reject from phase 4.
- **Verify:** visual-review; `bun run e2e:changed`.
- **Depends on:** 30

#### 32. Admin tests and docs

- **File:** `apps/api/src/v1/admin.test.ts` (new), `e2e/admin.test.ts` (new), `e2e/coverage.ts`, `docs/deploy.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** API test (privilege escalation is critical): two users racing the claim → exactly one admin; wrong code 5× → locked; claim closed after first admin; last admin cannot demote self; a usage row recorded for a scripted-agent turn. e2e journey: claim via code read from the stack log, open each panel; new area in `coverage.ts`. deploy.md: first-admin instructions. Todo 137 `[x]` (nothing environment-bound).
- **Verify:** `bun --filter @yard/api test admin`; `bun run e2e:changed`.
- **Depends on:** 31

### Phase 7: Storage buckets (todo step 132)

#### 33. Write the storage subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/07-storage.md` (new)
- **Change:** expand roadmap "Storage buckets: a registry, pinned workspaces, and migration" into steps 34–39 with every caller of `Storage.bucketFor(orgId)` (`apps/api/src/lib/storage.ts:42,77,83,101,113` and their callers, the runner's `storage.sign`, uploads in `v1/workspace-content.ts`, snapshots, `lib/retention.ts`) and `secretbox.ts` AAD rules.
- **Depends on:** 30

#### 34. Bucket registry and workspace pin

- **File:** `apps/api/src/db/schema/storage.ts`, `apps/api/src/db/schema/workspace.ts`, `packages/shared/src/ids.ts` (modified); migration
- **Change:** `storage_bucket` (id `bkt`, scope `instance|org`, orgId, provider `r2|s3|gcs|s3c`, endpoint, region, bucket, keyId, location label, isDefault, acceptsNew, createdAt); secrets sealed as `bucket:<id>`. `workspace.storageBucketId` nullable FK.
- **Depends on:** 33

#### 35. Boot import and per-workspace resolution

- **File:** `apps/api/src/lib/storage.ts`, `apps/api/src/index.ts` and every caller listed in the subplan (modified)
- **Change:** idempotent boot step: env `S3_*` → instance bucket, each `org_storage` → org bucket (re-seal secrets in code), pin every workspace to the bucket that holds its files today. `Storage.bucketForWorkspace(workspaceId)` replaces `bucketFor(orgId)` at every sign/list/delete; `bucketFor` remains only for "default for new workspaces".
- **Verify:** `bun --filter @yard/api test storage`; `bun --filter @yard/runner test workspace`.
- **Depends on:** 34

#### 36. Bucket routes and UI

- **File:** `apps/api/src/v1/storage.ts`, `apps/api/src/v1/authz.test.ts`, `apps/web/src/routes/(app)/admin/storage/` (new), `[org]/settings/storage` page, `apps/web/src/lib/workspace/NewWorkspaceDialog.svelte` (modified)
- **Change:** `GET/POST/PATCH/DELETE /v1/admin/storage/buckets[/{id}]`, `/v1/orgs/{org}/storage/buckets[/{id}]`, `POST …/{id}/test`; create-workspace body gains `storageBucketId` (default org default → instance default); picker in the dialog with location labels.
- **Verify:** authz; visual-review of the three surfaces.
- **Depends on:** 35

#### 37. Workspace migration job

- **File:** `apps/api/src/lib/storage-migration.ts` (new), `apps/api/src/db/schema/storage.ts` (modified), `apps/api/src/v1/storage.ts` (modified)
- **Change:** table `storage_migration` (workspace, from, to, state `copying|catchup|switching|done|failed`, copied, total, error). Copy via signed GET→PUT in the API (runner never holds keys); catch-up: refuse runner upload signs (409 `storage_migrating`), shorten URL lifetimes, wait for issued URLs to expire, final copy, switch pin in one transaction, `sync.now`. Resumable from `copying` on restart. `POST /v1/workspaces/{ws}/storage/migrate { bucketId }`, `GET …/storage/migration`. Old copy kept (deletion is a follow-up).
- **Depends on:** 35

#### 38. Migration UI and full-stack test

- **File:** workspace settings storage section in `apps/web/src/lib/workspace/SettingsDialog.svelte` (modified); `apps/runner/src/storage-migration.test.ts` (new)
- **Change:** progress bar, failure message, retry. Test (data integrity critical): two in-memory S3s, files written during migration land in the new bucket; a failure leaves the workspace on the old one; restart resumes.
- **Verify:** `bun --filter @yard/runner test storage-migration`; visual-review.
- **Depends on:** 36, 37

#### 39. Track storage

- **File:** `docs/roadmap.md`, `docs/todo.md`, `docs/deploy.md` (modified)
- **Change:** 132 `[~]`; manual check "**Bucket registry and migration (132).** Two real buckets (R2 + S3), move a workspace with a few hundred files between them while someone uploads; signed URLs across providers; GCS HMAC keys."
- **Depends on:** 38

### Phase 8: A feedback button in the top bar

#### 40. Feedback context in the contract and route

- **File:** `packages/shared/src/contract/` (where `FeedbackBody` lives), `apps/api/src/v1/feedback.ts` (modified)
- **Change:** `FeedbackBody.context` optional `{ path (no query), orgId?, workspaceId?, containerId?, appVersion, viewport: { w, h } }`; ids kept only when the sender can see them (same rule as `workspaceId` today); stored in `feedback.context` (column from step 28; if phase 6 is not done, add it here). Kinds shown as Idea / Problem / Other map to the existing `feature|bug|other` enum. `bun run codegen`.
- **Verify:** `bun --filter @yard/api test authz`.
- **Depends on:** 28 (or its column)

#### 41. `FeedbackDialog` and its state

- **File:** `packages/shared/ui/app/FeedbackDialog.svelte` (new), `packages/shared/ui/app.ts`, `apps/web/src/lib/catalog/targets.ts` (append), `apps/web/src/lib/feedback/feedback.svelte.ts` (new)
- **Change:** stateless dialog (kind segmented control, title, details, Send; props `open`, `value`, `sending`, `error`, `onchange`, `onsubmit`, `onclose`); the state class collects context from the current route and calls `POST /v1/feedback`; success toast "Thanks — sent".
- **Verify:** `bun run check:catalog`.
- **Depends on:** 40

#### 42. Buttons in both headers, admin view, tracking

- **File:** `apps/web/src/routes/(app)/[org]/+layout.svelte`, `apps/web/src/routes/(app)/[org]/w/[workspace]/+layout.svelte` (or `AppHeader.svelte` props), `apps/web/src/routes/(app)/admin/feedback/+page.svelte`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** "Feedback" button (icon + label, icon-only on phones) opening the dialog; admin list shows status, page and context, workspace link when the admin is a member. Todo 138 `[x]`.
- **Verify:** visual-review of org and workspace headers at both sizes; `bun run e2e:changed`.
- **Depends on:** 41

### Phase 9: The `yard` CLI beyond runners

#### 43. Split the CLI into modules

- **File:** `apps/runner/src/cli.ts` → `apps/runner/src/cli/index.ts`, `cli/runner.ts`, `cli/util.ts` (new; moved code)
- **Why:** 813 lines will triple; keep commands per file.
- **Change:** pure move: `main()` dispatch in `index.ts`, all `yard runner …` commands in `runner.ts`, `say/fail/arg/has` in `util.ts`. Update the build entry in `scripts/build-runner.ts` and the `bin` in `apps/runner/package.json` if they point at `cli.ts`.
- **Verify:** `bun --filter @yard/runner typecheck && bun --filter @yard/runner test`; `bun run apps/runner/src/cli/index.ts runner --help` unchanged.
- **Depends on:** —

#### 44. Credentials and API client for the CLI

- **File:** `apps/runner/src/cli/credentials.ts`, `apps/runner/src/cli/api.ts` (new)
- **Change:** profiles per API URL (`~/.config/yard/config.json`: current profile, api url, key id); secret in keychain per decision 0001 (`security add-generic-password` / `secret-tool store` / `cmdkey`, through `HostExec`), else 0600 `credentials.json`. `api.ts` wraps the generated client from `packages/shared/src/client` with `Authorization: Bearer`, `YARD_API_KEY` override, friendly errors for 401/403 `key_not_allowed`.
- **Verify:** typecheck.
- **Depends on:** 13, 43

#### 45. `yard login`, `logout`, `whoami`

- **File:** `apps/runner/src/cli/login.ts` (new), `cli/index.ts` (modified)
- **Change:** `yard login [--api <url>] [--scopes read,write,runners]`: `POST /v1/cli/login/start`, print the code and URL, open the browser (`open`/`xdg-open`/`start`), poll every `interval` until approved/denied/expired; `--with-key` reads stdin or `YARD_API_KEY` and checks it with `GET /v1/me`. `yard logout` revokes (`DELETE /v1/me/api-keys/{id}` is key-forbidden → use a dedicated `POST /v1/cli/logout` that revokes only the calling key; add to step 10's routes and authz). `yard whoami`. Remove the "not available yet" branch at `cli.ts:629-632`.
- **Verify:** step 47 test.
- **Depends on:** 44

#### 46. `yard org` and `yard workspace`

- **File:** `apps/runner/src/cli/workspace.ts`, `cli/org.ts` (new)
- **Change:** `yard org list|use <slug>`; `yard workspace list [--org]`, `yard workspace status <ws>`, `yard workspace shell <ws> [--project <c>]` (opens the existing terminal WebSocket via the API relay with the key, raw TTY, resize), `yard workspace pull <ws> [path] [--to dir]` and `push <ws> <local> [path]` through the existing `/fs` routes (respecting `base` for merges). `--json` on list/status.
- **Verify:** step 47 test.
- **Depends on:** 45

#### 47. CLI test, docs and tracking

- **File:** `apps/runner/src/cli-login.test.ts` (new), `docs/runner.md` (CLI section), `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** full-stack: device login approved through the API → key stored in a temp 0600 file; `workspace list` shows the stack's workspace; pull/push round-trips a file; a `read` key refuses push with a clear message. Todo 139 `[~]`; manual check "**CLI credentials and shell (139).** `yard login` on macOS (Keychain), Linux desktop (libsecret) and Windows (Credential Manager); `yard workspace shell` in a real terminal: colours, resize, Ctrl-C."
- **Verify:** `bun --filter @yard/runner test cli-login`.
- **Depends on:** 46

### Phase 10: Hosters in the CLI (first slice)

#### 48. Write the hoster subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/10-hosters.md` (new)
- **Change:** expand docs/hoster.md "Order of work" item 1 into steps 49–54, settling hoster.md's open question on the proxy (recommend Caddy with on-demand TLS + `ask` hook, since `deploy/Caddyfile.web` already uses Caddy) and listing items 2–7 as future todo entries.
- **Depends on:** 47

#### 49. Hoster data, ids and protocol at runtime

- **File:** `packages/shared/src/ids.ts`, `packages/shared/src/protocol/hoster.ts`, `apps/api/src/db/schema/hoster.ts` (new); migration
- **Change:** `ID_PREFIXES` += `hst`, `app`; drop "types only" from `hoster.ts` and add `HOSTER_METHODS` frames per hoster.md "Data model and names"; table `hoster` (mirrors `runner` incl. device pin columns, domain, tlsMode).
- **Depends on:** 48

#### 50. `/ws/hoster` link and hoster routes

- **File:** `apps/api/src/ws/hoster-link.ts` (new; reuses `LinkRegistry` generics or a second registry), `apps/api/src/v1/hosters.ts` (new), `authz.test.ts` (modified)
- **Change:** enrolment by token, hello/challenge/proof as runners (phase 4), `GET/POST /v1/orgs/{org}/hosters`, `DELETE …/{id}`, `POST …/{id}/rotate-token`, `/v1/admin/hosters`.
- **Depends on:** 49

#### 51. Hoster daemon and `yard hoster`

- **File:** `apps/runner/src/hoster/` (new: `daemon.ts`, `proxy.ts`, `link.ts`), `apps/runner/src/cli/hoster.ts` (new)
- **Change:** `yard hoster up --api --token --domain [--tls on-demand|files|off]`, `start`, `doctor` (DNS for `yard.<domain>` and `*.<domain>`, ports 80/443, Docker), `status`, `service …` (reuse `service.ts` with a `yard-hoster` unit name). The daemon serves one hard-coded static app at `hello.<domain>` through the proxy to prove DNS, TLS and routing.
- **Verify:** `yard hoster --help`; unit test of the proxy config generation against a fixture.
- **Depends on:** 50

#### 52. Hosters page and admin hoster fleet

- **File:** `apps/web/src/routes/(app)/[org]/hosters/` (new), org nav (modified), `apps/web/src/routes/(app)/admin/hosters/` (new), `packages/shared/ui/app/HosterRow.svelte` (new, catalogued)
- **Change:** like Runners: register (token + `yard hoster up` command), online/last seen/domain/TLS state, device pin, rotate, remove.
- **Verify:** visual-review.
- **Depends on:** 50

#### 53. Hoster link test

- **File:** `apps/runner/src/hoster.test.ts` (new)
- **Change:** a hoster enrols over the full stack, pins, appears online; the static app answers through the proxy on a local port with TLS off.
- **Depends on:** 51

#### 54. Track hosters

- **File:** `docs/hoster.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** 140 `[~]`; manual check "**Hoster on a public host (140).** A VPS with a public IP, `yard.<domain>` and `*.<domain>` DNS, `yard hoster up --tls on-demand`; `https://hello.<domain>` serves with a valid certificate; hoster survives reboot as a service." Append planned steps for hoster.md items 2–7 at the end of `docs/todo.md` (new Phase 50) so they stay tracked.
- **Depends on:** 53

### Phase 11: The workspace, reworked (todo steps 116–126)

#### 55. Write the workspace subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/11-workspace.md` (new)
- **Change:** one step per todo item 116–126 with exact files after reading `packages/shared/ui/canvas/BlockActionBar.svelte`, `CanvasToolbar.svelte`, `apps/web/src/lib/canvas/WorkspaceCanvas.svelte`, `canvas.svelte.ts`, `gestures.ts`, `packages/shared/src/canvas/model.ts` + `ops.ts`, `apps/web/src/lib/container/SpecPane.svelte`, `view.svelte.ts`, `apps/web/src/lib/workspace/WorkspaceFooter.svelte`, `packages/shared/ui/app/HistoryList.svelte`, and the `[workspace]` / `c/[container]` routes. Each sub-step gets its own visual-review and `e2e:changed` run.
- **Depends on:** —

#### 56. Block handling: action bar, preview switch, copy/paste, file origin, toolbar, mode icons (116–120)

- **File:** per subplan (mainly `packages/shared/ui/canvas/*`, `apps/web/src/lib/canvas/*`, `packages/shared/src/canvas/model.ts`)
- **Change:** implement todo 116–120 as written there; `preview: false` and the file block's repo origin are schema additions in `model.ts` (validated like `BlockPath`). Cross-workspace paste copies files through the API (bucket when configured, else runner-to-runner as moving a workspace does). Tick 116–120.
- **Verify:** `bun run check:catalog`; visual-review; `bun run e2e:changed`.
- **Depends on:** 55

#### 57. List view (121)

- **File:** per subplan (new `apps/web/src/lib/canvas/ListView.svelte` + `list-view.svelte.ts`; a per-person setting and per-workspace override)
- **Change:** todo 121; shared selection with the canvas. Tick 121.
- **Verify:** visual-review at 390×844 (Lists default) and 1440×900.
- **Depends on:** 56

#### 58. Nested group canvases and the hub (122–123)

- **File:** per subplan
- **Change:** todo 122 (second camera per group, open full size) and 123 (hub card at 0,0, Organize leaves room). Tick 122–123.
- **Verify:** visual-review; `bun run e2e:changed`.
- **Depends on:** 56

#### 59. Navigation, project view, footer (124–126)

- **File:** per subplan
- **Change:** todo 124 ("← Canvas" in full-screen views, "Leave project"), 125 (project canvas full page + live status card), 126 (one health indicator + History popover). Tick 124–126.
- **Verify:** visual-review; `bun run e2e:changed`.
- **Depends on:** 58

#### 60. Track the rework

- **File:** `docs/roadmap.md`, `docs/todo.md`, `docs/design/screens.md` (modified)
- **Change:** move entries to Done; manual check "**Workspace rework on touch devices (116–126).** Copy/paste between two browsers' workspaces on different runners; list view and nested canvases on an iPhone and an Android phone (pinch, long-press drag)."
- **Depends on:** 59

### Phase 12: Comments on blocks, spec lines and note blocks

#### 61. Comment model

- **File:** `apps/api/src/db/schema/comment.ts` (new), `packages/shared/src/ids.ts`, `packages/shared/src/contract/comment.ts` (new); migration
- **Change:** `ID_PREFIXES` += `cth`, `cmt`. `comment_thread` (id, workspaceId, containerId nullable, anchor jsonb, resolvedAt, resolvedBy, createdBy, createdAt), `comment` (id, threadId cascade, userId, body markdown ≤ 8 KB, mentions text[], editedAt, deletedAt, createdAt). Anchor (zod, validated like `BlockId`/`BlockPath`): `{ kind: "block", blockId }` | `{ kind: "text", doc: "spec" | "note", blockId?, from, to, quote }` where `from`/`to` are base64 Yjs `RelativePosition`s (they follow edits) and `quote` (≤ 300 chars) re-anchors when the positions are gone. Stored in Postgres, not the Yjs document: comments carry permissions and notifications and are not canvas history.
- **Verify:** `bun run db:generate`; typecheck.
- **Depends on:** —

#### 62. Comment routes and live events

- **File:** `apps/api/src/v1/comments.ts` (new), `apps/api/src/v1/index.ts`, `apps/api/src/lib/notify.ts`, `apps/api/src/v1/authz.test.ts` (modified)
- **Change:** `GET /v1/workspaces/{ws}/comments?container=&blockId=&doc=` (threads with comments), `POST …/comments` (new thread + first comment), `POST /v1/comment-threads/{id}/comments`, `PATCH /v1/comments/{id}` (own only), `DELETE /v1/comments/{id}` (own, or workspace admin; soft delete), `POST /v1/comment-threads/{id}/resolve|reopen`. Org/workspace resolved from the thread row (cross-tenant 404). Members and above write; viewers read (default — see chat). Broker events `comment.created|updated|resolved` on the workspace channel; `@mentions` and replies notify via `notify.ts`. `bun run codegen`.
- **Verify:** `bun --filter @yard/api test authz`.
- **Depends on:** 61

#### 63. Comment UI components

- **File:** `packages/shared/ui/comments/CommentThread.svelte`, `CommentComposer.svelte`, `CommentBadge.svelte` (new), `packages/shared/ui/comments.ts`, catalog targets (append)
- **Change:** stateless thread (avatars, markdown body via the existing chat markdown renderer passed in as a prop or rendered html, Resolve/Reopen, edit/delete own), composer with @mention picker props, a count badge.
- **Verify:** `bun run check:catalog`; visual-review of `/design-system`.
- **Depends on:** —

#### 64. Comments on canvas blocks

- **File:** `apps/web/src/lib/comments/comments.svelte.ts` (new), `apps/web/src/lib/canvas/CanvasBlock.svelte`, `packages/shared/ui/canvas/BlockActionBar.svelte` (modified)
- **Change:** state class per workspace (load, live events, optimistic post). "Comment" in the block action bar ("…" menu after step 56); a `CommentBadge` on blocks with open threads; the thread opens in a popover anchored to the block (a sheet on phones).
- **Verify:** visual-review; `bun run e2e:changed`.
- **Depends on:** 62, 63

#### 65. Comments on spec lines and note blocks

- **File:** `apps/web/src/lib/editor/comments-extension.ts` (new), `apps/web/src/lib/editor/RichEditor.svelte`, `apps/web/src/lib/container/SpecPane.svelte` (modified)
- **Change:** a TipTap extension that turns thread anchors into decorations (resolved via `Y.createAbsolutePositionFromRelativePosition` on the editor's Y.XmlFragment; fallback: first match of `quote`; else the thread is listed as "detached"), a "Comment" item in the selection menu creating `{ kind: "text", from, to, quote }`, a margin marker per line with threads, click → thread popover. Same for spec (`doc: "spec"`) and note blocks (`doc: "note", blockId`).
- **Verify:** visual-review of a spec with comments; `bun run e2e:changed`.
- **Depends on:** 64

#### 66. Comments journey and tracking

- **File:** `e2e/comments.test.ts` (new), `e2e/coverage.ts`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** two people: one comments on a block and on a spec line, the other sees it live, replies, resolves; the commented spec line moves after an edit above it and the marker follows. New area in `coverage.ts`. Roadmap "Comments" → Done; todo 141 `[x]`.
- **Verify:** `bun run e2e:changed`.
- **Depends on:** 65

### Phase 13: Scale-out API

#### 67. Write the scale-out subplan

- **File:** `.context/plans/now-continue-working-on-ysla4/13-scale-out.md` (new)
- **Change:** inventory every in-process map listed in "Codebase context" with its fate (DB table, owner-forwarded, leader-only, per-instance cache that is fine), and expand steps 68–71 with exact edits. Design to write down: Postgres is the only shared dependency (`LISTEN/NOTIFY` bus; Redis optional later); each API process has an `instanceId` and an internal URL; a runner's link lives on one instance (`runner_connection` row); calls and streams for that runner are forwarded instance-to-instance over an internal WebSocket authenticated with a key derived from the master key; Yjs rooms live on the instance holding the runner link (others proxy room frames); periodic jobs run under `pg_try_advisory_lock`.
- **Depends on:** —

#### 68. Cluster bus and instance registry

- **File:** `apps/api/src/lib/cluster/bus.ts`, `cluster/instances.ts` (new), `apps/api/src/db/schema/cluster.ts` (new), `apps/api/src/deps.ts`, `apps/api/src/env.ts` (modified)
- **Change:** `ClusterBus` interface with `InProcessBus` (default, tests) and `PgBus` (`LISTEN/NOTIFY`, payloads > 7 KB via a `bus_payload` row); `api_instance` table (id, internalUrl, startedAt, heartbeatAt; stale after 30 s). Env `CLUSTER=off|postgres`, `INTERNAL_URL`. `ws/broker.ts` publishes through the bus so hub events reach sockets on every instance; presence (`ws/hub.ts`) keyed by instance and merged.
- **Verify:** typecheck; existing tests green with `CLUSTER=off`.
- **Depends on:** 67

#### 69. Runner ownership and forwarding

- **File:** `apps/api/src/lib/link-registry.ts`, `apps/api/src/lib/cluster/forward.ts` (new), `apps/api/src/ws/terminal.ts`, `apps/api/src/ws/doc-rooms.ts` (modified)
- **Change:** `runner_connection` (runnerId PK, instanceId, connectedAt) claimed on hello (a stale owner is replaced; replaces the in-memory 4011 duplicate check across instances). `callRunner` / `openStream` on a non-owner forward over the internal socket; terminal and doc-room sockets on a non-owner proxy frames to the owner. `isOnline` reads the table.
- **Verify:** step 71 test.
- **Depends on:** 68

#### 70. Move remaining single-process state

- **File:** `apps/api/src/lib/chat/engine.ts`, `lib/agents.ts`, `lib/terminals.ts`, `lib/workspaces.ts`, `lib/containers.ts`, `lib/one-time.ts`, `v1/workspace-content.ts`, `lib/retention.ts` (modified)
- **Change:** per the subplan's inventory: live turns and logins owned by the runner's instance (state requests forwarded); pending uploads and one-time values to tables; placement cache invalidated via the bus; retention, PR sweep, mirroring and direct-domain re-checks run only under an advisory lock.
- **Verify:** `bun run test`.
- **Depends on:** 69

#### 71. Two-instance test, deployment and tracking

- **File:** `apps/runner/src/cluster.test.ts` (new), `apps/runner/src/testing/stack.ts` (modified: optional second API sharing the DB and an `InProcessBus` pair), `docker-compose.yml` (a commented `deploy.replicas: 2` example + Caddy LB), `docs/deploy.md`, `docs/architecture.md`, `docs/roadmap.md`, `docs/todo.md` (modified)
- **Change:** test (runtime lifecycle critical): runner linked to API A; a browser on API B opens a terminal, edits a canvas doc and sends a chat that streams back; A stops → runner reconnects to B and work continues. Remove "a deployment must run exactly one API process" from docs once green. Todo 142 `[~]`; manual check "**Scale-out on real Postgres (142).** Two or three API containers behind a load balancer with `CLUSTER=postgres` and a real Postgres (PGlite cannot test `LISTEN/NOTIFY` across processes): terminals, canvas collaboration and chat across instances; kill one instance mid-turn."
- **Verify:** `bun --filter @yard/runner test cluster`; full `bun run e2e` (shared infrastructure changed).
- **Depends on:** 70

## Data / API / Schema changes

Migrations (each via `bun run db:generate`, never hand-edited): `api_key`, `cli_login` (phase 3); `runner.device_*`, `runner_device_change` (4); `runner.direct_*`, `direct_ticket` (5); `admin_claim`, `audit_event`, `email_event`, `agent_usage`, `feedback.status`, `feedback.context` (6); `storage_bucket`, `workspace.storage_bucket_id`, `storage_migration` (7); `hoster` (10); `comment_thread`, `comment` (12); `api_instance`, `bus_payload`, `runner_connection`, pending-upload/one-time tables (13).

New id prefixes: `key`, `cli`, `rdc`, `bkt`, `hst`, `app`, `cth`, `cmt`.

Routes: listed per step (10, 17, 20, 22, 27, 29, 36, 37, 40, 45, 50, 62). Every one goes into `apps/api/src/v1/authz.test.ts`; `bun run codegen` after each phase that touches routes.

Wire: link protocol v2 (`device`, `challenge`/`proof`/`pending`/`approved`, `deviceRejected` close code; `welcome.directKeys`, `welcome.webOrigins`); API method `direct.authorize`; hoster frames go live; broker events `comment.*`.

Env: `POSTMARK_SERVER_TOKEN`, `POSTMARK_MESSAGE_STREAM`, `EMAIL_TRANSPORT=postmark`, `IGNORE_INITIAL_ADMIN`, `CLUSTER`, `INTERNAL_URL`; runner flags `--listen`, `--cert`, `--key`; hoster env from hoster.md.

## Implementation rules

- **Style:** follow AGENTS.md: Svelte 5 runes, stateless components in `packages/shared/ui` (each on `/design-system`), logic in `*.svelte.ts`, tokens only, `#lib/…` imports with extensions; one API file per resource with `createRoute` + `v1.openapi`; schemas in `packages/shared/src/contract/` with `.meta({ id })`; errors `throw new RequestError(status, code)`.
- **Tests:** `bun run typecheck`, `bun run test`, `check:codegen`, `check:docs`, `check:catalog` and `bun run e2e:changed` stay green per phase; full `bun run e2e` after phases 3, 4 and 13 (auth/link/core changes). New tests only where listed (11, 18, 25, 32, 38, 47, 53, 66, 71) — each guards auth, tenant isolation, the runner link, data integrity or runtime lifecycle. No other new tests.
- **Environment-bound work:** anything that needs Docker, root, a public IP/wildcard DNS, a real provider account (Postmark, buckets), real OS keychains or a multi-instance deployment is built and tested with the existing stand-ins, the step is marked `[~]`, and the exact command to run elsewhere is appended under `docs/todo.md` → "Needs a manual check" → "Round of 2026-10-03". Never mark such a step `[x]`.
- **Backwards compatibility:** protocol-1 runners stay accepted (unpinned) for one release; session cookies keep working unchanged next to bearer keys; `S3_*` and `org_storage` keep working via the boot import; `/terms` and `/privacy` URLs and heading anchors are unchanged; `CLUSTER=off` is the default and behaves exactly like today.
- **Forbidden:** keys or tickets in logs or query strings (the admin claim code is the one documented exception); a root `.npmrc`; new top-level dependencies without asking (Markdown front matter, Ed25519, CRC32 and the Postgres bus use what is already there); weakening the origin guard for cookie requests; the API touching Docker or workspace files; hand-edited migrations; skipping `authz.test.ts` entries.
- **Docs:** each phase updates `docs/todo.md` (append-only) and the matching `docs/roadmap.md` entry in the same commit; commit once per phase with a plain conventional message (no "phase N" prefix, no attribution).
- **Scope discipline:** no "while I'm here" refactors beyond the CLI split in step 43. HTML email bodies, the Postmark bounce webhook, built-in ACME, hoster items 2–7, bucket auto-selection, comment-to-agent context and Redis are parked.

## Risks

- **Plan size:** 13 phases is weeks of work; subplans keep each phase's context small, and every phase ships on its own. If a phase stalls on an environment limit, mark it `[~]`, record the manual check and move on.
- **Bearer keys widen the attack surface:** the deny-list and scope rules are enforced in one place (`requireAuth`) and covered by `api-keys.test.ts` plus the authz table.
- **Device pinning locks out legitimate compose runners:** host `/etc/machine-id` mount plus "Reset device"; protocol-1 grace release.
- **Direct mode opens an inbound port:** opt-in, ticket-gated, per-connection `direct.authorize`, rate-limited; tests for replay and revoked members.
- **Storage migration data loss:** copy-then-switch, old copy kept, resumable, a full-stack test with two S3 doubles; deletion of the old copy is deferred.
- **Comment anchors drifting:** Yjs relative positions plus the quote fallback, detached threads listed rather than lost.
- **Scale-out regressions in single-instance mode:** `CLUSTER=off` default keeps today's code paths; the two-instance test runs in CI, real Postgres proof is a manual check.
- **Legal page parity:** Markdown conversion could change rendering (lists, emphasis, ids); before/after screenshots at both sizes gate the phase.
- **Feedback request was cut off ("allows me to"):** the plan builds the obvious version; extras (screenshot, my feedback's status) wait for the product owner.
