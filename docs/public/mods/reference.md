---
title: Mod reference
slug: mods/reference
description: Every field of mod.json, every kind of step in an action or a system, the setup steps, the needs, and the places a view can show.
section: Reference
group: Mods
order: 3
updated: 2026-12-06
covers:
  - packages/shared/src/contract/mod.ts
  - packages/shared/src/mod/index.ts
  - packages/shared/src/mod/needs.ts
  - packages/shared/src/view/schema.ts
  - apps/api/src/lib/mods/runner.ts
  - apps/api/src/lib/mods/outside.ts
  - apps/api/src/lib/mods/project-events.ts
---

# Mod reference

A mod is a folder with a `mod.json`. This page lists every field. For what a mod is and how to turn one on, see [What a mod is](mods.md).

Yard checks the files whenever they change. Anything wrong is listed as a problem on the mod's page, and the mod stays off until it is fixed.

## mod.json

```json
{
  "id": "jira",
  "name": "Jira",
  "version": "1.0.0",
  "description": "Jira issues in the workspace, kept fresh by Jira's webhook.",
  "icon": "ticket",
  "needs": ["network: *.atlassian.net", "secret: JIRA_TOKEN person"],
  "entities": { "jira.issue": ["Title", "Link", "Status"] },
  "kv": { "site": { "scope": "org" } },
  "setup": "setup.yaml",
  "systems": {
    "jira.inbound": { "on": ["webhook"], "steps": "systems/inbound.yaml", "webhook": { "verify": "hmac-sha256", "header": "x-hub-signature" } }
  },
  "actions": {
    "jira.me": { "label": "Test the Jira key", "steps": "actions/me.yaml" }
  }
}
```

| Field | Required | What it is |
| --- | --- | --- |
| `id` | yes | Lowercase letters, digits and dashes, 2 to 40 long, starting with a letter. It must match the mod's folder name. |
| `name` | yes | Up to 60 characters. |
| `version` | yes | `1.2.3`. |
| `description` | | Up to 300 characters. Shown on the Mods page and when adding from GitHub. |
| `by` | | Who made it. `you` when left out. |
| `icon` | | An icon name, such as `ticket`. |
| `yard` | | The mod format it is made for. This Yard runs format `2.0.0`. A mod for a newer format shows **Made for a newer Yard**. |
| `entities` | | The kinds it adds, each with its components: `{ "jira.issue": ["Title", "Link", "Status"] }`. A kind is `<mod id>.<name>`. |
| `actions` | | What it can do. See [Actions](#actions). |
| `systems` | | Steps that run on their own. See [Systems](#systems). |
| `views` | | Up to 40 view files. See [View schema](views.md). |
| `rules` | | A Markdown file added to the agent's instructions while the mod is on. |
| `kv` | | Values the mod keeps, each with a `scope`: `member` (one per person, the default), `project` or `org`. |
| `setup` | | The setup page file. See [Setup](#setup). |
| `needs` | | What it may use beyond its own data, up to 50. See [Needs](#needs). |
| `writes` | | Up to 30 components of other kinds the mod may set. Its own kinds it always may. |
| `feature` | | Only for Yard's own feature mods and copies of them. See [Mods by Yard](by-yard.md). |

Any other field is a problem.

Names of kinds, actions and systems must start with the mod's id and a dot: `jira.issue`, `jira.me`.

> **Note**
> `components` and `settings` are accepted, and Yard checks that the files they name exist. Nothing reads them yet. A mod cannot add its own component types; its kinds use the components Yard has.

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
| `on` | `project.ready` or `project.done`: run by itself on that project event. |

### Write actions

An action with `write: true` asks first, every time. When an agent calls it, the run stops and waits. A person runs it from ⌘K or from a view. People with view-only access cannot run it.

An action without `write: true` cannot create, set or delete anything. Its steps fail if they try.

### Project events

An action with `on: ["project.ready"]` runs by itself when a project starts, in projects where the mod is on. With `on: ["project.done"]` it runs when the project is done. With `for`, it runs only for projects started from a thing of that kind. It runs as the person who started the project. Its steps can read `$project` and `$from`, the thing the project was started from.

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

A schedule runs once for each place the mod is on.

> **Note**
> There is no **Sync now** button for a `manual` system yet. It runs through the API: `POST /v1/workspaces/{ws}/mods/{mod}/systems/{system}/run`.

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
| `secrets.NAME` | a key, only inside an `http` step |

### Kinds of steps

| Step | Fields | What it does |
| --- | --- | --- |
| `query` | `kind`, `where`, `limit` (up to 200, default 50) | Lists things, as the person running it sees them. |
| `create` | `kind`, `components`, `match` | Makes a thing of one of the mod's kinds. `match: Link` updates the thing with the same `Link` service and `externalId` instead of making a second one. |
| `set` | `entity`, `components` | Sets components of a thing. On other mods' kinds, only components listed under `writes`. |
| `delete` | `entity` | Deletes a thing of one of the mod's kinds. |
| `kv` | `op` (`get`, `set`, `delete`), `key`, `scope` (default `member`), `value`, `ttl` (seconds, up to a year) | Reads or changes a kept value. Changing a `project` or `org` value needs a write action. |
| `call` | `action`, `with` | Runs another action: the mod's own, or one listed under `needs`. Calls go at most 4 deep. |
| `ask` | `text` | Stops until a person approves, and shows them the text. |
| `return` | `value` | Ends the run with this answer. A view or an agent gets it. |
| `http` | `method`, `url`, `headers`, `body`, `auth`, `ok`, `timeout` | Calls another service. See below. |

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

The call is made from the workspace's computer. It may only go to hosts listed under `needs`. `{{ secrets.NAME }}` is filled in on the computer; the key must be listed under `needs`.

> **Note**
> `script` (run a script from the mod's folder) and `ai` (one turn of an agent) steps are accepted in files but not available yet. A run that reaches one fails with a reason.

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
| `oauth: provider` | Accepted, but signing in with OAuth is not available yet. |

Adding a key or a host in a draft shows **Asks for new access**. See [Change a mod, approve or reject](drafts.md).

## Setup {#setup}

`setup.yaml` has 1 to 30 steps. They show as numbered steps on the mod's page. See [Keys, webhooks and setup](setup.md).

| Step | Fields | Shows |
| --- | --- | --- |
| `text` | `text` (Markdown), `image` | Text, with an optional picture from the mod's files. |
| `link` | `url`, `label` | A link, such as where to make a key. |
| `secret` | `name`, `label`, `help` | A box for a key. The key must be listed under `needs`. |
| `test` | `action`, `label` | A button that runs an action and shows its answer. The action must not be a write action. |
| `webhook` | `system`, `label`, `help` | **Make the webhook**, for a system with `on: [webhook]`. |

## Rules

The `rules` file is Markdown. While the mod is on, the agent's instructions include it under the mod's name, with the mod's actions as tools. A mod that is off is not named.

## Views and slots

Each file under `views` is a view. A view's id is its path without `views/` and the extension. See [View schema](views.md) for every field.

A view says where it shows with its slot:

| Slot | Where |
| --- | --- |
| `sidebar.section` | a section in the sidebar |
| `project.tab` | a project's Mods tab |
| `doc.block` | a block in a doc |
| `everything.view` | a view in Everything |

> **Note**
> The schema also accepts `pane.tab`, `project.overview.card`, `home.card`, `chat.card`, `canvas.block`, `entity.hover` and `settings.section`. Views in these slots are not shown yet.
