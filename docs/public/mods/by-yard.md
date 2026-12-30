---
title: Mods by Yard
slug: mods/by-yard
description: The mods that ship with Yard, what each one does, what happens when you turn one off, and the ones that are part of Yard's apps now.
section: Reference
group: Mods
order: 2
updated: 2026-12-30
covers:
  - mods/*/mod.json
  - mods/*/views/page.json
  - mods/*/pages/**
  - mods/*/api/*.ts
  - apps/api/src/lib/mods/routes.ts
  - apps/api/scripts/mod-routes.ts
  - packages/shared/src/mod/rebase.ts
  - packages/shared/src/mod/features.ts
  - packages/shared/src/mod/fold.ts
  - apps/api/src/lib/features.ts
  - apps/web/src/lib/mods/FeatureOff.svelte
  - apps/web/src/lib/views/PageSlot.svelte
  - apps/web/src/lib/mods/modules.ts
---

# Mods by Yard

These mods ship with Yard. They are listed under **Built into Yard** on the [Mods page](mods.md), made with the same parts as the mods you make. Each line is close to the mod's own description.

| Mod | What it does |
| --- | --- |
| Calendar | Your entries and the ones shared with the project, with cycle key dates and due dates, by week or month. It was part of Plan. See [Calendar](../features/calendar.md). |
| Checklist | A short checklist on an item, in the sidebar or in a doc. Agents can add and tick items too. |
| Composer | Where you write to the agent: **+**, **@** and **/**, the agent, its model and the computer it runs on. |
| Feedback | An inbox for what people send from your app or a hosted form, with a spec, work or a prototype one click away. See [Feedback inbox](../features/feedback-inbox.md). |
| Insights | Charts and numbers from your databases, read only. A query an agent writes waits for a person; a chart can be dropped into a doc, a chat or an item. |
| Jira | Jira issues in the project, kept fresh by Jira's webhook and a sync every 5 minutes. Start work from an issue; the issue moves on when the work is ready. |
| Local models | Models you serve yourself (Ollama, LM Studio, llama.cpp, vLLM: anything that speaks the OpenAI API) as an agent in the crew. See [Local models](../features/local-models.md). |
| Messages | Direct messages, groups and channels with the people in the org, in Chat. A project's chat with its agent stays either way. |
| Preview | The agent clicks through your app and shows what it saw, as an item's **Preview** tab and a chat card. Port previews and publishing are the Apps app's. |
| Sidebar | The column beside the rail: the org, the project you're in, the current app's views, saved views, mods' sections and pinned things. |
| Studio | Videos about what your projects build: what agents flag as worth showing, videos and their outputs, templates, and a library of clips and voice lines. See [Studio](../features/studio.md). |

Jira needs setup before it does anything, and its sync runs only once someone turns it on for the project. See [Keys, webhooks and setup](setup.md).

## Part of Yard now {#folded}

These mods became part of Yard's own apps. They are listed under **Part of Yard now**, can't be turned on or off, and their old pages open the app they went into. Everything they held is there.

| Mod | Now part of |
| --- | --- |
| Tickets | [Items](../features/items.md) |
| Plan | [Items](../features/items.md): cycles, the backlog and the sheet import. The calendar is the Calendar mod. |
| Actions | [Automations](../features/automations.md) |
| Health checks | [Automations](../features/automations.md) and [status pages](../features/status-pages.md) |
| Docs | [Docs](../features/docs.md) |
| Prototypes | [Prototypes](../features/prototypes.md) |
| App hosting | [Apps](../features/apps.md) |
| Running | [Runs](../features/runs.md) |
| Everything | [Files](../features/files.md) |

A mod that is part of Yard never turns its feature off, and adds nothing to the screen. See [Part of Yard now](mods.md#part-of-yard-now).

## Yard's own features

Some of these mods are parts of Yard itself. Turning one off takes that part away:

| Mod | What goes when it is off |
| --- | --- |
| Feedback | The Feedback inbox, its rail button, hosted forms and `yard feedback` |
| Insights | The Insights page and `yard insight` |
| Messages | Direct messages, groups and channels, and `yard conversation` |
| Studio | The Studio page |
| Sidebar | The column beside the rail. The rail and a compact switcher at the top take its place |
| Composer | Writing in a chat. Chats become read only; agents still post |
| Preview | The agent's click-through: an item's **Preview** tab and its chat card |

The agent's rules for that part go too. Calendar, Checklist, Jira and Local models are not features of Yard: turning one off takes away only what the mod adds.

Items, Files, Docs, Runs, Automations, Apps, Prototypes, Home, Inbox, Chat and the agent itself cannot be turned off.

## Turning one off

Turn a mod off on the Mods page, with its switch. See [What a mod is](mods.md#turning-a-mod-on).

Turning a mod off hides it. It does not delete anything. Its rows leave the rail, the sidebar and ⌘K, and its views and actions go. The things it made stay, with all their data.

An old link to the page of a mod that is off says so:

> Studio is turned off here. Turn the Studio mod on in Mods to use it again; nothing it kept was removed.

**Open the Studio mod** goes to its page on the Mods page. An agent that runs one of its commands is told the same. Turn the mod on again and everything is back, at the same addresses.

### Its pages are the mod's view {#page-view}

A mod's page is one of its views: `views/page.json`, in the `pane.tab` slot, with the id `page`. Mods without a page of their own, such as Messages, Sidebar and Composer, have none. The view's body draws the page's code as a [module](views.md#modules), `{ "module": { "src": "yard:calendar" } }`, and that code is loaded only then.

The page's code is in the mod's own folder, under `pages/`. Each file's path is its address: `mods/calendar/pages/calendar.svelte` is `/calendar` in a project, `mods/studio/pages/studio.svelte` is `/studio`. Yard has no route of its own for any of them. A mod's page is at `/<its id>` and at the addresses of the modules its page view draws. Yard's own pages, such as Items or Settings, always win over a mod's.

A mod is its folder. Copy `mods/studio` to `mods/acme-studio` and it is a second mod, `acme-studio`: its kinds, actions and settings are renamed to `acme-studio.*` and kept apart from Studio's, and its page is at `/acme-studio`. It is still the Studio feature, because `feature` in its `mod.json` says so. The same holds when the folder is installed from GitHub under another name, or kept in a project's `.yard/mods/`.

A copy of the mod can change that body. It can put its own elements around the module, such as a stat row over the page, or drop the module and draw the page from elements and [frames](views.md#custom-elements) alone. A body must draw something, so the manifest check refuses an empty one.

When the mod is off, the view is gone and the page says the mod is off, as above. An address no mod's page has shows **No page here**. If a copy of the mod drops `views/page.json`, the feature stays on but its page says it has no page here; its other parts still work.

### Its API answers 404 {#feature-off}

A mod's REST routes are in its folder too, under `api/`: each file there, such as `mods/calendar/api/calendar.ts`, adds its routes to the API. Yard finds the files by folder, as it finds pages. Only the mods that ship with Yard run code in the API. A copied or imported mod's `api/` folder is never run.

When a feature is off, every REST route that belongs to it answers `404` with the code `feature_off`, whoever calls it. This includes API keys and agents. Whether a feature is off is decided where the request's rows are: their project, their organization and the person calling. Nothing in the request itself can turn it back on. A hosted feedback form answers `404` while Feedback is off.

Routes that belong to the core keep working. These include items, the agent, entities, files, the inbox and the sign-in ticket for app hosts.

## Changing one

You can change a By Yard mod, for example its rules. On its page, **Copy and change** makes your own copy to change; the copy is still that feature. See [Change a mod, approve or reject](drafts.md).
