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

Yard checks the folder whenever it changes. A mod with problems stays off, and its page lists what is wrong.

## Where a mod comes from

- **By Yard** mods ship with Yard. Changing one makes this workspace's own copy. **Check for By Yard's update** on the copy proposes the newer version as a draft.
- **Local** mods belong to you, the workspace or the org.

## Turning a mod on

Each mod has a switch for the workspace and one for you. A project can turn a mod on for itself alone. The closest choice wins: yours, then the project's, then the workspace's, then the org's.

Turning a mod off removes its views, actions, tools and rules. The things it made stay, and come back when it is turned on again.

## Drafts

Every change to a mod arrives as a draft first. That includes changes from the editor, from By Yard updates, and from agents. On the mod's page you can:

- **Approve**: the change goes live as a new version.
- **Refine**: send it back with a note.
- **Reject**: drop it.

A draft that asks for new access, such as a new kind of thing to write, says so on its own line. **History** keeps every version; **Put back** makes an earlier one live again, as a new version.

## Agents and `yard mod`

An agent sees the mods that are on in its prompt: their rules and their actions as tools. In its computer it uses:

```sh
yard mod list                                  # the mods on here and their actions
yard mod show checklist                        # a mod's files and problems
yard mod run checklist.open                    # run an action that reads
yard mod run checklist.add --param title=Ship  # asks a person first: it writes
yard mod draft checklist ./checklist --summary "Add a due date"
```

An agent never changes things through a write action on its own: the action waits for a person. `yard mod draft` proposes a change to a mod, or a new mod, as a draft for someone to approve.

## What comes next

Webhooks, schedules, mods shared between orgs and views inside docs are part of the next step of mods.
