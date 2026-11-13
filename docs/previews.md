# Private previews of ports in a box

An agent (or a person in a terminal) starts a server in a project's box:
`vite dev` on 5173, a Bun API, `python3 -m http.server 4173`. A person of
the project opens it from Yard at a **private address behind Yard's
sign-in**, hot reload included. No app is set up, no runner needs hosting,
and nothing is exposed: no port opens on the runner and no public tunnel
(cloudflared, ngrok) is used.

This is not hosting ([hosting.md](hosting.md)). Hosting builds an app from
a worktree into a container of its own on a runner with hosting on, behind
Traefik, under a domain. A port preview is whatever already listens in the
box, as it is, through the API.

## How a request reaches the box

```
browser ──HTTPS + WS──▶ API (preview host) ══ runner link: preview.open stream ══▶ runner
                                                                     │ docker exec python3 -c RELAY <port>
                                                                     ▼
                                                           box: 127.0.0.1:<port>
```

1. Every port has a host `<port>-<project slug>-<project id>.<preview
   domain>` (`previewLabel` in `apps/api/src/lib/previews.ts`). The slug is
   only for people to read: the label is looked up by the id at its end and
   must be the canonical one for that project and port.
2. The API process answers preview hosts itself, before anything else
   (`apps/api/src/index.ts`): such a request is not Yard's API. After the
   sign-in check (below) it opens a `preview.open` stream to the project's
   runner over the runner's link and sends the request as **edge-tunnel
   frames** (`packages/shared/src/protocol/tunnel.ts`): `open`, the body as
   `data` frames, `end`. The answer comes back as `response` and `data`
   frames, with `window` frames for flow control (the body helpers are in
   `packages/shared/src/protocol/tunnel-mux.ts`, shared with the edge
   tunnel). A WebSocket is `open` with `websocket: true`, answered by
   `ws.open` (or a refusal as `response`), then `ws.frame` both ways. Each
   link stream carries one exchange.
3. The runner (`apps/runner/src/box/port-proxy.ts`) never connects to a
   box's address: a runner in a container or on Docker Desktop has no route
   to it, and dev servers usually listen on 127.0.0.1 only. Instead, every
   TCP connection is a small relay **inside the box**: `docker exec -i …
   python3 -c RELAY <port>` connects to the port on the box's loopback
   (127.0.0.1, then ::1) and pipes it over stdin and stdout. The runner
   speaks HTTP with Bun's own client to a loopback listener of its own
   process (one per box and port, closed after two idle minutes) whose every
   accepted connection is such a relay, so keep-alive reuses one relay for
   many requests. A port has at most 32 relays at once.
4. The server in the box is browsed at `localhost:<port>`, as on a laptop:
   `Host: localhost:<port>`, an `Origin` or `Referer` of the preview host
   rewritten to `http://localhost:<port>` (so CSRF checks that compare
   Origin with Host pass), `X-Forwarded-Host` and `-Proto` set. Going back,
   a `Location` to `localhost:<port>` points at the preview host again, and
   `Domain=localhost` is dropped from cookies. Vite's HMR client connects
   to the page's own host, so hot reload works with no setting.

A preview never starts a box: a stopped box answers 502 "not running".
While a preview exchange is open it holds the box like a terminal does, so
the idle sweeper leaves it alone. The process driver (tests) runs the relay
on the host, where "the box's loopback" is the machine's.

## Which ports there are

`preview.ports` (runner method) runs a short Python script in the box that
reads `/proc/net/tcp` and `/proc/net/tcp6` for listening sockets and
`/proc/<pid>/fd` for the process holding each, with its parents and command
line. Sockets whose owner it cannot see are left out. On the process driver
only processes whose environment has `YARD_BOX=<box id>` count.
`GET /v1/containers/{id}/previews` returns them with their addresses.

There is no event for it: the web app asks every four seconds while
something shows the ports (the Ports view, or the chat while the agent has
background work running) and the tab is visible.

## Who can open a preview

The rule is the one of a `team` app: anyone who can see the project
(`workspaceAccess`, viewers included).

- **Tickets.** `POST /v1/containers/{id}/previews/{port}/open` (the Open
  buttons), `POST /v1/hosted/auth/ticket` (the web app's `/open-app` page,
  which signs a visitor in first) and the box op behind `yard app ticket`
  answer with a ticket: HMAC-signed with a key derived from the master key,
  five minutes, for that one host, and a redirect to
  `<host>/__yard/auth?ticket=…&next=…`.
- **The cookie.** `/__yard/auth` checks the ticket and sets
  `__yard_preview` on that host only (no `Domain`): HMAC-signed claims
  (host, person, expiry in twelve hours), `HttpOnly`, and over https (or on
  `*.localhost`) `Secure; SameSite=None; Partitioned`, so the Ports view can
  show the preview in a frame on Yard's page. A script sends the ticket as
  `x-yard-ticket` instead (`yard-shot` does it by itself).
- **Every request** checks the cookie's signature, host and expiry, and the
  person's access again (cached for 30 seconds), so someone removed from the
  workspace loses the preview within half a minute.
- Without a sign-in a page navigation is sent to the web app's
  `/open-app?url=…`; anything else gets 401, and a frame gets a page saying
  to open the preview in a tab (no sign-in can happen in a frame).
- Yard's session cookie (`yard_session`) and `__yard_preview` are removed
  from what the server receives, and `Set-Cookie` for either is removed from
  its answers. `x-yard-ticket` never reaches it.

## Where it shows

- **The chat.** A background process of the agent that listens on a port
  (itself or a process below it: `npm run dev` → `vite`) gets an **Open
  :5173** button next to Stop; a port no row holds (a shell of the agent's
  CLI started it, or someone's terminal) is listed under the rows with its
  own Open. Open goes to a new tab, signed in.
- **The Ports view** of a project (`?tab=ports`, beside Apps): every port
  with its process, **Show here** (a frame under the list, sandboxed, on the
  port's own origin) and **Open in tab**.
- **The agent.** `yard preview` lists the ports with their addresses and
  `yard preview <port>` prints one; the project prompt says so, and says
  never to open a public tunnel.

## Pages

A project's pages (`pages/` of its directory, docs/public/features/pages.md)
are served the same way, on a host of the preview domain of their own:
`pages-<project slug>-<project id>.<preview domain>` (`apps/api/src/lib/pages/host.ts`).
The API checks it before any preview host (both are one label under the same
domain) and answers it from the project's runner (`pages.read`): `/pages/…` as
the file is now, `/v/<sha>/pages/…` at a version, so files beside a page
resolve at the same version. Nothing outside `pages/` is served, and a link
planted there is never followed.

- **Sign-in** is a preview's: a ticket (`POST /v1/containers/{id}/pages/open`,
  or `POST /v1/pages/{id}/open` for a page reached by its link) turns into a
  host-only `__yard_page` cookie at `/__yard/auth`. A ticket is for the whole
  project (someone who can see the workspace) or for one page and the version
  its link shows (someone it was shared with); access is checked again on
  every request, cached for 30 seconds, and dropped at once when a page's
  sharing changes.
- **What goes out**: `Content-Security-Policy` allows only the host itself
  (`'self'`, `data:`, `blob:`, inline scripts and styles), `connect-src
  'none'`, no forms, and `frame-ancestors` Yard's web app only; `nosniff`, no
  referrer, no cookie of Yard's.
- **`/__yard/page.js`** is added to every HTML answer: it talks to the Pages tab
  by `postMessage` with Yard's web origin only (where a click or selection was,
  the page's height; the pins to draw, where to scroll, the older version to
  compare with).

## Publishing a port

From the box: `yard preview publish <port>` and `yard preview unpublish <port>` (box CLI ops `previews.publish`, `previews.unpublish` in `apps/api/src/lib/box-cli.ts`). They go through `PublishedPorts.publish` and `unpublish`, so the rules below hold; they default to the address the dialog would propose and to `team`.

A person of the project (not a viewer) can also give a port an address of
its own on a hosting runner, for the **team** or the **public**, without
setting it up as an app: `<label>.<domain>`, under one of the runner's
verified domains or a free name on the edge (`<label>.<edge domain>`).
Nothing is built: requests go to the port as it runs now.

**Where.** Only on the runner that holds the box, and only with hosting on
there (`PublishedPorts.place` in `apps/api/src/lib/published-ports.ts`):
that runner reaches the box itself, so no runner talks to another and the
API is not in the path. Another runner of the org would need a relay
between runners (roadmap). A runner older than 0.39.0 is told to update.

**How a request reaches the box.** The API sends `preview.publish` (a
`PublishedRoute`: box, port, host, `edge`, visibility, until, the listening
pid). The runner (`apps/runner/src/hosting/published.ts`) writes
`dynamic/port-<id>.yml`: one router for the host, to the runner's own
hosting server (`daemonUrl`), with `yard-team-auth` for a team host and
`yard-strip-headers`; an edge name goes on the `tunnel` entrypoint, or
behind `yard-edge-auth` in proxy mode, as an app's does (`appRouteConfig`).
`Hosting.serve` finds the host among the published ports and relays the
request into the box through the same loopback bridge a preview uses
(`BoxPortProxy.address`), with the same rewriting (`boxRequestHeaders`,
`boxResponseHeaders`): browsed at `localhost:<port>`, redirects back to the
public host. WebSockets are upgraded on the runner's server and piped.
`__yard_app`, `yard_session`, `__yard_preview`, `x-yard-ticket` and
`x-yard-edge` never reach the box, and the box cannot set Yard's cookies. A
stopped box answers 502 "not running"; a request in flight holds the box.

**Who can open it.** Team: forward-auth as for a team app; `checkTicket`
finds a live published port by its host and accepts only a ticket checked
by the runner that serves it, for someone who can see the workspace.
Public: anyone. Any member may publish either way (decided with the
feature).

**Names.** Under an own domain the default is `<project slug>-<port>`;
`yard`, `hello`, `www` and `doctor-*` are the runner's own, and a host an
app or another port has is refused (`409 host_taken`). An edge name is a
`public_host` row (`published_port_id` set), so the edge's namespace, the
org's label limit (`409 label_limit`), usage and suspensions apply as for
apps (`edgeEntries`, `scheduleEdgeSync`); its default is
`<project slug>-<port>-<8 characters>`, stable for the project and port, or
`<project slug>-<port>-<org>` with readable names. A typed one must pass
`validEdgeLabel`. One `published_port` row per project and port is kept
after unpublishing, so the address comes back.

**How long.** `until`: `process` (the runner reads the box's ports every
5 s while one is published so, and drops the port once its pid no longer
listens there), `box` (dropped when the box stops), `manual` (kept, 502
while the box is stopped). The runner tells the API with
`preview.unpublished`; closing or deleting the project, or turning hosting
off, unpublishes too. The runner keeps its list in `published.json`, and the
API sends the whole list on every reconnect (`preview.published`).

**Where it shows.** The chat asks about a port that starts listening while
it is open (`PortNotice`, under the background work; "Don't ask in this
project" is `preferences.previews.quiet`), the dialog is
`PublishPortDialog`, published rows say "Public at …" / "Team at …", the
Ports view lists every published port with Change and Unpublish, and the
Apps tab counts them. Changes go out as `preview.published` on the
project's channel. `GET …/previews` carries `published`, `proposals` and
`publishing` per caller; `PUT` and `DELETE …/previews/{port}/publish`
change it. Every change is audited (`port.published`, `port.changed`,
`port.unpublished`).

## Setting it up

The API's `PREVIEW_URL` names where previews live, e.g.
`https://preview.example.com`: port hosts are then
`<label>.preview.example.com`, so `*.preview.example.com` must resolve to
the API and its proxy needs a wildcard certificate for it. Unset, a local
instance (API on localhost) uses `http://preview.localhost:<API port>`,
which browsers resolve by themselves; elsewhere previews are off (ports are
listed, nothing opens, and the Ports view says why).

Prefer a domain outside `COOKIE_DOMAIN` (as `yrd.sh` is for the edge): under
the same parent, a preview's page could set cookies for that parent.

## Limits and open work

- **Several API processes** (`CLUSTER=postgres`): a preview request must
  reach the process that holds the runner's link. Another process answers
  503 "Reload the page"; it does not forward yet.
- **Projects only.** The workspace's own box has no preview hosts.
- **HTTP and WebSocket only**, as on the edge: no raw TCP. A WebSocket
  message is at most 1 MiB; a request body at most 64 MiB.
- **A server bound to the box's network address only** (not loopback, not
  `0.0.0.0`) is not reached; that is rare for dev servers.
- **Tickets in the address** are reusable for their five minutes, as team
  apps' are.
