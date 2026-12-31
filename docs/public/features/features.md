---
title: Features you can turn off
slug: features/features
description: Calendar, Insights, Feedback and Preview are parts of Yard you can turn off for the whole organization or for one project in Settings › Features. What goes when one is off, and what is always on.
section: How-to
group: Connect and configure
order: 3
updated: 2026-12-31
covers:
  - packages/shared/src/mod/features.ts
  - apps/api/src/lib/features.ts
  - apps/web/src/lib/features/**
  - apps/web/src/lib/settings/sections/features/**
---

# Features you can turn off

Everything in Yard's rail is part of Yard. A few parts are not needed by
every team, so you can turn them off. They are not [mods](../mods/mods.md):
mods are add-ons, such as Jira, and these are Yard's own.

| Feature | What it is |
| --- | --- |
| Calendar | A calendar of your entries, the project's cycle dates and your items' due dates. See [Calendar](calendar.md). |
| Insights | Stats and charts from the project's databases. See [Stats and insights](stats.md#insights). |
| Feedback | Feedback forms, the feedback inbox and the agent's tool that files feedback. See [Feedback inbox](feedback-inbox.md). |
| Preview | The live look at the app an agent runs, beside its chat and on an item's **Preview** tab. |

Every feature is on until someone turns it off.

## Turn one off {#switch}

Open **Settings › Features**. Each feature has a row with a switch.

- **For the whole organization**: the org's Settings, at
  `/<org>/settings/features`. Only org admins can change it.
- **For one project**: the project's Settings, at
  `/<org>/<KEY>/settings/features`. A project's switch wins over the org's,
  so a project can keep Calendar when the org turned it off, or the other
  way round.

From a terminal:

```sh
yard feature list
yard feature off calendar
yard feature on calendar --project AL
```

Through the API: `GET /v1/orgs/{org}/features?project=<id>` lists the
features and where each is on; `PUT /v1/orgs/{org}/features/{feature}` with
`{ "enabled": false }` turns one off for the org, and with
`"project": "<id>"` for that project. See [API](../api.md).

## What goes when one is off {#off}

- Its place leaves the rail, the sidebar and the phone's **More** sheet. Its
  old address says it is off and links to **Settings › Features**.
- Its commands leave ⌘K and its `yard` commands stop. An agent that runs one
  is told:

  > Calendar is turned off here. Turn it on in Settings › Features to use it again; nothing it kept was removed.

- Its agent tools and its part of the agent's prompt go.
- Its inbox sources go: no new feedback entries reach the Inbox while
  Feedback is off.
- Its API routes answer `404` with the code `feature_off`, whoever calls
  them, API keys and agents too. A hosted feedback form answers `404` too.

Nothing is deleted. Calendar entries, feedback, stats and their settings
stay as they were, and turning the feature on again brings them back at the
same addresses.

## Always on {#always-on}

These parts used to be switches and are now always on: the **composer**,
the **sidebar**, **messages** (direct messages, groups and channels) and
**checklists** on items, in the sidebar and in docs. Agents keep the
checklist tools `checklist.add`, `checklist.toggle` and `checklist.open`.

Items, Docs, Files, Runs, Automations, Apps, Prototypes, Home, Inbox, Chat
and the agent itself are Yard too, and cannot be turned off.
