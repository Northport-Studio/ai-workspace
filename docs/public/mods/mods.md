---
title: Mods
slug: mods/mods
description: Add kinds of things, views, actions and agent rules to Yard with a folder of files. Turn a mod on for yourself, a project, the workspace or the org; every change, also an agent's, arrives as a draft to approve.
section: Reference
group: Mods
order: 1
updated: 2026-12-06
covers:
  - mods/**
  - packages/shared/src/mod/*.ts
  - apps/api/src/lib/mods/*.ts
  - apps/api/src/v1/mods.ts
  - apps/web/src/lib/views/mods.svelte.ts
  - apps/web/src/routes/**/mods/**
---

# Mods

A mod is a folder of files that adds to Yard without front-end code. It can add:

- **Kinds of things**, such as a checklist item, with the fields they have.
- **Views**: a list, a chart, a form or buttons in the sidebar, on a project's Mods tab or (soon) in a doc. See [Views](/docs/mods/views).
- **Actions**: steps that read or change things. They show in ⌘K, as buttons in views, and as tools your agents can call.
- **Rules**: text added to the agent's prompt while the mod is on.

Open **Mods** in the sidebar to see every mod this workspace can use.

## The folder

The only file a mod needs is `mod.json`:

```json
{
  "id": "checklist",
  "name": "Checklist",
  "version": "1.0.0",
  "description": "A short checklist on a project.",
  "entities": { "checklist.item": ["Title", "Status", "Context"] },
  "actions": {
    "checklist.add": {
      "label": "Add a checklist item",
      "params": { "title": { "type": "text", "required": true } },
      "steps": "actions/add.yaml",
      "write": true
    }
  },
  "views": ["views/checklist.yaml"],
  "rules": "rules.md",
  "kv": { "ui.show": { "scope": "member" } }
}
```

| Field | What it is |
| --- | --- |
| `entities` | The kinds the mod adds, each with the components it has. |
| `actions` | What the mod can do. `write: true` marks an action that changes things: it asks a person first. `tool: false` keeps it away from agents. |
| `views` | The view files. A view's id is its path without `views/` and the extension. |
| `rules` | A Markdown file put in the agent's prompt while the mod is on. |
| `kv` | Values the mod keeps, such as a member's filter. `scope: "member"` keeps one per person, on every device. |
| `systems` | Steps that run on their own: `on: [webhook]` when a service calls, `every 10 min`, or `manual` (**Sync now**). `webhook.verify` says how a call is checked. |
| `needs` | What the mod may use beyond its own data: `secret: NAME person` (or `org`, `member-optional`), `network: *.atlassian.net`, `mod: cards >=1.0.0`, another mod's or Yard's actions (`core.…`). |
| `setup` | The setup page, `setup.yaml`. See [Setup and keys](#setup-and-keys). |
| `writes` | Components of other kinds the mod may set. Its own kinds it always may. |

An action can also run by itself on a project's events: `"on": ["project.ready"]` (the project started) or `project.done`. Its steps get `$project` and `$from`, the thing the project was started from. It runs as the person who started the project.

Yard checks the folder whenever it changes. A mod with problems stays off, and its page lists what is wrong.

## Where a mod comes from

- **By Yard** mods ship with Yard. Changing one makes this workspace's own copy. **Check for By Yard's update** on the copy proposes the newer version as a draft.
- **Local** mods belong to you, the workspace or the org.
- **From GitHub**: mods added from a repository. Their page names the repo. See [Mods on GitHub](#mods-on-github).

## Turning a mod on

Each mod has a switch for the workspace and one for you. A project can turn a mod on for itself alone. The closest choice wins: yours, then the project's, then the workspace's, then the org's.

Turning a mod off removes its views, actions, tools and rules. The things it made stay, and come back when it is turned on again.

## Yard's own features

Much of Yard is By Yard mods too, and each one can be turned off or copied like any other:

| Mod | What goes when it is off |
| --- | --- |
| Actions | The Actions page and row, `yard action`, and the agent's rules for actions |
| Insights | The Insights page, `yard insight`, and its rules |
| Health checks | Monitors, incidents, `yard flow`, `yard cron`, `yard env`, and the rules for monitors |
| Feedback | The Feedback inbox, `yard feedback`, and the rules for connecting an app |
| Prototypes | The Prototypes pages, **New prototype**, and the prototype rules |
| App hosting | The Apps page, `yard app`, previews, and the rules for setting up apps |
| Plan | Plan, Calendar and `yard task` |
| Messages | The Messages section and `yard conversation` |
| Canvas | Canvases other than the workspace's own, **New sheet**, and `yard-canvas` rules |
| Docs | Doc pages, **New doc**, and the rules for filing docs |

Mods, Computers, Home, Inbox, Everything, projects and the agent itself are the core and cannot be turned off.

When a feature is off, its row leaves the sidebar and ⌘K. An old link to one of its pages says the feature is off and links to its mod. An agent that runs one of its commands is told the same. Nothing the feature kept is removed: turn it on again and it is all there.

Change a feature's mod (its rules, say) and the workspace gets its own copy, as with any By Yard mod. The copy is still that feature. Only Yard's own mod, or a copy of it, may say `"feature"` in its `mod.json`.

## Drafts

Every change to a mod arrives as a draft first. That includes changes from the editor, from By Yard updates, and from agents. On the mod's page you can:

- **Approve**: the change goes live as a new version.
- **Refine**: send it back with a note.
- **Reject**: drop it.

A draft that asks for new access, such as a new kind of thing to write, says so on its own line. **History** keeps every version; **Put back** makes an earlier one live again, as a new version.

## Setup and keys

A mod that talks to another service has a setup page, from its `setup.yaml`. It shows on the mod's page as numbered steps:

```yaml
steps:
  - type: text
    text: Make an API token for the account Yard should act as.
  - type: link
    url: https://id.atlassian.com/manage-profile/security/api-tokens
    label: Atlassian API tokens
  - type: secret
    name: JIRA_TOKEN
  - type: test
    action: jira.me
  - type: webhook
    system: jira.inbound
```

- **secret**: a box for a key the mod lists under `needs`. A `person` key is yours; an `org` key is set by an org admin. Once saved, a key is never shown again: the page only says whether it is set.
- **test**: runs an action that only reads, and shows what it answered.
- **webhook**: makes the address the service calls, with its signing secret. The secret is shown this once.

A mod reaches only the hosts it lists under `needs` (`network: …`), from the workspace's computer. A call to any other host is refused. A service that says to slow down pauses the mod; its page says until when.

## Webhooks

The mod's page lists its webhooks. Each shows how calls are checked, and how many were refused since the last good one. A call with a wrong signature gets 401 and counts as refused.

- **Calls** lists the calls Yard kept, newest first. **Replay** sends one through the system again.
- **New secret** makes a new signing secret, or saves the one the service gave you.
- **Remove** removes the webhook. The service's calls then get 404.

## Report broken

**Report broken** on a mod's page (and on a webhook that keeps refusing calls) looks at the mod's recent runs, calls and keys. It says what went wrong and how to fix it. When the fix is a setup step, such as a key that expired, it opens that step. **Copy for an agent** copies the report so an agent can fix the mod's files as a draft.

## Mods on GitHub

**Add from GitHub** on the Mods page searches repositories with the `yard-mod` topic, or opens `owner/repo`. Pick the mods you want, and who they are for: you, the workspace or the org. A mod that needs another mod in the same repo brings it along.

Yard writes what it added to `.yard/mods.lock` in the workspace's repository: each mod's repo, folder, version and commit. Lines you add by hand stay.

- **Check for updates** on a mod's page reads its repo again. A newer version arrives as a draft. Files changed both here and upstream are listed; the draft keeps upstream's.
- **Remove** removes a mod added from GitHub and its line in the lock.
- **Publish** commits the mod's folder to a repo, tags it `<id>-v<version>` and makes a GitHub release. Yard suggests the version from what changed and writes the changelog; you can change both. Publishing stops when a check fails, such as a key in one of the files.

Publishing writes with Yard's GitHub App when it is installed on the repo, and otherwise with your own GitHub account. Your account can also make the repo, as private.

## Jira

The Jira mod (By Yard) keeps your Jira issues in Yard:

1. On its setup page, save your Atlassian email and API token, and **Test** them.
2. Run **Set the Jira site** from ⌘K with your site (`acme.atlassian.net`) and the id of the transition that moves an issue on, such as "In progress".
3. Under **Jira's webhook**, **Make the webhook** and add its address and secret to a Jira webhook (Jira settings → System → Webhooks) for issue events.

Issues arrive as things you can open, search and drag. Start a project from one, and when the project starts, the mod moves the issue in Jira.

## Agents and `yard mod`

An agent sees the mods that are on in its prompt: their rules and their actions as tools. In its computer it uses:

```sh
yard mod list                                  # the mods on here and their actions
yard mod show checklist                        # a mod's files and problems
yard mod run checklist.open                    # run an action that reads
yard mod run checklist.add --param title=Ship  # asks a person first: it writes
yard mod draft checklist ./checklist --summary "Add a due date"
yard mod add northport/mods --mod mods/boards --for workspace
yard mod update boards                         # a newer version, as a draft
yard mod check boards ./boards                 # the checks publishing runs
yard mod publish boards                        # shows the version, changelog and checks
yard mod publish boards --yes                  # commits, tags boards-v1.2.0, makes a release
yard mod remove boards
```

An agent never changes things through a write action on its own: the action waits for a person. `yard mod draft` proposes a change to a mod, or a new mod, as a draft for someone to approve. An update from GitHub is a draft too.

## What comes next

Signing in to a service (OAuth), schedules for mods that are only yours, webhooks Yard sends out, and views inside docs are part of the next step of mods.
