---
title: Monitors
slug: features/monitors
description: Flows that check your APIs step by step, cron monitors for scheduled jobs, environments and the alerts behind them, all running on your own runner.
section: How-to
group: Run a project
order: 20
updated: 2026-10-11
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
  - apps/api/src/lib/chat/prompt.ts
---

A workspace's **monitors** watch what your projects build once it runs:

- **Flows** are multi-step HTTP checks: log in, call an endpoint with the
  token you got back, check what it answered.
- **Cron monitors** expect a ping from a scheduled job and tell you when it is
  late, failed or stuck.
- **Environments** hold the values flows use, such as `HOST`, with secrets
  sealed.

Monitors belong to a workspace and run on **its runner**, in the same box as
its agents: requests to your services and queries to your database come from
your machine, never from Yard's servers. The usual way to get them is to ask
for them on a board: the agent drafts them from your repositories, and
nothing runs until you turn a draft on. **Monitors** in the sidebar lists
what runs and what waits for you.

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

Insights are no longer part of Monitors. A question to your database is now a
**stat**, a block on any board: an agent writes one read-only query, you
approve it, and the block shows the answer. Every insight board from before
is a tab of the board "Stats"; a block that showed one on another board says
so and has **Open tab**. See [Stats](stats.md).

The databases stats ask are listed on the Monitors page under **Databases**
(`…/monitors?section=insights` opens it): each with its name, its address
without the password, and how many stats use it. **Rename** changes the name,
**Read tables again** reads its tables and columns anew (after a migration),
and **Remove** deletes it from Yard together with the queries and results of
the stats that use it; the database itself is not touched. **Connect a
database** adds one.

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

**Monitors** is a place in the workspace's sidebar (key `4`, or **Go to
monitors** in the command palette). Beside it the sidebar says how many
monitors wait for you: drafts on boards and monitors a project has not
merged. The page is one list:

- **Drafts on boards**: one row per board tab that has drafts, with how many
  there are of each kind and how many are ready, **Open board**, and
  **Turn on N** for the ready ones.
- **Waiting in projects**: one row per project with monitors it has not
  merged, with **Open project** and **Merge N**.
- **Running**: every flow and cron monitor that is turned on. A flow says its
  status in words (Passing, Failing, Paused, Inconclusive, Not run yet), its
  schedule and environment, when it last ran, its last runs as bars, and has
  **Run now**. A cron monitor says its schedule and when its job last ran and
  how long it took. A monitor whose linked files changed says so in a blue
  chip.
- **Environments**: each environment's variables, edited in place, and its
  linked files.
- **Alerts, status pages and incidents**: the channels (with **Send test**),
  the recent alerts and how long runs are kept, the status pages and their
  incidents.

**Running**, **Failing** and **Drafts** at the top narrow the list to what
runs, what is failing, or what waits to be turned on or merged. Links from
before still work: `…/monitors?section=cron` opens Running,
`?section=environments` and `?section=alerts` open those sections.

The page has two buttons. **Set up monitors** has the workspace's agent do
it: tick the repositories, what to look for (API routes and OpenAPI documents
as flows, scheduled jobs as cron monitors, env example files as
environments), the board tab the drafts go on, and one optional line. The
agent reads the code and puts the drafts on that tab for you to review, edit
and turn on; see [Drafts](#drafts). It is told which monitors the workspace
already has, drafts included, with what each checks and the files it was
written from, so it drafts only what is missing and says at the end what it
left out and what an existing monitor lacks. In the dialog, a repository
that monitors were already written from says so ("Has 2 flows, 1 cron
monitor"). The chat shows what you asked for as one sentence ("Draft
monitors for atlas: flows and cron monitors, on Dev, tab Monitors.") with
your line under it.

**New monitor** makes one by hand: a flow (also from curl, Postman or
OpenAPI), a cron monitor or an environment that runs at once.

- **A flow's page** has **Edit steps** and **Run now** in its title bar at
  every width. Under it: the notice when a linked file changed, its
  [linked files](#linked-files), its steps with each step's last result (live
  while it runs), and the last runs with **Last run** (when, and how long it
  took), the schedule, the environment and the board tab its block is on. A
  draft says so, and which values it needs before it can run.
- **The flow editor** (**Edit steps**) has the steps on the left (with the
  recent runs under them), the open step in the middle with its tabs
  **Request**, **Checks**, **Captures** and **Execution**, and the step's last
  answer on the right, its body as a tree. Typing `{{` in a URL, header or
  body offers the environment's variables (a secret says so, not its value),
  earlier captures and steps. Edits save themselves a moment after you stop
  typing. The row has the flow's environment, schedule and alerts, **…**
  (rename, pause, delete) and **Run flow**. A run opens on its own page from
  the list of runs.
- **A cron monitor** shows its executions as bars, their runtime as a line
  with slow ones marked, the ping URL with **Copy** and snippets for curl,
  crontab, Node and Python, its schedule with when the job last ran, and its
  linked files.

## Drafts {#drafts}

A monitor you make by hand runs at once. One an agent makes for you starts as
a **draft**: it does not run on a schedule, sends no alerts, and has no ping
or webhook URL until you turn it on.

- **On a board.** Asked to draft monitors, the workspace's agent reads your
  repositories and puts each draft on the tab you asked from, connected by a
  thin line to the repository it was written from. A draft says **Ready**, or
  which values it still needs: the `{{env.NAME}}` variables its steps use
  that its environment does not set, and for an environment its variables
  without a value. An agent never writes a secret into a draft: the variable
  is named, and you give its value under **Needs you**, where it is sealed
  like any other secret. **Turn on** makes one draft live; a tab with several
  turns on all the ready ones at once.
- **In a project.** A flow, cron monitor or environment that a project's
  agent creates is always a draft of that project and is listed under
  **Made by this project**. **Merge into the workspace** turns the ready ones
  on and puts their blocks on a board tab: the one the project was made from,
  or another you pick. The ones that still need values stay in the project.
  Closing or deleting a project that still has unmerged monitors asks whether
  to merge them or delete them with it.
- **A monitor suggested in the chat** arrives the same way: confirming its
  card puts a draft on the tab the chat is on.

A draft can be run by hand once no value is missing, to see what it does
before it is turned on; such a run never alerts.

**Run now** works for a live flow, a paused one and a ready draft. A run by
hand of a live flow counts like a scheduled one (its status, its history, its
alerts) and leaves the schedule where it was.

## Linked files {#linked-files}

A monitor remembers the repository files it was written from, across
repositories. Agents record them when they write a monitor; you add or remove
one under **Linked files**. When a fetch brings new commits to the
workspace's copy of a repository, Yard compares each linked file with the
version the monitor was written from. A file that changed, or was deleted or
moved, shows a notice on the monitor: which file, who changed it and in which
commit. That is all it does: a changed file never changes the monitor's
status, stops it or sends an alert.

**Still correct** removes the notice until the file changes again. **Ask the
agent to check** opens the chat with the monitor as context (a chip such as
"Flow: Sign in" above the message) and a message about the changes ready to
send: the agent gets the monitor's steps and each changed file with its
commit and author. When the agent changes the steps and you agree, the
notice goes too. Checking linked
files needs a runner on 0.23.0 or newer.

## On the canvas {#canvas}

**Add**, then **Monitor** on a board opens **Set up monitors** for that tab;
so does **Draft monitors** in the **…** menu of a selection of repository
blocks, with those repositories ticked. Under the Monitor tile, **Flow**,
**Cron monitor** and **Environment** put one of the workspace's on the board,
or make a new one by hand.

A draft's block has a dashed border and the word **Draft**, says what it is
and which files it came from (or the project that made it), and ends with
**Ready** and **Turn on**, or **Needs 2 values** and **Open**. **Open** shows
the draft's steps, schedule and linked files with **Needs you** beside them:
one field per missing value (a secret is typed into a password field and is
never shown again), and **Save and run once**. A tab with drafts has one line
above it: how many there are, how many are ready, and **Turn on N ready**.
The line is above the tab's list view too.

A running flow block shows its steps as a pipeline with each step's last
result, live while it runs, with **Run now**, the environment it runs in and
**Open**. A running cron block says when its job last ran and how long it
took ("Last ran Monday 08:00, 2 min"), or "Has not run yet"; the same line is
on its row in the tab's list. An environment block edits its variables in
place, secrets shown as set. A block whose monitor's linked files changed
says "2 linked files changed" in blue, with **Review**. A connector from an
environment block to a flow block sets the flow's environment, and changing
it on the block redraws the connector; the thin lines from a monitor to its
repositories only say where it came from. Deleting a monitor block asks
whether the monitor goes too. Frames carry no meaning for monitors. See
[the board](canvas.md#monitors-on-the-board).

## With agents {#agents}

In a terminal or an agent's turn, `yard flow`, `yard cron`, `yard env` and
`yard insight` work with the workspace's monitors (see the
[CLI reference](../reference/cli.md)): an agent can write a flow, run it, read
why a step failed, fix it and run it again in one turn, and put it on the
board with `yard-canvas monitor <id>`. With `--draft` it makes a
[draft](#drafts) on the board instead, and in a project's box what it makes
is always a draft of the project. `--source <repo>:<path>` records a file the
monitor was written from. When you ask for suggestions instead, it proposes
monitors as cards in the chat; nothing exists until you confirm one, and
what then exists is a draft on the tab the chat is on. A monitor block you select as context gives the agent its
definition and its last failure.
