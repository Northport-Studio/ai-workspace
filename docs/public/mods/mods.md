---
title: What a mod is
slug: mods/mods
description: A mod is a folder of files that adds kinds of things, views, actions and agent rules to Yard. Where mods come from, how you turn one on for yourself or a project, and which mods are part of Yard now.
section: Reference
group: Mods
order: 1
updated: 2026-12-30
covers:
  - mods/**
  - packages/shared/src/contract/mod.ts
  - packages/shared/src/mod/*.ts
  - apps/api/src/lib/mods/catalog.ts
  - apps/api/src/v1/mods.ts
  - apps/web/src/lib/mods/list/**
  - apps/web/src/lib/mods/page/**
  - apps/web/src/lib/settings/sections/project-mods/**
  - apps/web/src/routes/(app)/[[]org]/(shell)/mods/**
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/mods/**
---

# What a mod is

A mod is a folder of files that adds to Yard. You do not write front-end code. A mod can add:

- **Kinds of things**, such as a checklist item or a Jira issue. See [Entities, components, systems](../features/entities.md).
- **Views**: a list, a chart, stat boxes, a drawing, a form or buttons. A view can be an app on the rail, a section of the sidebar, a button in the top bar, a tab of the right panel, a tab on every item, a hover card, a block in a doc and more. The AI can draw one in a chat too, and **Save to mod** keeps it. See [View schema](views.md).
- **Actions**: steps that read or change things. They show in ⌘K, as buttons in views, and as tools your agents can call.
- **Systems**: steps that run on their own, when a service calls a webhook or on a schedule.
- **Rules**: text added to the agent's prompt while the mod is on.

## The Mods page

Open the Mods page from **Settings › Mods** and choose **Open Mods**. The project's Settings have it too, with the settings that mods add to the project under it. The page lives at `/<org>/<project>/mods`, or `/<org>/mods` for every project.

The head counts how many mods are on and off. The switch beside it shows **All**, the ones on for everyone in the org, **Just me** (your own, and the ones you switched for yourself) or **Catalog** (mods to add). **How mods work** opens this page, **Add from GitHub** opens [Add a mod](from-github.md), and **Make a mod** starts a new one with AI (see [Make a mod with AI](make-with-ai.md)).

**Everything in Yard is a mod**, even the sidebar and the composer. **Show what's off** lists only the mods that are off; **Show all** lists them all again. The chips under it filter by what a mod adds: **Navigation**, **Header actions**, **Pages**, **Item tabs**, **Panes**, **Components**, **Chat cards**, **Blocks** and **Agents**. Only kinds some mod has are shown.

The list has these parts:

- **Being made**: mods with a change waiting, marked **Draft to review** or **Sent back**.
- **Built into Yard**: the [Mods by Yard](by-yard.md), made with the same parts as yours.
- **Added**: mods made here, added from GitHub, or kept in a project's repository.
- **Part of Yard now**: mods whose pages and data moved into Yard's own apps (see [below](#part-of-yard-now)).

Click a mod to see it beside the list: who has it, where it shows up (such as "An app on the rail" or "A tab on every item"), which other mods it needs, and buttons to **Open** its page, **Open its files** in the editor or **Copy as a new mod**. **Change {name} with AI** asks an agent to change it.

## The folder

The one file every mod needs is `mod.json`. Here is the Checklist mod, shortened:

```json
{
  "id": "checklist",
  "name": "Checklist",
  "version": "1.0.0",
  "description": "A short checklist on an item, in the sidebar or in a doc.",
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

- **By Yard**: mods that ship with Yard. See [Mods by Yard](by-yard.md). **Copy and change** makes your own copy.
- **Yours, the project's or the org's**: mods made here, by you or by an agent. See [Make a mod with AI](make-with-ai.md).
- **From GitHub**: mods added from a repository. See [Add a mod from GitHub](from-github.md).
- **A project's repository**: mods in `.yard/mods/` of a project's repository, on in that project only. See [Config files in .yard/mods](config-files.md#project-mods).

A mod's page says where it came from: **By Yard**, **Yours**, **Org**, **Workspace** or **Project**, a copy of another mod, or the repository and commit it came from.

## Turning a mod on {#turning-a-mod-on}

A mod can be on or off for you, a project or the org. The closest choice wins: yours, then the project's, then the org's. With no choice anywhere, a By Yard mod is on, and a mod made here is on where it was made.

On the Mods page each row has one switch: for the project if you can change the project, else for you alone. The panel beside the list, under **Who has it**, has both: everyone in the project, and **Just me**.

A mod's own page has the same two: **On in this workspace** (the project) and **On for me**. A choice made for another project shows as a tag, such as "Off in project AL".

> **Note**
> Turning a mod on or off for the whole org is not in the app yet. It works through the API: `PUT /v1/workspaces/{ws}/mods/{mod}/enabled` with `{ "scope": "org", "enabled": true }`, where `{ws}` is a project's id. It needs an org admin. See [API](../api.md).

A mod with problems cannot be turned on.

### Mods that need other mods

A mod can need another mod: its manifest lists it under `needs` as `mod: <id>`. A mod's page and its panel on the Mods page show the mods it needs and the mods that need it.

Every switch asks first when the change would leave a mod without what it needs:

- Turning on a mod that needs one that is off asks **Turn on both** or **Only {name}**. Only that one leaves the mod on, but whatever it takes from the other mod stays hidden until it is on.
- Turning off a mod that another mod needs names that mod and asks **Turn {name} off**. The other mod stays on, and its data stays.

Through the API, the same refusal is `409 mod_needs_off` or `409 mod_needed_by`. Send `"withNeeded": true` to turn on the needed mods too, or `"confirm": true` to go ahead anyway.

### The app's own parts

Some parts of the app are mods too, so you can turn them off like any other:

| Mod | When it is off |
| --- | --- |
| Sidebar | The column beside the rail goes. The rail and a compact switcher at the top take its place. |
| Composer | Chats are read only. Agents still post. |
| Messages | Direct messages, groups and channels go. A project's chat with its agent stays. |
| Preview | The agent's click-through of your app goes: an item's **Preview** tab and its chat card. Port previews stay in [Apps](../features/apps.md). |

### Changes an agent makes

An agent's change to a mod is a draft. The project setting **AI changes to mods** says what happens to it: **Wait for review** (the default) leaves it for a person to approve. **Apply at once** approves it straight away, unless the mod is the org's or the change asks for a new key, address, sign-in or CLI. A person's draft always waits. The setting is set through the API for now: `PATCH /v1/workspaces/{ws}/mod-settings` with `{ "aiChanges": "apply" }`, by an owner.

### What turning off does

Turning a mod off removes its views, actions, agent tools and rules. The things it made stay, with all their data. Turn the mod on again and they are back.

## Part of Yard now {#part-of-yard-now}

Some mods by Yard became part of Yard's own apps. Their pages open the app, and everything they held is there. They are listed under **Part of Yard now**, and the **All** chip does not count them. They can't be turned on or off: a switch answers `409 mod_folded`.

| Mod | Now part of |
| --- | --- |
| Tickets, Plan | [Items](../features/items.md). Plan's calendar is its own mod: [Calendar](../features/calendar.md). |
| Actions, Health checks | [Automations](../features/automations.md), with [status pages](../features/status-pages.md) |
| Docs | [Docs](../features/docs.md) |
| Prototypes | [Prototypes](../features/prototypes.md) |
| App hosting | [Apps](../features/apps.md) |
| Running | [Runs](../features/runs.md) |
| Everything | [Files](../features/files.md) |

Click one to see where it went, and **Open** that app.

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
