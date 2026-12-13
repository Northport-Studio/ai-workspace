---
title: Entities, components, systems
slug: features/entities
description: Everything in a workspace is an entity with components — a Title, a Status, a Schedule — that search, links, lists and mods all read the same way. Systems are what run when they change.
section: How-to
group: Connect and configure
order: 6
updated: 2026-12-12
covers:
  - packages/shared/src/entity/components.ts
  - packages/shared/src/entity/systems.ts
  - packages/shared/src/contract/entity-store.ts
  - apps/api/src/lib/entities/**
  - apps/api/src/v1/entities.ts
  - packages/shared/src/entity/mod-kinds.ts
---

Docs, chats, monitors, tasks, projects and whatever a mod adds are all
**entities**. An entity has a kind (`doc`, `conversation`, `monitor`, `task`,
`jira.issue`) and a set of **components**: small typed pieces of data such as
a `Title`, a `Status` or a `Due` date.

What an entity can do follows from its components, not its kind:

- with a `Title`, it is found by [search](search.md) and ⌘K;
- references in its `Text` (`[[task:…]]`) become [links](link-blocks.md) both ways;
- with a `Status`, lists can filter on its state;
- open tabs update when any of its components change.

## Systems

A **system** is what does the work in that list. It runs when something
happens to an entity that has the components it reads:

| System | Reads | Does |
| --- | --- | --- |
| Search | `Title`, `Text` | keeps the entity findable |
| Links | `Text` | keeps links both ways |
| Live updates | every component | updates open tabs |

The events are: an entity is made or deleted, a component is set or removed,
and an action runs. A system never looks at the kind. So a kind a mod adds
gets search, links and live updates as soon as it has a `Title` or a `Text`.

A [mod](../mods/mods.md) adds kinds by naming their components in its
`mod.json`. A mod's own systems are steps that run when a service calls its
webhook or on a schedule. See [Mod reference](../mods/reference.md#systems).

> **Note**
> A mod cannot add new component types yet. Its kinds use the components Yard
> already has.

## Reading and filtering

`GET /v1/workspaces/{ws}/entities` lists entities newest first, including
docs, chats, monitors, projects, tasks and computers. Narrow it with:

| Query | Example | Means |
| --- | --- | --- |
| `kind` | `kind=task` | only this kind |
| `has` | `has=Title,Due` | only entities with all of these components |
| `where` | `where=Status.state:done` | an indexed field equals (or, for a list, holds) a value |
| `q` | `q=pricing` | words in the title |
| `place` | `place=project:ctr_1` | only what was put into this place (its `UsedIn` lists it); a project's chat is in its project |

`GET /v1/component-types` lists every component type with its JSON schema
and the fields lists can filter on.

From a terminal, `yard entity list`, `get`, `set` and `delete` do the same
(see the [CLI reference](../reference/cli.md#entity)).

## Docs, chats and monitors

These are shown as entities but kept where they always were. Each has:

| Kind | Components | Notes |
| --- | --- | --- |
| `doc` | `Title`, `Context`, `Preview` | `get` includes the doc's text as of its last save. |
| `conversation` | `Title`, `Status`, `Chat`, `Context`, `Preview`, `UsedIn` | A channel or DM is listed only for its members. `Status` is `unread`, `open` or `archived`. A project's chat is in its project (`UsedIn`). |
| `monitor` | `Title`, `Status`, `Schedule`, `Owner`, `Context`, `Preview` | Flows and cron monitors. `Status` is `draft`, `paused`, `active` or `failing` for a flow, and the last check for a cron monitor. |
| `computer` | `Title`, `Status`, `Capabilities`, `Owner`, `Tags`, `Context`, `Preview` | The computers the workspace's people see. `Tags` says what it is to this workspace: `home` holds its files and boxes, `allowed` every project may run commands on it (a ticket's **Runs on**). |
| `person` | `Title`, `Context` | The workspace's people, by name: who a ticket can be handed to (its **Works on it**). Only someone in the workspace lists them. |
| `feedback` | `Title`, `Text`, `Status`, `Tags`, `Context`, `Preview` | An entry of the [feedback inbox](feedback-inbox.md), newest first; archived ones are left out of a list. `Status` is `new`, `seen`, `in_progress` or `done`, and `Tags` has its kind (`feature`, `bug`, `other`). |

When one is made, renamed or deleted, search, ⌘K and
[Everything](everything.md) follow. So do a project's rename and a
monitor's status change: they are entity changes like any other.

## Searching

`GET /v1/workspaces/{ws}/entities/search?q=…` searches every entity with a
`Title`, ranked by title first and then by text, and only what you may see.
`kinds=task,doc` narrows it. Each result opens the page its kind names. ⌘K,
Everything and `yard search` all use it. See [Search](search.md).

## Changing a component

`PATCH /v1/workspaces/{ws}/entities/{entity}/components/{type}` sets one
component. Send the `version` you read: if someone changed it since, the
answer is `409 component_changed` and nothing is overwritten. Leave `version`
out to write regardless.

`visibleTo` (a list of user ids) narrows a component to those people. Others
do not see it in reads, filters or search.

Docs, chats, monitors, projects, tasks and computers are shown here but
changed on their own pages: setting or deleting one answers
`400 kind_has_own_routes`.

## As context, and personal data

Given to a chat, an entity is a Markdown file of its components (see
[Chat](chat.md#things-and-personal-data)). Its `PersonalData` component lists
fields (`jira.Priority.reporter`) the AI does not read until they are
allowed: in every chat (`allowed`), or in one chat only (`allowedIn`, a list
of `{ chat, fields }`). A `Context` component with `contextual: false` keeps
it out of chats entirely.

## Embedding: live or a snapshot

`POST /v1/workspaces/{ws}/entities/{entity}/embed` with
`{ place: { key, label }, as: "live" | "snapshot" }` puts an entity (a
`chart`, say) into a place. **Live** shows the entity itself. **Snapshot**
makes a copy dated now (`Chart.snapshotAt`), with its rows and without its
`Query`, so it stays as it was. Either way the entity's `UsedIn` component
lists the place, once, with how it is used there. A chart keeps its data in
`Chart.rows` when it is not read from a query.

## Who can do what

Anyone who can open the workspace reads its entities. Members and admins
change them; viewers cannot.
