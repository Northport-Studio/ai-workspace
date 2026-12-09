---
title: What a mod is
slug: mods/mods
description: A mod is a folder of files that adds kinds of things, views, actions and agent rules to Yard. Where mods come from, and how you turn one on for yourself, a project, the workspace or the org.
section: Reference
group: Mods
order: 1
updated: 2026-12-07
covers:
  - mods/**
  - packages/shared/src/contract/mod.ts
  - packages/shared/src/mod/*.ts
  - apps/api/src/lib/mods/catalog.ts
  - apps/api/src/v1/mods.ts
  - apps/web/src/lib/views/mods.svelte.ts
  - apps/web/src/lib/mods/project-mods.svelte.ts
  - apps/web/src/routes/**/mods/**
---

# What a mod is

A mod is a folder of files that adds to Yard. You do not write front-end code. A mod can add:

- **Kinds of things**, such as a checklist item or a Jira issue. See [Entities, components, systems](../features/entities.md).
- **Views**: a list, a chart, stat boxes, a drawing, a form or buttons in the sidebar, on a project tab of its own (named by the mod) or in a doc. The AI can draw one in a chat too, and **Save to mod** keeps it. See [View schema](views.md).
- **Actions**: steps that read or change things. They show in ⌘K, as buttons in views, and as tools your agents can call.
- **Systems**: steps that run on their own, when a service calls a webhook or on a schedule.
- **Rules**: text added to the agent's prompt while the mod is on.

Open **Mods** in the sidebar to see every mod this workspace can use. **How mods work** on that page opens this page.

## The folder

The one file every mod needs is `mod.json`. Here is the Checklist mod, shortened:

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
  "rules": "rules.md"
}
```

The other files are the ones `mod.json` names: step files, view files, a rules file, a setup file. Every field is in the [Mod reference](reference.md).

Yard checks a mod whenever its files change. A mod with problems stays off, and its page lists what is wrong.

## Where a mod comes from

- **By Yard**: mods that ship with Yard. See [Mods by Yard](by-yard.md). Changing one makes this workspace's own copy.
- **Yours, the workspace's or the org's**: mods made here, by you or by an agent. See [Make a mod with AI](make-with-ai.md).
- **From GitHub**: mods added from a repository. See [Add a mod from GitHub](from-github.md).
- **A project's repo**: mods in `.yard/mods/` of a project's repository, on in that project only. See [Config files in .yard/mods](config-files.md#project-mods).

The Mods page tags each mod: **By Yard**, **Copy**, **Yours**, **Workspace**, **Org** or **Project**, and the repo for a mod from GitHub. It also shows how many drafts and problems a mod has.

## Turning a mod on {#turning-a-mod-on}

A mod can be on or off for four places: you, a project, the workspace and the org. The closest choice wins: yours, then the project's, then the workspace's, then the org's. With no choice anywhere, a By Yard mod is on, and a mod made here is on where it was made.

On the Mods page each mod has two switches:

- **Workspace** turns it on or off for everyone in this workspace. You need edit access.
- **Me** turns it on or off for you alone.

A mod's own page has the same two: **On in this workspace** and **On for me**. A choice made for a project shows as a tag.

A project's **Mods** tab lists every mod with a switch for that project. It wins over the workspace's choice. A mod that follows the workspace says **As the workspace**.

> **Note**
> Turning a mod on or off for the whole org is not available in the app yet. It works through the API: `PUT /v1/workspaces/{ws}/mods/{mod}/enabled` with `{ "scope": "org", "enabled": true }`. It needs an org admin. See [API](../api.md).

A mod with problems cannot be turned on.

### Mods that need other mods

A mod can need another mod: its manifest lists it under `needs` as `mod: <id>`. A mod's page and its panel on the Mods page show **Needs** (the mods it needs) and **Needed by** (the mods that need it).

Every switch asks first when the change would leave a mod without what it needs:

- Turning on a mod that needs one that is off asks **Turn on both** or **Only this one**. Only this one leaves the mod on, but whatever it takes from the other mod is missing.
- Turning off a mod that another mod needs names that mod and asks you to confirm. The other mod stays on.

This holds on the Mods page, a mod's page, Inspect (⌥I), a project's **Mods** tab and first-time setup. Through the API, the same refusal is `409 mod_needs_off` or `409 mod_needed_by`. Send `"withNeeded": true` to turn on the needed mods too, or `"confirm": true` to go ahead anyway.

### The app's own parts

Five parts of the app are mods too, so you can turn them off like any other:

| Mod | When it is off |
| --- | --- |
| Sidebar | The left column goes. A compact row in the tab strip keeps the workspace switcher and the places. |
| Composer | Chats are read-only, with a **Turn on Composer** link. Agents still post. |
| Preview | The cards that preview an app's ports in a project chat go. |
| Running | The Running page, its sidebar row and its phone tab go. |
| Everything | The Everything page, its sidebar row and its phone tab go. |

### Changes an agent makes

An agent's change to a mod is a draft. The workspace setting **AI changes to mods** says what happens to it: **Wait for review** (the default) leaves it for a person to approve. **Apply at once** approves it straight away, unless the mod is the org's or the change asks for a new key, address, sign-in or CLI. A person's draft always waits. The setting is set through the API for now: `PATCH /v1/workspaces/{ws}/mod-settings` with `{ "aiChanges": "apply" }`, by a workspace owner.

### What turning off does

Turning a mod off removes its views, actions, agent tools and rules. The things it made stay, with all their data. Turn the mod on again and they are back.

## Read on

- [Mods by Yard](by-yard.md): the mods that ship with Yard.
- [Make a mod with AI](make-with-ai.md): have an agent write one.
- [Change a mod, approve or reject](drafts.md): every change is a draft first.
- [Config files in .yard/mods](config-files.md): where a mod's files are kept.
- [Keys, webhooks and setup](setup.md): connect a mod to another service.
- [Personal data and context](personal-data.md): what agents read from a mod's things.
- [Report broken](report-broken.md): find out why a mod fails.
- [Add a mod from GitHub](from-github.md) and [Publish your mod](publish.md).
- [Mod reference](reference.md) and [View schema](views.md): every field.
- [Pulse](examples/pulse.md): a whole example mod to copy into a project.
