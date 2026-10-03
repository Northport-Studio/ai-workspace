# Subplan: hosters, first slice (main plan steps 48–54; hoster.md "Order of work" item 1)

Goal: prove enrolment, the link, the CLI, the Hosters page and wildcard routing with one built-in
static app. No Docker, no app builds yet.

## Decisions

- **Proxy for this slice:** the hoster daemon serves HTTP itself (`Bun.serve`) and routes by `Host`:
  `yard.<domain>` → a health page (JSON on `/healthz`), `hello.<domain>` → the built-in static app,
  anything else → "no app here" (404). Traefik (hoster.md) comes with item 2, when app containers exist;
  the open question Caddy vs Traefik stays open until then.
- **TLS for this slice:** `--tls off` (behind the operator's own proxy or for local tests) and
  `--tls manual --cert --key`. `dns01` / `http01` are tracked for later.
- **Link:** `/ws/hoster`, same framing as the runner link (JSON frames, hello → challenge → proof →
  welcome, ping/pong, backoff). `HosterHello` gains `device` (the same `LinkDevice`), `name` is the
  hoster's own. Device pinning: the first proven device is pinned; another machine is refused with
  4013 until an admin presses **Reset device** (no approval queue in this slice — tracked).
- **Data:** `hoster` (id `hst`): scope official|org, orgId, name, tokenHash, domain, tlsMode, version,
  capabilities json, lastSeenAt, device pin columns, createdBy, createdAt. In-memory `HosterLinks`
  registry (online state); placement and app methods come with item 2.
- **Routes:** `GET/POST /v1/orgs/{org}/hosters`, `DELETE …/{id}`, `POST …/{id}/rotate-token`,
  `POST …/{id}/reset-device`; `GET /v1/admin/hosters`. A token is shown once, with the command
  `yard hoster up --api … --token … --domain …`.
- **CLI:** `yard hoster up --api --token --domain [--listen host:port] [--tls off|manual --cert --key]`
  (saves `<dataDir>/hoster.json` 0600 and starts), `yard hoster start`, `yard hoster status`,
  `yard hoster doctor` (DNS for `yard.<domain>` and a random `*.<domain>` name agree, the port can be
  bound, warns when a runner runs on the same machine). Data dir: `<runner data dir>/hoster`.
  `yard hoster service …` is tracked (reuse `service.ts` with a second unit).
- **Web:** Hosters in the org nav (`/:org/hosters`), list + register + remove + rotate + reset device;
  `/admin/hosters` list.

## Tests
`apps/runner/src/hoster.test.ts`: a hoster enrols over the full stack, pins its device, is online on the
Hosters page; `hello.<domain>` answers through the hoster's own server; another machine with the same
token is refused until Reset device; a wrong token is fatal.
