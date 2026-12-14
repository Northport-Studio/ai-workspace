---
title: Mod reference
slug: mods/reference
description: Every field of mod.json, every kind of step in an action or a system, the setup steps, the needs, and the places a view can show.
section: Reference
group: Mods
order: 3
updated: 2026-12-12
covers:
  - packages/shared/src/contract/mod.ts
  - packages/shared/src/mod/index.ts
  - packages/shared/src/mod/needs.ts
  - packages/shared/src/view/schema.ts
  - apps/api/src/lib/mods/runner.ts
  - apps/api/src/lib/mods/outside.ts
  - apps/api/src/lib/mods/steps.ts
  - apps/api/src/lib/mods/oauth.ts
  - apps/api/src/lib/mods/project-events.ts
---

# Mod reference

A mod is a folder with a `mod.json`. This page lists every field. For what a mod is and how to turn one on, see [What a mod is](mods.md). For a whole mod that uses most of what is listed here (a script step, an `ai` step, kept values, a `call`, OAuth and a project tab), see the [Pulse example](examples/pulse.md).

Yard checks the files whenever they change. Anything wrong is listed as a problem on the mod's page, and the mod stays off until it is fixed.

## mod.json

```json
{
  "id": "jira",
  "name": "Jira",
  "version": "1.1.0",
  "description": "Jira issues in the workspace, kept fresh by Jira's webhook and a sync every 5 minutes.",
  "icon": "ticket",
  "needs": ["network: *.atlassian.net", "secret: JIRA_TOKEN person"],
  "entities": { "jira.issue": ["Title", "Link", "Status"] },
  "kv": { "site": { "scope": "org" }, "sync": { "scope": "org" } },
  "setup": "setup.yaml",
  "systems": {
    "jira.inbound": { "on": ["webhook"], "steps": "systems/inbound.yaml", "webhook": { "verify": "hmac-sha256", "header": "x-hub-signature" } },
    "jira.poll": { "on": ["every 5 min"], "steps": "systems/poll.yaml" }
  },
  "actions": {
    "jira.me": { "label": "Test the Jira key", "steps": "actions/me.yaml" },
    "jira.sync": { "label": "Sync Jira now", "write": true, "steps": "actions/sync.yaml" }
  }
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Lowercase letters, digits and dashes, 2 to 40 long, starting with a letter. The mod runs under the name of its folder (or the name it was installed as): a different `id` here, and every `<id>.` name the manifest declares, is renamed to it. |
| `name` | yes | Up to 60 characters. |
| `version` | yes | `1.2.3`. |
| `description` | | Up to 300 characters. Shown on the Mods page and when adding from GitHub. |
| `by` | | Who made it. `you` when left out. |
| `icon` | | An icon name, such as `ticket`. |
| `yard` | | The mod format it is made for. This Yard runs format `2.0.0`. A mod for a newer format shows **Made for a newer Yard**. |
| `entities` | | The kinds it adds. A kind is `<mod id>.<name>`, and its value is either its components (`{ "jira.issue": ["Title", "Link", "Status"] }`) or the kind in full: its `components`, `label`, `icon`, `contextual`, `keptAs`, `accepts` and `inPlace`. See [Entity kinds](#entity-kinds). |
| `actions` | | What it can do. See [Actions](#actions). |
| `systems` | | Steps that run on their own. See [Systems](#systems). |
| `views` | | Up to 40 view files. See [View schema](views.md). |
| `ui` | | Components its views and other mods' views use, each name pointing to a file: `{ "moodCard": "ui/mood-card.json" }`. See [Components](views.md#components). |
| `rules` | | A Markdown file added to the agent's instructions while the mod is on. |
| `kv` | | Values the mod keeps, each with a `scope`: `member` (one per person, the default), `project` or `org`. |
| `setup` | | The setup page file. See [Setup](#setup). |
| `needs` | | What it may use beyond its own data, up to 50. See [Needs](#needs). |
| `oauth` | | Services a person signs in to. See [OAuth](#oauth). |
| `writes` | | Up to 30 components of other kinds the mod may set. Its own kinds it always may. |
| `feature` | | The Yard feature this mod is, such as `plan`. Any mod may say so, whatever its id; turning it off turns that feature off. See [Mods by Yard](by-yard.md). |
| `nav` | | Its rows in the sidebar, ⌘K's **Go to** and the phone's tab bar, each with an optional count and hover. See [Sidebar rows](#nav). |
| `agents` | | Agents it adds to the crew, each listed under `needs` as `agent: <name>`. See [Agents](#agents). |

Any other field is a problem.

Names of kinds, actions and systems must start with the mod's id and a dot: `jira.issue`, `jira.me`.

> **Note**
> `components` and `settings` are accepted, and Yard checks that the files they name exist. Nothing reads them yet. A mod cannot add its own component types; its kinds use the components Yard has.

## Entity kinds {#entity-kinds}

A kind written as its components gets Yard's defaults: its name as the label (`jira.epic-link` is **Epic link**), the mod's icon, given as context, kept as a link or a copy, taking nothing dropped on it, opened on its own page. Write it as an object to say otherwise:

```json
"entities": {
  "jira.issue": ["Title", "Link", "Status"],
  "jira.epic": {
    "components": ["Title", "Link", "Status"],
    "label": "Epic",
    "icon": "flag",
    "contextual": true,
    "keptAs": ["link", "copy"],
    "accepts": ["doc", "file", "jira.issue"],
    "inPlace": "doc"
  }
}
```

| Field | What it is |
| --- | --- |
| `components` | Its components, as in the short form. Default none. |
| `label` | What chips, the `@` picker and Everything call it. Default its name. |
| `icon` | An icon of Yard's set, such as `flag` or `ticket`. Default the mod's icon. |
| `contextual` | Whether it may be given as context. Default `true`; its `Context` component can still turn one off. |
| `keptAs` | How it is kept when attached, the default first: some of `live`, `copy`, `link`, `commit`. Default `["link", "copy"]`. |
| `accepts` | The kinds it takes when one is dropped on it: Yard's (`doc`, `file`, …) or a mod's (`jira.issue`). Default none. |
| `inPlace` | How it opens over the pane it was clicked in: `doc`, `file`, `report`, `sheet`, `prototype`, `project`, `monitor`, `commit` or `goal`. Left out, on its own page. |

Any other field is a problem, named by its path: `mod.json#entities.jira.epic.colour`. The kind is registered when the mod loads, and the web app drops it when the mod is turned off; stored entities of it stay.

## Sidebar rows {#nav}

```json
"nav": [
  {
    "id": "tickets",
    "label": "Tickets",
    "page": "/tickets",
    "icon": "ticket",
    "keywords": ["board", "review"],
    "badge": { "query": { "kind": "project", "where": { "Review.state": ["plan", "work", "question"] } }, "tone": "warn" },
    "hover": "views/hover.json"
  }
]
```

| Field | What it is |
| --- | --- |
| `id`, `label` | The row's name inside the mod, and what it says. |
| `page` | The address it opens in the workspace. A mod's own page is `/<mod id>`, drawn from its view with id `page`. |
| `icon`, `keywords` | Its icon, and other words ⌘K finds it by. |
| `where`, `group`, `order` | Where it shows by default: `top`, among the sidebar's places under Search, or `more` (the default), a row of **More in workspace** (`⋯`), in `group` 1 (planning) or 2 (the workspace's). Each person can move it either way: right-click the row, or **Customize sidebar**. |
| `badge` | A count beside it. `query` counts what a view's query would find, of a kind the mod may read (its own, or one it lists as `read: <kind>`); a list in `where` matches any of its values. Or `kind` and `where` (`Status.state:new`) count entities of one of its own kinds. `tone: warn` marks a count that waits on the person. |
| `hover` | The row's peek: a view file (slot `nav.hover`) shown when the pointer rests on the row, drawn like any view with its own `data`. See [Peeks](#peeks). |

A row's count and hover follow the mod's rights: a kind it may not read counts nothing.

### Peeks {#peeks}

A peek opens after a moment on the row and stays while the pointer is on the row or on the peek, so it can be used: a click on a `list` row opens what the row is (its `Preview.href`, the page a search result opens) and closes the peek, and a row that is an entity can be dragged onto a ticket, a chat or a project, which attaches it. It closes a moment after the pointer leaves both, or on Esc.

It shows as a **bar** the page's height just right of the sidebar, over the page (the default), or as a **card** beside the row. The switch is in the peek's head, next to its name, which opens the row's page; each person's pick is kept per peek on their device. Peeks are not shown on a phone.

Tickets and Feedback ship one, each a `tabs` element of lists: Needs you, In progress and Backlog; New and Open feedback.

```json
{
  "id": "hover",
  "title": "Feedback",
  "slot": "nav.hover",
  "data": { "latest": { "query": { "kind": "feedback", "where": { "Status.state": ["new", "seen", "in_progress"] }, "limit": 8 } } },
  "body": [{ "list": { "rows": "latest", "title": "Title.text", "status": "Status.state", "empty": "Nothing new came in." } }]
}
```

## Agents {#agents}

```json
"needs": ["agent: local", "network: setup server.url", "secret: OPENAI_COMPAT_KEY org"],
"agents": {
  "local": {
    "label": "Local model",
    "command": ["bun", "agent/openai-acp.ts"],
    "models": "local-models.models",
    "keyEnv": "OPENAI_COMPAT_KEY",
    "env": { "OPENAI_COMPAT_URL": "server.url" }
  }
}
```

A mod can add an agent: a program in its folder that speaks the [Agent Client Protocol](https://agentclientprotocol.com) on its standard input and output. Yard runs it in the project's box through the same bridge as Claude Code, so it streams its text, reports its tools and works on tickets, projects and chats.

| Field | Required | What it is |
| --- | --- | --- |
| `label` | yes | Its name in the pickers. |
| `command` | yes | The command that starts it, run in the mod's folder in the box. |
| `models` | | A read action of the mod answering `[{ id, label, tools }]`: the models it offers. |
| `keyEnv` | | A `secret:` of the mod, given to the agent in the variable of the same name. |
| `env` | | Variables it starts with, each the answer to a setup field's box (`server.url`). Names Yard or the box set themselves (`PATH`, `HOME`, `YARD_*`, `NODE_*`, `LD_*` and the like) are refused. |

The agent is offered nowhere until an org admin allows `agent: <name>`. Then it is in the workspace's catalog as `mod:<mod id>.<name>`, can be added to the crew, and needs no account. Turning the mod off takes it away.

## Actions {#actions}

```json
"checklist.toggle": {
  "label": "Tick or untick an item",
  "for": "checklist.item",
  "params": { "item": { "type": "entity", "required": true }, "done": { "type": "bool", "required": true } },
  "steps": "actions/toggle.yaml",
  "write": true
}
```

| Field | What it is |
| --- | --- |
| `label` | Up to 80 characters. Shown in ⌘K and on buttons. |
| `description` | Up to 500 characters. Agents read it. |
| `for` | A kind. The action shows in that kind's menus, and in ⌘K when one is picked. |
| `params` | The inputs. Each has `type` (`text`, `number`, `bool`, `entity`, `entities` or `choice`; `text` when left out), `required` (default `false`), `options` for a choice, and `description`. Names start with a lowercase letter. |
| `steps` | The steps file. Required. |
| `write` | `true` when it changes data or spends money. Default `false`. |
| `tool` | `false` keeps it away from agents. Default `true`. |
| `on` | `project.ready`, `project.done` or `repo.tag`: run by itself on that event. |

### Write actions

An action with `write: true` asks first, every time. When an agent calls it, the run stops and waits. A person runs it from ⌘K or from a view. People with view-only access cannot run it.

A yes is checked by Yard, not only by the app. When you say yes, the app asks Yard for an approval, then runs the action with it. An approval:

- lasts 5 minutes and works once;
- works only for the same action, the same inputs, the same place (the workspace, or one project) and the same person;
- is only given to a person who may run the action. People with view-only access get none for a write action.

A run that writes, or that reaches an `ask` step, without a valid approval is refused with `needs_approval`, even when it says `approved: true`. Through the API, ask for one with `POST /v1/workspaces/{ws}/mod-actions/{action}/approvals` and the body `{ "with": …, "project": … }`, then send its `id` as `approval` when you run the action. `yard mod run --yes` does both.

An action without `write: true` cannot create, set or delete anything. Its steps fail if they try.

### Project events

An action with `on: ["project.ready"]` runs by itself when a project starts, in projects where the mod is on. With `on: ["project.done"]` it runs when the project is done. With `for`, it runs only for projects started from a thing of that kind. It runs as the person who started the project. Its steps can read `$project` and `$from`, the thing the project was started from.

An action with `on: ["repo.tag"]` runs by itself when a tag is pushed to a GitHub repository of the workspace. Its steps can read `$tag`: its `name` (`v0.9.1`), its `version` (`0.9.1`) and the `repo` (`owner/name`). There is no project and no one who asked, so it runs as an owner of the org.

## Systems {#systems}

```json
"jira.inbound": {
  "on": ["webhook"],
  "steps": "systems/inbound.yaml",
  "webhook": { "verify": "hmac-sha256", "header": "x-hub-signature" }
}
```

| Field | What it is |
| --- | --- |
| `on` | When it runs: `webhook`, `manual`, or a schedule such as `every 10 min` or `every 2 h`. |
| `steps` | The steps file. Required. |
| `webhook.verify` | How a call is checked: `hmac-sha256` (default), `jira-jwt`, `stripe-signature`, or `none`. `none` only works on a mod a person added for themselves. |
| `webhook.header` | The header that holds the signature. |
| `reads` | Components the system reads. |

A system with `webhook` must have `webhook` in `on`. The webhook's body is `$event` in the steps.

A schedule runs once for each place the mod is on, as the person who turned it on there. A mod that is on by default runs no schedule until someone turns it on with the switch. To run it more or less often, change `on` in a draft or a copy of the mod.

> **Note**
> There is no **Sync now** button for a `manual` or scheduled system yet. It runs through the API: `POST /v1/workspaces/{ws}/mods/{mod}/systems/{system}/run`. A mod can add a write action that does the same work and have the system `call` it. The Jira mod's **Sync Jira now** works this way.

## Steps

An action or a system names a YAML file of steps:

```yaml
steps:
  - type: create
    id: item
    kind: checklist.item
    components:
      Title: { text: "{{ title }}" }
      Status: { state: todo, label: To do }
  - type: return
    value: { id: $item.id }
```

A file has 1 to 50 steps. They run in order. Any step can have an `id`, so later steps read its result as `$<id>`.

### What steps can read

Strings with `{{ }}` are filled in when the step runs. A value that is just `$name` is used as it is.

| Name | What it is |
| --- | --- |
| a param, as `title` or `$title` | the action's inputs; all of them as `$args` |
| `$<id>` | the result of an earlier step with that `id` |
| `$me` | the person running it: `$me.id` |
| `$project` | the project it runs in, when there is one |
| `$from` | on a project event: the thing the project was started from |
| `$event` | in a webhook system: the call's body |
| `$workspace` | the workspace it runs in: `$workspace.id` |
| `$item` | in a `create` with `each`: the item it is making |
| `secrets.NAME` | a key, only inside an `http` step or a `script` step's `with` |

### Kinds of steps

| Step | Fields | What it does |
| --- | --- | --- |
| `query` | `kind`, `where`, `limit` (up to 200, default 50) | Lists things, as the person running it sees them: the mod's own kinds, and Yard's (`task`, `project`, `agent`…) that it lists as `read: <kind>`. A list in `where` matches any of its values. |
| `create` | `kind`, `components`, `match`, `updated`, `each` | Makes a thing of one of the mod's kinds. `match: Link` updates the thing with the same `Link` service and `externalId` instead of making a second one. With `match`, `updated` is when the other service last changed it: the time is kept as `Link.syncedAt`, and an update that is not newer is skipped, so an old webhook or sync never overwrites a newer one. `each` is a list of up to 1000: it makes or updates one thing per item, read as `$item`, and its result is `{ made, set, skipped, ids }`. |
| `set` | `entity`, `components` | Sets components of a thing. On other mods' kinds, only components listed under `writes`. |
| `delete` | `entity` | Deletes a thing of one of the mod's kinds. |
| `kv` | `op` (`get`, `set`, `delete`), `key`, `scope` (default `member`), `value`, `ttl` (seconds, up to a year) | Reads or changes a kept value. Changing a `project` or `org` value needs a write action. |
| `call` | `action`, `with`, `each`, `if` | Runs another action: the mod's own, or one listed under `needs`. Its steps show in the run's log among the caller's. Only a write action may call a write action. Calls go at most 4 deep. With `each` (a list, up to 200), it runs once per item, as `$item`, and answers `{ ran, results, failed }`: a call that fails or asks is kept in `failed` with its item and the rest go on. `if` skips an item (or, without `each`, the call) when it is false; `$done` is the items run so far. |
| `ask` | `text` | Stops until a person approves, and shows them the text. The run starts again from the top with an approval ([Write actions](#write-actions)). |
| `return` | `value` | Ends the run with this answer. A view or an agent gets it. |
| `http` | `method`, `url`, `headers`, `body`, `auth`, `ok`, `timeout` | Calls another service. See below. |
| `script` | `run`, `with`, `timeout` | Runs a script from the mod's folder on the workspace's computer. See below. |
| `ai` | `prompt`, `schema`, `agent`, `timeout` | Asks the agent of the person running it, once. See below. |

`create`, `set` and `delete`, and changing a shared value, only work in a write action, or in a system.

### http

```yaml
- type: http
  method: POST
  url: "https://{{ $site.host }}/rest/api/3/issue/{{ $from.components.Link.data.externalId }}/transitions"
  auth: { basic: { user: "{{ secrets.JIRA_EMAIL }}", password: "{{ secrets.JIRA_TOKEN }}" } }
  body: { transition: { id: $site.transition } }
```

- `method`: `GET` (default), `POST`, `PUT`, `PATCH` or `DELETE`.
- `auth`: `{ basic: { user, password } }` or `{ bearer: "…" }`.
- `ok`: statuses that do not fail the step. Otherwise a status of 400 or more fails it.
- `timeout`: seconds, up to 60.

The call is made from the workspace's computer. It may only go to hosts listed under `needs`, and each redirect is checked again. `{{ secrets.NAME }}` is filled in on the computer; the key must be listed under `needs`.

The computer looks up the host and connects to the address it checked, so a name cannot switch to another address between the check and the call. A name that leads to a private, loopback or link-local address is refused. The exceptions are:

- an address the mod lists as itself, such as `network: 10.0.0.5:8080`;
- a computer you run yourself, where private addresses are allowed. Cloud metadata addresses (`169.254.169.254`) never are, unless listed as themselves.

An address written another way (`2130706433`, `0x7f.1`, `[::ffff:127.0.0.1]`) counts as the address it means.

### script {#script}

```yaml
- type: script
  id: summary
  run: scripts/summarize.ts
  with: { issues: $issues, token: "{{ secrets.OAUTH_ACME }}" }
  timeout: 60
```

```ts
// scripts/summarize.ts
const args = await Bun.stdin.json();
console.log(JSON.stringify({ count: args.issues.length }));
```

- `run`: a file in the mod's folder. It runs with Bun, so `.ts` and `.js` both work.
- `with`: the script's input. It arrives as JSON on stdin.
- What the script prints is the step's result. JSON is parsed; other text is kept as text. Up to 1 MB.
- `timeout`: seconds, up to 120. The default is 30.
- A script that exits with a code other than 0 fails the step. The run log shows the code and the last lines it wrote to stderr.

The script runs in the workspace's box, in a fresh folder with only the mod's code and data files. It does not see the workspace's files. It has no network, unless the mod lists a host under `needs`. Then its calls go through a proxy on the computer that lets through only those hosts, with the same checks as an `http` step. Other hosts get 403. The script gets `HTTP_PROXY`, `HTTPS_PROXY` and `ALL_PROXY` (and the lower-case ones). `fetch` in Bun and most tools use them by themselves. A tool that ignores them cannot reach the internet when the box runs in Docker. Without Docker, see below.

`{{ secrets.NAME }}` in `with` is filled in on the computer. The key never passes through Yard's API in the clear.

Its `PATH` has only the command-line tools the mod lists, such as `cli: stripe`. Run one with `Bun.spawn(["stripe", …])` or `` Bun.$`stripe …` ``. A tool the mod does not list is not found, and the run fails with "add `cli: git` under needs". A tool listed but not installed on the computer stops the step before the script starts. A tool that runs other tools needs those listed too (`gh` runs `git`).

A script step needs the workspace's computer at version 0.64.0 or newer, 0.66.0 or newer when the mod lists hosts, and 0.67.0 or newer when it lists a CLI. On an older one the run fails and says to update it.

| The computer runs projects | A script that lists hosts |
| --- | --- |
| In Docker on Linux | Runs on a network of its own with no way out but the proxy. |
| In Docker Desktop on a Mac or Windows | Fails with "could not be kept to the mod's hosts": the proxy cannot listen on that network, so the script does not run. |
| Without Docker | Runs as a plain process, without the box's limits. The proxy variables are set, but a script can ignore them and call any host. |

### ai {#ai}

```yaml
- type: ai
  id: triage
  prompt: "Sort these issues by how urgent they are: {{ $issues }}"
  schema:
    type: object
    required: [urgent]
    properties: { urgent: { type: array }, note: { type: string } }
```

- `prompt`: filled in like any step. A value that is not text goes in as JSON. Secrets cannot be read in an `ai` step: what it is given goes to the agent.
- `schema`: a JSON schema for the answer. With one, the agent is asked for a JSON object, and the step checks it has the `required` keys and their types. An answer that does not fit fails the step. Without one, the result is the agent's text.
- `agent`: a model to use, such as `sonnet`. The person's default otherwise.
- `timeout`: seconds, 5 to 300. The default is 120.

The step is one turn of the agent of the person running the action, with no tools. A system or an agent's run has no person, so it cannot have an `ai` step.

The run log counts the tokens it used: **1,240 tokens (1,000 in, 240 out)**. A run with no `ai` step uses 0 tokens.

## Needs {#needs}

```json
"needs": ["secret: JIRA_TOKEN person", "network: *.atlassian.net", "mod: cards >=1.0.0", "cards.add"]
```

| Need | Means |
| --- | --- |
| `secret: NAME` | A key. Add `org` (the default: set by org admins), `person` (each person sets their own) or `member-optional` (a person's own, or else the org's). Names are capital letters, digits and `_`. |
| `network: host` | A host the mod may call. `*.atlassian.net` means any host under it, not `atlassian.net` itself. A port other than 80 and 443 must be written. |
| `mod: id` | Another mod that must be here. A version range can follow: `>=1.2.0`, `^1.2.0`, `~1.2.0`, `<2.0.0`, `=1.2.0`, `*`. |
| `<mod>.<action>` | Another mod's action it may call. |
| `core.<action>` | One of Yard's own actions it may call. |
| `oauth: provider` | A service a person signs in to. The provider is described under `oauth`. See [OAuth](#oauth). |
| `cli: name` | A command-line tool its scripts run, such as `stripe` or `gcloud`. Only listed tools are on a script's `PATH`. See [script](#script). |
| `network: setup key.input` | The host in a setup field's answer (`server.url`): the mod may call only the address an org admin gave there. |
| `read: kind` | Read one of Yard's kinds: `task`, `project`, `agent`, `computer`, `person` and the others. Rules show as agents tagged `rule`; a computer is tagged `home` (the workspace's own) or `allowed` (added for every project). |
| `agent: name` | An agent it adds. See [Agents](#agents). |
| `core.task.*`, `core.project.*` | Yard's actions on tasks (`create`, `set`, `start`, `attach`, `detach`) and projects (`approve`, `reply`). Each runs as the person who uses the mod, with their rights, and one that writes asks them first. A frame's `yard.start`, `yard.attachFile`, `yard.doc` and `yard.reply` need `core.task.start`, `core.task.attach`, `core.task.set` and `core.project.reply`. See [Views](views.md#custom-elements). |

`read:`, `agent:`, `core.task.*` and `core.project.*` ask an org admin's consent: the mod's setup page starts with what it asks for, and until an admin allows it, its views, frames and steps are refused. A mod imported from GitHub asks even when its `mod.json` says `"by": "yard"`; only the mods that ship in Yard's `mods/` folder are allowed what they list.

Adding a key, a host, a sign-in or a CLI in a draft shows **Asks for new access**, and on a workspace mod an org admin approves it. See [Change a mod, approve or reject](drafts.md).

When an approved change asks each member for a key of their own they did not need before (`secret: NAME person`), a new sign-in, or a sign-in with more scopes, every member's keys for the mod are out of date until they give it again. The mod's setup and Keys tab show **Needs more access** with **Re-authorise mine** and how many members have done it, and Home lists the mod under Needs you with **Re-authorise**. Saving the key or finishing the sign-in clears it for you; a refresh of an old token does not.

## OAuth {#oauth}

A mod can have people sign in to a service instead of pasting a key. Describe the service under `oauth`, and list it under `needs`:

```json
"needs": ["oauth: acme", "network: api.acme.com", "secret: ACME_CLIENT_ID", "secret: ACME_CLIENT_SECRET"],
"oauth": {
  "acme": {
    "label": "Acme",
    "authorize": "https://acme.com/oauth/authorize",
    "token": "https://api.acme.com/oauth/token",
    "scopes": ["read"],
    "clientId": "{{ secrets.ACME_CLIENT_ID }}",
    "clientSecret": "{{ secrets.ACME_CLIENT_SECRET }}",
    "scope": "person"
  }
}
```

| Field | What it is |
| --- | --- |
| `authorize` | The service's sign-in page. |
| `token` | Where the code is swapped for a token. Its host must be listed under `network:`. |
| `scopes` | What to ask for. |
| `clientId` | The app's id at the service. Text, or a key: `{{ secrets.NAME }}`. |
| `clientSecret` | Optional. Always a key, `{{ secrets.NAME }}`, never written in the mod. Leave it out for a service that only uses PKCE. |
| `scope` | `person` (the default: each person signs in) or `org` (an org admin signs in once, for everyone). |
| `label` | The name on the **Connect** button. |

The service must send people back to `https://<your Yard>/v1/mods/oauth/callback`. Add that address to the app at the service.

Steps read the token like a key: `{{ secrets.OAUTH_ACME }}`. The name is `OAUTH_` and the provider in capitals, with `_` for `-`. Yard keeps the token sealed with the mod's keys. When it has run out, Yard gets a new one on the workspace's computer before the step runs. If the service refuses, the run fails and asks the person to connect again. See [Keys, webhooks and setup](setup.md#oauth).

## Setup {#setup}

`setup.yaml` has 1 to 30 steps under `steps:`, each with a `type`. They show as numbered steps on the mod's page. See [Keys, webhooks and setup](setup.md).

```yaml
steps:
  - type: text
    text: Pulse needs no keys to count notes.
  - type: secret
    name: ACME_CLIENT_ID
    label: Acme app's client id
  - type: test
    action: pulse.last
```

| Step | Fields | Shows |
| --- | --- | --- |
| `text` | `text` (Markdown), `image` | Text, with an optional picture from the mod's files. |
| `link` | `url`, `label` | A link, such as where to make a key. |
| `secret` | `name`, `label`, `help` | A box for a key. The key must be listed under `needs`. |
| `test` | `action`, `label` | A button that runs an action and shows its answer. The action must not be a write action. |
| `webhook` | `system`, `label`, `help` | **Make the webhook**, for a system with `on: [webhook]`, then whether its first event came. |
| `field` | `key`, `label`, `help`, `inputs` (each `name`, `label`, `placeholder`, `help`, `required`) | Boxes an org admin fills in. Kept as one object under `key` in the mod's cache, which `mod.json` lists under `kv` with `scope: org`; steps read it with `kv get`. |
| `mapping` | `key`, `label`, `help`, `from` (`label`, `options`), `to` (`label`, `options`) | One row per `from` value, each mapped to one of `to.options`. Kept as `{ from: to }` under `key` in the org cache, like `field`. |

## Rules

The `rules` file is Markdown. While the mod is on, the agent's instructions include it under the mod's name, with the mod's actions as tools. A mod that is off is not named.

## Views and slots

Each file under `views` is a view. A view's id is its path without `views/` and the extension. See [View schema](views.md) for every field.

A view says where it shows with its slot:

| Slot | Where |
| --- | --- |
| `sidebar.section` | a section in the sidebar |
| `project.tab` | a tab of its own on a project, named by the view's `title` |
| `doc.block` | a block in a doc |
| `everything.view` | a view in Everything |

> **Note**
> The schema also accepts `pane.tab`, `project.overview.card`, `home.card`, `chat.card`, `canvas.block`, `entity.hover` and `settings.section`. Of these, only `pane.tab` with the id `page` is used: it is a page of one of Yard's own features (see [Mods by Yard](by-yard.md#page-view)). A view a chat drafted is drawn in its message, and **Save to mod** gives it `chat.card` and `home.card` (see [Views in a chat](views.md#chat)). Views in the other slots are not shown yet.
