# Subplan: admin panel (main plan steps 26–32)

## Decisions

- Claim codes live in `admin_claim` (userId, codeHash, tries, expiresAt), not in memory, so any API
  process can check them. Code format `NNNN-NNNN`, 10 minutes, 5 tries, printed to stdout as
  `admin claim code for <email>: …` (the one documented exception to "never log a token").
  Claiming runs `UPDATE "user" SET is_admin = true WHERE id = $1 AND NOT EXISTS (… is_admin)`,
  so two people racing cannot both win.
- `IGNORE_INITIAL_ADMIN=1` skips the code, only when `PUBLIC_WEB_URL` is localhost/127.0.0.1;
  `IGNORE_INITIAL_ADMIN=force` allows it anywhere. Warning at boot while it is set and no admin exists.
- "An admin exists" = a user with `is_admin`, or a signed-up user whose email is in `ADMIN_EMAILS`.
- `audit_event` (actor, action, target kind/id, redacted JSON payload, ip, at) for every admin mutation.
- `email_event` written by `Mailer` (to, kind, subject, transport, status sent|failed|logged, error) —
  never the text. Mailer gets an optional `record` callback set in `createDeps`.
- `agent_usage` per finished turn from the adapters' `usage` events (summed), with org, workspace,
  user, provider, model, accountKind (signin|key), tokens, cost, duration.
- `feedback.status` (new|seen|done) and `feedback.context` (jsonb; used by phase 8).
- `user.disabled_at`: a disabled person's sessions are ended and sign-in refused.

## Routes (all `instance.admin` except the claim)

`GET /v1/admin/claim`, `POST /v1/admin/claim/request`, `POST /v1/admin/claim` (user);
`GET /v1/admin/overview`, `/orgs`, `/users?q=`, `PATCH /users/{id}` ({ isAdmin?, disabled? }),
`DELETE /users/{id}/sessions`, `GET /runners`, `/usage/ai?groupBy=&days=`, `PATCH /feedback/{id}`,
`GET /email`, `POST /email/test`, `GET /audit`, `GET /system`.

## Web

`/admin` (in the `(app)` group) with `SettingsLayout`-style nav: Overview, Orgs, Users, Runners,
AI usage, Feedback, Email, Audit, System. Claim screen when the claim is open. Logic in
`apps/web/src/lib/admin/admin.svelte.ts`; shared components `AdminStat` (no — reuse `StatTile`),
`AuditRow`; tables built from existing `SettingsListRow`/`StatTile`.

## Tests

`apps/api/src/v1/admin.test.ts`: claim race, wrong code ×5 locks, closed after first admin,
IGNORE_INITIAL_ADMIN localhost-only, last admin cannot be demoted, disable ends sessions,
a turn's usage recorded (engine unit via insert), feedback status, audit written. authz entries.
