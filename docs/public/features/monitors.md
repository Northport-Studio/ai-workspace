---
title: Monitors
slug: features/monitors
description: Flows that check your APIs step by step, cron monitors for scheduled jobs, environments, insights from your database and the alerts behind them, all running on your own runner.
section: How-to
group: Run a project
order: 20
updated: 2026-10-10
covers:
  - packages/monitors/src/*.ts
  - packages/shared/src/contract/monitors.ts
  - apps/api/src/lib/monitors/**
  - apps/api/src/lib/one-shot.ts
  - apps/api/src/v1/monitors-*.ts
  - apps/api/src/v1/insights.ts
  - apps/api/src/v1/monitor-proposals.ts
  - apps/runner/src/monitors.ts
  - docker/box/yard-check.ts
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/monitors/**
  - apps/web/src/lib/monitors/**
  - apps/web/src/lib/canvas/monitor-blocks.svelte.ts
  - apps/web/src/lib/canvas/blocks/Flow.svelte
  - apps/web/src/lib/canvas/blocks/Cron.svelte
  - apps/web/src/lib/canvas/blocks/Insight.svelte
  - apps/web/src/lib/canvas/blocks/Environment.svelte
  - packages/shared/ui/monitors/**
  - packages/shared/ui/canvas/FlowBlock.svelte
  - packages/shared/ui/canvas/CronBlock.svelte
  - packages/shared/ui/canvas/InsightBlock.svelte
  - packages/shared/ui/canvas/EnvironmentBlock.svelte
---

A workspace's **monitors** watch what your projects build once it runs:

- **Flows** are multi-step HTTP checks: log in, call an endpoint with the
  token you got back, check what it answered.
- **Cron monitors** expect a ping from a scheduled job and tell you when it is
  late, failed or stuck.
- **Environments** hold the values flows use, such as `HOST`, with secrets
  sealed.
- **Insights** turn a question about your database into a chart that refreshes
  by itself.

Monitors belong to a workspace and run on **its runner**, in the same box as
its agents: requests to your services and queries to your database come from
your machine, never from Yard's servers. Open them from the **Monitors** tab
next to Board and Files, put them on the board, or let an agent build them.

## Flows {#flows}

A flow is a list of steps, run in order. Each step is a request (method, URL,
headers, body) with:

- **Assertions**: the status code, the response time, a field that must exist
  or equal a value, a condition (`{{response.body.count}} gt 0`, with 23
  operators), or a JSON schema the body must match.
- **Captures**: a value taken from the response (`body.token`) that later
  steps use as `{{captures.token}}`.
- **Templates** anywhere in the URL, headers and body: `{{env.HOST}}` from the
  flow's environment, `{{steps.0.body.id}}` from an earlier step.
- **Run if**: a condition that skips the step when it is false.
- **Cleanup**: a step marked to run even after an earlier one failed, to delete
  what the flow created.
- **Retries**, a **timeout**, and **sensitive body** (the response is stored
  censored).

A flow runs on demand (**Run**), on a **schedule** (`30s`, `5m`, `1h` or a
cron expression like `*/15 * * * *` in a timezone; at most every 30 seconds),
or from outside through its **webhook URL** (`POST <api>/v1/hooks/flows/<token>`,
for a deploy or CI). **Test this step** in the editor runs one step on its own,
after the steps before it, without recording a run.

Import a flow's steps from a `curl` command, a Postman collection or an
OpenAPI document; bare `{{name}}` variables become `{{env.name}}`.

### What a run says

A run is **passed**, **failed**, **timeout** or **error**, with every step's
response (bodies kept up to 50 KB). A run is **inconclusive** when only the
runner was at fault: it was offline, too old, or its own network could not
reach anything. Inconclusive runs never count as downtime and never alert as a
failure. Runs are kept 30 days unless the workspace sets another number of
days (Monitors → Alerts → Run history).

### Your network or not {#network}

On a runner of your organization, or your own, flows may reach private
addresses (`10.0.0.5`, `localhost` on the runner): checking your own network
is the point. On Yard's official runners they may not: private, loopback and
cloud metadata addresses (`169.254.169.254`) are refused before any request,
also after a redirect.

## Environments {#environments}

An environment (`production`, `staging`) is a set of variables. A flow runs
with its own environment, or the workspace's default one; switching it on the
flow's block or in the editor changes the values the next run uses.

A **secret** variable is sealed as soon as it is saved. Yard never shows its
value again, not in the app, not to agents and not in run results: the runner
gets it for one run only, passes it to the check on its standard input (never a
file), and masks it in everything the run returns.

## Cron monitors {#cron-monitors}

A cron monitor has a schedule, a grace period and, optionally, the longest a
run may take. Its job pings its URL:

```bash
curl -fsS -m 10 --retry 3 https://api.yard.example/v1/ping/<token>/start
./backup.sh && curl -fsS -m 10 --retry 3 https://api.yard.example/v1/ping/<token> \
  || curl -fsS -m 10 --retry 3 https://api.yard.example/v1/ping/<token>/fail
```

A `/start` ping opens an execution and the next success or failure closes it,
with its duration; a job that only pings at the end works too (send
`{"durationMs": …}` as JSON to record how long it took). The monitor is
**healthy** after a success, **failed** after `/fail`, **late** when no ping
came by the next scheduled time plus the grace period, and **stuck** when a run
started and did not finish within its limit. A run more than twice as slow as
usual (with enough history) is flagged **slow**.

## Insights {#insights}

Connect a PostgreSQL database (Monitors → Insights → Sources), read its tables,
and choose which tables and columns may be used. Then ask a board a question.
**Your own agent account** (Claude Code) writes one SQL query for it, with its
tools off: Yard stores no model keys and needs no other AI service. Yard
accepts only a single `SELECT` (or `WITH … SELECT`); anything else, such as a
`DELETE`, is refused before it reaches the database. The query runs in the
workspace's box, in a read-only transaction with a 60-second limit and at most
10 000 rows, and becomes a card: a number, a table, a line or a bar chart.
Boards refresh on their own every so many minutes and keep the last 50
results per card.

Certificates are verified when the source requires TLS, unless you allow a
self-signed one. On official runners a source on a private address is refused.

## Alerts {#alerts}

A flow alerts once when it failed a number of runs in a row (3 by default),
again only after its cooldown (30 minutes) while it keeps failing, and once
when it recovers. A cron monitor alerts when it is late, failed or stuck, and
when it recovers. When the workspace's runner goes offline, one alert says so,
however many scheduled runs it misses, and another when it is back.

Alerts reach everyone who can see the workspace, viewers included: in Yard's
notifications, and by email for people with **Monitor alerts** on (Account →
Email; on by default). Add channels under Monitors → Alerts: an email address,
or a webhook. Slack and Discord webhook URLs get messages in their own format;
any other URL gets JSON with the event, the monitor and a link. Webhooks are
sent over https to public addresses only.

## The Monitors view {#view}

**Monitors** is the third view tab of a workspace, after Board and Files
(key `3`, or **Go to monitors** in the command palette). Its row has a
switcher for **Flows**, **Cron**, **Insights**, **Environments** and
**Alerts**, and the one button that makes something new in that section; on a
phone the view tabs are icons and the switcher is a menu. A link can name a
section: `…/monitors?section=cron`.

- **Flows** lists each flow with its status in words (Passing, Failing,
  Paused, Inconclusive, Not run yet), schedule, environment, the last runs as
  bars, response times as a line and when it last ran, with **Run** (or
  **Resume** for a paused schedule). Filter by All, Failing or Paused, or find
  one by name. **Import** reads steps from curl, Postman or OpenAPI.
- **The flow editor** has the steps on the left (with the recent runs under
  them), the open step in the middle with its tabs **Request**, **Checks**,
  **Captures** and **Execution**, and the step's last answer on the right, its
  body as a tree. Typing `{{` in a URL, header or body offers the
  environment's variables (a secret says so, not its value), earlier captures
  and steps. Edits save themselves a moment after you stop typing. The row has
  the flow's environment, schedule and alerts, **…** (rename, pause, delete)
  and **Run flow**; **← Flows** goes back to the list. A run opens on its own
  page from the list of runs.
- **A cron monitor** shows its executions as bars, their runtime as a line
  with slow ones marked, the ping URL with **Copy** and snippets for curl,
  crontab, Node and Python, and its schedule.
- **An insight board** takes a question at the top (**Ask**) and shows each
  answer as a card: a number with its trend, a line, bars or a table, with the
  query under it. **Change card** shows it another way, moves or removes it.
- **Environments** edits each environment's variables in place; **Alerts**
  lists the channels (with **Send test**), the recent alerts and how long runs
  are kept.

## On the canvas {#canvas}

**Add** on the board has **Flow…**, **Cron monitor…**, **Insight…** and
**Environment…**: pick one of the workspace's, or name a new one and it is
created. A flow block shows its steps as a pipeline with each step's last
result, live while it runs, with **Run now**, the environment it runs in and
**Open editor**; an environment block edits its variables in place, secrets
shown as set. A connector from an environment block to a flow block sets the
flow's environment, and changing it on the block redraws the connector.
Deleting a monitor block asks whether the monitor goes too. Frames carry no
meaning for monitors. See [the board](canvas.md#monitors-on-the-board).

## With agents {#agents}

In a terminal or an agent's turn, `yard flow`, `yard cron`, `yard env` and
`yard insight` work with the workspace's monitors (see the
[CLI reference](../reference/cli.md)): an agent can write a flow, run it, read
why a step failed, fix it and run it again in one turn, and put it on the
board with `yard-canvas monitor <id>`. When you ask for suggestions instead,
it proposes monitors as cards in the chat; nothing is created until you press
**Create** on one. A monitor block you select as context gives the agent its
definition and its last failure.
