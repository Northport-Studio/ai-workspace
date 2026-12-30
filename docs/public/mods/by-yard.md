---
title: Mods by Yard
slug: mods/by-yard
description: The mods that ship with Yard, what each one does, and what happens when you turn one off.
section: Reference
group: Mods
order: 2
updated: 2026-12-11
covers:
  - mods/*/mod.json
  - mods/*/views/page.json
  - mods/*/pages/**
  - mods/*/api/*.ts
  - apps/api/src/lib/mods/routes.ts
  - apps/api/scripts/mod-routes.ts
  - packages/shared/src/mod/rebase.ts
  - packages/shared/src/mod/features.ts
  - apps/api/src/lib/features.ts
  - apps/web/src/lib/mods/FeatureOff.svelte
  - apps/web/src/lib/views/PageSlot.svelte
  - apps/web/src/lib/mods/modules.ts
---

# Mods by Yard

These mods ship with Yard. Each line is the mod's own description.

A new workspace starts with App hosting, Composer, Docs, Prototypes, Running and Sidebar on, and every other mod off: turn on the ones you want on the Mods page. A mod your org turned on or off for the whole org follows that instead. Workspaces made before this keep their mods as they were.

| Mod | What it does |
| --- | --- |
| Actions | Repeatable scripts, forms and workflows that run on a computer, as buttons, in ⌘K and as tools for agents. |
| App hosting | Run your apps on a computer, with previews of each project and public addresses on your own domains. |
| Checklist | A short checklist on a project, in the sidebar or in a doc. Agents can add and tick items too. |
| Docs | Folded into the Docs app of each project: it is no longer a mod you turn on or off, and its docs, comments and agent edits stay where they were. An old Docs mod address opens the same doc in the app. See [Docs](../features/docs.md). |
| Feedback | An inbox for what people send from your app or a hosted form, with a spec, work or a prototype one click away. |
| Health checks | Flows, cron monitors and environments that check your apps, incidents when they fail, and public status pages. |
| Insights | Charts and numbers from your databases, read-only. A query an agent writes waits for a person; a chart can be dropped into a doc, a chat or a project. |
| Jira | Jira issues in the workspace, kept fresh by a sync every 5 minutes and, if you add it, Jira's webhook. Start a project from an issue; the issue moves on when the project is ready. |
| Messages | Direct messages, groups and channels with the people in the workspace. A project's chat with its agent stays either way. |
| Plan | Tasks, cycles and the calendar. Turn it off to plan in Jira or Linear instead. |
| Prototypes | Screens an agent builds to look at before the work: rounds, variants and a page to review them. |

Jira needs setup before it does anything, and its sync runs only once someone turns it on with the workspace's switch. See [Keys, webhooks and setup](setup.md).

## Yard's own features

All of these except Checklist and Jira are parts of Yard itself. Turning one off takes away that part:

| Mod | What goes when it is off |
| --- | --- |
| Actions | The Actions page and `yard action` |
| App hosting | The Apps page, `yard app` and previews |
| Canvas | Canvases other than a project's own |
| Docs | Nothing now: Docs is a core app (always on) |
| Feedback | The Feedback inbox, its sidebar row and `yard feedback` |
| Health checks | Monitors, incidents and their `yard` commands |
| Insights | The Insights page and `yard insight` |
| Messages | Messages and `yard conversation` |
| Plan | Plan, Calendar and `yard task` |
| Prototypes | The Prototypes pages |

The agent's rules for that part go too.

The workspace's frame is made of mods as well, so you can switch it back to a plain chat one part at a time:

| Mod | What goes when it is off |
| --- | --- |
| Sidebar | The column on the left. A compact switcher at the top shows the workspace and its places instead |
| Composer | Writing in a chat. Chats become read-only, with **Turn on Composer**; agents still post |
| Preview | The preview cards of a project's running ports in its chat. Publishing a port stays with App hosting |
| Running | The Running page, its sidebar row and its phone tab. What runs keeps running |
| Everything | The Everything page, its sidebar row and its phone tab. ⌘K still finds things |

Mods, Computers, Home, Inbox, projects and the agent itself cannot be turned off.

## Turning one off

Turn a mod off on the Mods page, with its **Workspace** or **Me** switch. See [What a mod is](mods.md#turning-a-mod-on).

Turning a mod off hides it. It does not delete anything. Its rows leave the sidebar and ⌘K, and its views and actions go. The things it made stay, with all their data.

An old link to a page of a feature that is off says so:

> Plan is turned off here. Turn the Plan mod on in Mods to use it again; nothing it kept was removed.

An agent that runs one of its commands is told the same. Turn the mod on again and everything is back, at the same addresses.

### Its pages are the mod's view {#page-view}

A feature's page is a view of its mod: `views/page.json`, in the `pane.tab` slot, with the id `page`. Every mod in the table above that has a page declares one; Messages and Canvas live in the sidebar and a project, so they have none. The view's body draws the page's code as a [module](views.md#modules), `{ "module": { "src": "yard:plan" } }`, and that code is loaded only then.

The page's code is in the mod's own folder, under `pages/`. Each file's path is its address: `mods/plan/pages/plan.svelte` is `/plan` in a workspace, `mods/health-checks/pages/monitors/flows/[id].svelte` is a flow's page. Yard has no route of its own for any of them. A mod's page is at `/<its id>` and at the addresses of the modules its page view draws. Yard's own pages, such as projects or settings, always win over a mod's.

A mod is its folder. Copy `mods/plan` to `mods/acme-plan` and it is a second mod, `acme-plan`: its kinds, actions and settings are renamed to `acme-plan.*` and kept apart from Plan's, and its page is at `/acme-plan`. It is still the Plan feature, because `feature` in its `mod.json` says so. The same holds when the folder is installed from GitHub under another name, or kept in a project's `.yard/mods/`.

A copy of the mod can change that body. It can put its own elements around the module, such as a stat row over the Plan board, or drop the module and draw the page from elements and [frames](views.md#custom-elements) alone. A body must draw something, so the manifest check refuses an empty one.

When the mod is off, the view is gone and the page says the mod is off, with **Open the … mod** to turn it on again. An address no mod's page has shows **No page here**. If a copy of the mod drops `views/page.json`, the feature stays on but its page says it has no page here; its other parts still work.

### Its API answers 404 {#feature-off}

A feature's REST routes are in the mod's folder too, under `api/`: each file there, such as `mods/plan/api/tasks.ts`, adds its routes to the API, and those routes belong to the mod's feature. Yard finds the files by folder, as it finds pages. Only the mods that ship with Yard run code in the API. A copied or imported mod's `api/` folder is never run. A few routes that a feature shares with Yard's own resources, such as a project's apps at `/v1/containers/{id}/apps`, stay in Yard's code and still belong to the feature.

When a feature is off, every REST route that belongs to it answers `404` with the code `feature_off`, whoever calls it. This includes API keys and agents. Whether a feature is off is decided where the request's rows are: their workspace, their organization, the person calling, and the project for `/v1/containers/{id}/…` routes. Nothing in the request itself can turn it back on.

Some public addresses go away too. A status page, its feed and its badge answer `404` while Health checks is off. A hosted feedback form answers `404` while Feedback is off. So does a flow's webhook URL. The confirm and unsubscribe links in status emails keep working.

Routes that belong to the core keep working. These include projects, the agent, entities, files, the Library list, the inbox and the sign-in ticket for app hosts.

## Changing one

You can change a By Yard mod, for example its rules. The change is a draft. When you approve it, the workspace gets its own copy, tagged **Copy**. The copy is still that feature. See [Change a mod, approve or reject](drafts.md).
