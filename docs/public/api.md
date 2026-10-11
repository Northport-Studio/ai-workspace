---
title: API reference
slug: api
description: Yard's HTTP API, generated from its OpenAPI document; authenticating with API keys, scopes, limits and errors.
section: Reference
order: 1
updated: 2026-10-10
covers:
  - apps/api/src/app.ts
  - apps/api/src/lib/api-keys.ts
  - packages/shared/src/generated/openapi.json
---

Everything the web app does goes through the same HTTP API, and you can
call it too. The reference below is generated from the API's own OpenAPI
document every time the site is built, so it lists exactly the routes the
API serves.

## Base address

Every route lives under `/v1` on the API's origin, for example
`https://api.useyard.app/v1/health` (a self-hosted Yard uses its own
`PUBLIC_API_URL`). Requests and answers are JSON.

## Authenticating

From a script or another service, use an **API key** in the
`Authorization` header:

```sh
curl -H "Authorization: Bearer $YARD_API_KEY" https://api.useyard.app/v1/orgs
```

- **Personal keys** (`yard_pk_…`) act as you, with the role you have now in
  each organization. Create them under **Account settings**, **API keys**.
- **Organization keys** (`yard_ok_…`) act for one organization only, with
  at most the role they were created with. Organization admins create them
  under **Settings**, **API keys**.

A key is shown once when it is created; only a hash is stored. Keys can
expire, be rotated (the old secret keeps working for a grace period) and be
revoked. The `yard` CLI gets its own key when you run `yard login`.

### Scopes

| Scope | Allows |
| --- | --- |
| `read` | `GET` requests. |
| `write` | Every other method. |
| `runners` | Managing runners (`/v1/orgs/{org}/runners`). |
| `admin` | Instance administration (`/v1/admin`); only on an instance admin's personal key. |

Some things can never be done with a key, whatever its scopes: managing
keys, sessions, passwords, passkeys and two-step sign-in, agent sign-ins,
connecting GitHub and approving a CLI sign-in.
Sign in to the app for those. An organization key also cannot reach a
person's own settings.

## Limits

Each key may make 600 requests a minute. Over that the API answers `429`.

## Errors

A failed request answers with a status and a JSON body with a
human-readable `error` and a stable `code`, for example
`{"error": "This API key needs the \`write\` scope for this.", "code": "key_scope"}`.

- `401`: not signed in, or the key is unknown, revoked or expired.
- `402`: `plan_required`, the organization's plan has no room for this: a
  new editor, a viewer on Solo, or a change by someone who is read-only
  while the organization is over its seats. The body names the plan that fits in `plan`
  ([Plans and billing](features/billing.md)).
- `403`: signed in, but not allowed (a missing scope, a role too low).
- `404`: not found, also when something exists in an organization you
  cannot see.
