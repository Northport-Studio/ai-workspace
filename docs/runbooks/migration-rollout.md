# Rolling out the new data model (DM44)

This runbook is for an instance admin. It covers moving orgs to the new model one at a time, rolling an org back, the 30-day soak, and the cleanup that may only follow it. Nothing here deletes data until the last section, and that section runs only when the soak gate allows it and Henrik has approved the drop.

There are three places to work from:

- **The API** (instance admins only): `/v1/admin/migrations/…`. The admin pages call these routes.
- **The API host shell**, against `DATABASE_URL`, for when the pages are not at hand: `bun apps/api/src/lib/migrate/cli.ts soak | dry-run [<org>] | cleanup <step> --confirm <step>`. It prints JSON. `soak` exits 1 while the gate is closed, and a refused cleanup exits 1. Flags and rollbacks need the runners, so the shell CLI does not offer them.
- **Each computer**: `yard runner layout status | rollback <project-id> | prune-backups [--confirm]` (`--org <id>` on a multi-org runner).

## 1. Dry run

```
GET /v1/admin/migrations/dry-run[?org=<id or slug>]
bun apps/api/src/lib/migrate/cli.ts dry-run [<org>]
```

The dry run changes nothing. For each org it reports:

- the org's flag and the mode that follows from it
- the data migration jobs still to run, and those that failed
- for each project: whether it would move, its items without a bundle, and its tasks or containers with no item yet
- `blockers`, in words: a computer that is offline or too old for the move, a last move that failed, unmerged rows, failed jobs

The shell CLI cannot reach the runners, so it only reports projects that have no computer at all.

Clear the blockers of an org before you turn it on. A failed job is retried with `POST /v1/projects/{project}/migrations/retry`.

## 2. Staged enablement per org

The instance setting `LAYOUT_V2_MOVE` (`off`, `rehearse` or `on`; `on` by default, so an upgrade moves every project by itself) works as a kill switch. Set it on `/admin/system` under *Instance settings* (it takes effect when the API restarts), or with the environment variable, which wins over the panel (docs/deploy.md → Environment). Each org flag overrides it:

| `LAYOUT_V2_MOVE` | Org flag | What the background pass does for the org |
| --- | --- | --- |
| `off` | any | nothing, for every org |
| `rehearse` or `on` | `on` | moves its projects |
| `rehearse` or `on` | `off` | rehearses only, and the owner's Move button is refused (`409 migration_off`) |
| `rehearse` or `on` | none | follows `LAYOUT_V2_MOVE` |

Before a staged rollout, `bun apps/api/src/lib/migrate/cli.ts check` (or `GET /v1/admin/migrations/check`) lists every old table's rows and where they go, and what the upgrade cannot place (each kept in `legacy_archive`).

The suggested order, for an operator who wants it staged instead:

1. Set `LAYOUT_V2_MOVE` to `rehearse` for the whole instance (Instance settings, then restart the API).
2. Turn orgs on one at a time:
   ```
   PUT /v1/admin/migrations/orgs/{org}/flag   {"state": "on", "reason": "first org"}
   ```
3. Watch the org's projects go live on layout v2 (`GET /v1/admin/migrations`, plus the project banner) before you turn on the next org.

The first time an org is turned on is recorded as when it went live. Each project that lands on v2 is recorded too.

## 3. Rollback per org

```
POST /v1/admin/migrations/orgs/{org}/rollback   {"reason": "what went wrong"}
```

This turns the org's flag off first, so no pass moves it again. It then asks each project's computer to put the folder back on layout 1 from its backup, byte for byte, and marks the project live on v1. The data model needs no rollback of its own: the old columns are still written alongside the new ones until the cleanup.

The answer lists an outcome for each project:

- `rolled_back`
- `already_v1`
- `failed`, with the reason
- `offline`, when the computer was off. On that computer, stop Yard and run `yard runner layout rollback <project-id>`, start Yard, then call the rollback again. A second rollback is harmless.

Every rollback restarts the soak clock, and so does a move that rolled itself back.

## 4. Soak gate

```
GET /v1/admin/migrations/soak
bun apps/api/src/lib/migrate/cli.ts soak
```

This shows the days since the last go-live or rollback, the rollbacks in the last 30 days, the recorded events, and each check of the gate. Cleanup is allowed only when all of these hold:

- `soak_days`: at least 30 days since the last go-live or rollback
- `zero_rollbacks`: no rollback in the last 30 days
- `layout_v2`: every project not archived is live on layout v2
- `cli_version`: every machine seen in the last 30 days runs Yard 0.77.0 or newer (`CLEANUP_MIN_CLI_VERSION` in `apps/api/src/lib/migrate/soak.ts`; raise it to the release whose `yard` CLI no longer calls `/v1/workspaces`)
- `data_jobs`: no data migration job pending, running or failed

## 5. Cleanup (gated, after approval)

Each step is prepared and stays separate from the others. The SQL steps live in `apps/api/drizzle/cleanup/`, outside the migration journal, so a normal start never applies them. Run them in this order:

| Step | Kind | What it removes |
| --- | --- | --- |
| `item-legacy-links` | sql | `item.container_id`, `item.task_id` |
| `task` | sql | the `task` table |
| `container` | sql | the `container` table and the foreign keys that point at it (the columns stay) |
| `entity-link` | sql | the `entity_link` table |
| `github-identity` | sql | the `github_identity` table (sealed tokens in `secret` are not touched) |
| `old-event-names` | code | the old `container.*`, `workspace.status` and `plan.changed` events |
| `workspaces-alias` | code | the `/v1/workspaces/…` routes |
| `v1-path-helpers` | code | the layout v1 path helpers |
| `layout-backups` | runner | `backup-layout-v2/` on each computer |

A step is refused (`409 cleanup_refused`, with every reason) unless all of these hold:

- the gate is open
- the steps before it are applied
- its preflight finds nothing left unmerged
- the running release no longer reads what the step removes (`CLEANUP_CODE_READY` in `apps/api/src/lib/migrate/cleanup.ts`, filled by the release that drops that code)
- the admin types the step id to confirm

For each step:

1. Get Henrik's approval for the drop.
2. Take a backup: `pg_dump "$DATABASE_URL" > yard-before-<step>.sql`, and keep it.
3. Run the step:
   ```
   POST /v1/admin/migrations/cleanup/{step}   {"confirm": "<step>"}
   bun apps/api/src/lib/migrate/cli.ts cleanup <step> --confirm <step>
   ```
4. Check `soak` again: the step shows as applied.

A code step records that a release shipped the removal. The `layout-backups` step works the same way: on each computer, run `yard runner layout prune-backups` to see what would go, then run it again with `--confirm`. It only removes backups of projects still on layout v2 whose move finished at least 30 days ago. Then record the step through the API.
