# Subplan: scale-out API (main plan steps 67–71)

## Inventory of in-process state and its fate

| State | Where | This round |
| --- | --- | --- |
| Runner links (connections, pending RPCs, streams) | `lib/link-registry.ts` | stays with the process that holds the link; `runner_connection` says which; other processes **forward RPCs** (`call`) to it over `/internal/runner-call`; **streams** (terminals, agent turns, logins, doc rooms) still need the owning process → `runner_elsewhere` (409) elsewhere, and the load balancer must keep a workspace's browser traffic on one process until stream forwarding lands |
| Hub channels and presence | `ws/broker.ts`, `ws/hub.ts` | broker events go through the cluster bus: a `chat.message` published on process A reaches sockets on B. Presence stays per process (tracked) |
| Doc rooms (Yjs) | `ws/doc-rooms.ts` | per process; tracked with streams |
| Chat live turns, agent logins | `lib/chat/engine.ts`, `lib/agents.ts` | they ride on streams: same as streams |
| One-time values, pending uploads | `lib/one-time.ts`, `v1/workspace-content.ts` | tracked (to tables) |
| Rate limiter | `lib/rate-limit.ts` | already Postgres |
| Periodic jobs (retention, direct checks, PR sweep) | `lib/retention.ts`, `lib/direct-tickets.ts`, `lib/containers.ts` | each tick runs only on the process that holds a Postgres advisory lock for it |

## Pieces
- `CLUSTER=off|memory|postgres` (default off: exactly today's behaviour), `INTERNAL_URL` (how other processes
  reach this one), `CLUSTER_GROUP` (memory bus name, tests).
- `api_instance` (id, internal_url, started_at, heartbeat_at; stale after 30 s), `runner_connection`
  (runner_id pk, instance_id, connected_at), `bus_payload` (large bus messages).
- `ClusterBus`: `MemoryBus` (shared per group in one process, for tests) and `PgBus` (`LISTEN/NOTIFY`
  on `yard_bus`, a dedicated connection, payloads over 7 KB through `bus_payload`).
- `Cluster`: registers the process, heartbeats, keeps the map runner → process from bus messages
  (`runner.online` / `runner.offline`) and the table, `leader(job)` with `pg_try_advisory_lock`,
  `forward(...)` signing each internal call with an HMAC key derived from the master key.

## Test
`apps/runner/src/cluster.test.ts`: two API processes (two `bootApi` on one database, `CLUSTER=memory`):
a runner linked to A; B lists it online, calls an RPC on it (forwarded), a hub event published on B
reaches a socket on A, a stream from B is refused with `runner_elsewhere`; A stops → the runner
reconnects to B, and B serves it.
