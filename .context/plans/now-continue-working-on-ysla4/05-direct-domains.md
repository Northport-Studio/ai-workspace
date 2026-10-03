# Subplan: direct runner domains (main plan steps 19–25)

Scope for this round: **terminals and file downloads** go direct (the two
heaviest streams). Uploads, screenshots and the live view stay on the relay
and are tracked as follow-ups in docs/todo.md.

## Design decisions (made while reading the code)

- **Tickets** are `base64url(JSON payload) + "." + base64url(Ed25519 sig)`.
  Payload: `{ tid, aud: runnerId, sub: userId, ws, ctr, purpose: "terminal"|"file", terminalId?, exp }`.
  Signed with an API key kept sealed in `secret` (`instance`, `direct`, `ticket-key`),
  public half sent in `welcome.directKeys` (`[{ kid, publicKey }]`) with `welcome.webOrigins`.
- **One use, revocable:** `direct_ticket` rows (id, runner, user, workspace, purpose, expiresAt, usedAt).
  The runner calls API method `direct.authorize { ticketId }` once per connection; the API marks it used
  and re-checks the person's access (edit for a terminal, view for a file) right then.
- **Domain verification reuses the device key** pinned in phase 4: the API fetches
  `<url>/.well-known/yard-runner?nonce=…`; the runner answers `{ runnerId, version, signature }`
  with `signature = device key over "yard-runner-direct:v1:<nonce>"`, checked against `runner.device_public_key`.
  Only pinned runners can have a direct URL.
- **Runner server** (`apps/runner/src/direct/server.ts`): `Bun.serve` on `RUNNER_DIRECT_LISTEN`
  (`host:port`), TLS from `RUNNER_DIRECT_CERT`/`RUNNER_DIRECT_KEY` when given. Routes:
  `GET /.well-known/yard-runner`, `GET /terminals/:id` (WebSocket, ticket in subprotocol
  `yard-ticket.<ticket>`), `GET /files?path=&container=` (ticket in `Authorization: Yard-Ticket <ticket>`).
  Reuses `registry.openStream("pty.open")` and `registry.dispatch("fs.read")`. Origin must be one of
  `webOrigins`; per-IP limit 120 requests/minute.
- **API**: `PUT/DELETE /v1/orgs/{org}/runners/{id}/direct`, `POST …/direct/verify`,
  `POST /v1/workspaces/{ws}/direct { purpose, terminalId?, path?, container? }` → `{ url, ticket, expiresAt }`
  (409 `direct_unavailable` when the runner has no verified URL or is offline). Hourly re-check.
- **Web**: `TerminalClient.resolveUrl` may return `{ url, protocols, direct }`; a direct socket that
  closes before opening marks direct as failed for 5 minutes and retries via the relay at once.
  The terminal shows "direct" while direct.
- **CLI**: `yard runner direct set --listen <host:port> [--cert --key]` / `direct off` write the
  persisted config; the URL itself is set by an org admin on the Runners page (the runner never holds
  anything that lets it change API state). `yard runner doctor` reports the listener.

## Files

| Step | Files |
| --- | --- |
| 20 | packages/shared/src/protocol/link.ts (welcome), methods.ts (`direct.authorize`), apps/api/src/lib/direct-tickets.ts, db/schema/runner.ts (+direct columns, `direct_ticket`), ws/runner-link.ts (welcome) |
| 21 | apps/runner/src/direct/server.ts, direct/tickets.ts, config.ts, persist.ts, runner.ts |
| 22 | apps/api/src/v1/runners.ts, v1/direct.ts, contract/runner.ts |
| 23 | apps/web/src/lib/terminal/client.ts, session.svelte.ts, lib/state/direct.ts, Runners page Settings (URL field), deploy/Caddyfile.web |
| 24 | apps/runner/src/cli.ts |
| 25 | apps/runner/src/direct.test.ts, docs/runner.md, docs/security.md, docs/roadmap.md, docs/todo.md |

## Verify

`bun --filter @yard/runner test direct`, `bun --filter @yard/api test authz`, typecheck, codegen check.
