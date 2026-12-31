---
title: Mods by Yard
slug: mods/by-yard
description: The add-ons that ship with Yard (Jira, Local models and Studio), what each one does, and what happens when you turn one off.
section: Reference
group: Mods
order: 2
updated: 2026-12-31
covers:
  - mods/*/mod.json
  - mods/*/views/page.json
  - mods/*/pages/**
  - apps/api/src/lib/mods/routes.ts
  - apps/api/scripts/mod-routes.ts
  - packages/shared/src/mod/rebase.ts
  - packages/shared/src/mod/fold.ts
  - apps/web/src/lib/views/PageSlot.svelte
  - apps/web/src/lib/mods/modules.ts
---

# Mods by Yard

These add-ons ship with Yard. They are listed under **By Yard** on the [Mods page](mods.md), made with the same parts as the mods you make. Each line is close to the mod's own description.

| Mod | What it does |
| --- | --- |
| Jira | Jira issues in the project, kept fresh by Jira's webhook and a sync every 5 minutes. Start work from an issue; the issue moves on when the work is ready. |
| Local models | Models you serve yourself (Ollama, LM Studio, llama.cpp, vLLM: anything that speaks the OpenAI API) as an agent in the crew. See [Local models](../features/local-models.md). |
| Studio | Videos about what your projects build: what agents flag as worth showing, videos and their outputs, templates, and a library of clips and voice lines. See [Studio](../features/studio.md). |

Jira needs setup before it does anything, and its sync runs only once someone turns it on for the project. See [Keys, webhooks and setup](setup.md).

Calendar, Insights, Feedback, Preview, the composer, the sidebar, messages and checklists are not mods: they are Yard's own. The first four can be turned off in **Settings › Features**; see [Features you can turn off](../features/features.md).

## Turning one off

Turn a mod off on the Mods page, with its switch. See [What a mod is](mods.md#turning-a-mod-on).

Turning a mod off hides it. It does not delete anything. Its rows leave the rail, the sidebar and ⌘K, and its views, actions and agent rules go. The things it made stay, with all their data. Turn the mod on again and everything is back, at the same addresses.

### Its page is the mod's view {#page-view}

A mod's page is one of its views: `views/page.json`, in the `pane.tab` slot, with the id `page`. Mods without a page of their own, such as Jira, have none. The view's body draws the page's code as a [module](views.md#modules), `{ "module": { "src": "yard:studio" } }`, and that code is loaded only then.

The page's code is in the mod's own folder, under `pages/`. Each file's path is its address: `mods/studio/pages/studio.svelte` is `/studio` in a project. A mod's page is at `/<its id>` and at the addresses of the modules its page view draws. Yard's own pages, such as Items or Settings, always win over a mod's.

A mod is its folder. Copy `mods/studio` to `mods/acme-studio` and it is a second mod, `acme-studio`: its kinds, actions and settings are renamed to `acme-studio.*` and kept apart from Studio's, and its page is at `/acme-studio`. The same holds when the folder is installed from GitHub under another name, or kept in a project's `.yard/mods/`.

A copy of the mod can change that body. It can put its own elements around the module, such as a stat row over the page, or drop the module and draw the page from elements and [frames](views.md#custom-elements) alone. A body must draw something, so the manifest check refuses an empty one.

When the mod is off, the view is gone and its old address says the mod is off. An address no mod's page has shows **No page here**.

### Features that are off answer 404 {#feature-off}

When one of Yard's switchable features is off, every REST route that belongs to it answers `404` with the code `feature_off`, whoever calls it. This includes API keys and agents. Whether a feature is off is decided where the request's rows are: their project and their organization. Nothing in the request itself can turn it back on. A hosted feedback form answers `404` while Feedback is off. See [Features you can turn off](../features/features.md#off).

Routes that belong to the core keep working. These include items, the agent, entities, files, the inbox and the sign-in token for app hosts.

## Changing one

You can change a By Yard mod, for example its rules. On its page, **Copy and change** makes your own copy to change. See [Change a mod, approve or reject](drafts.md).
