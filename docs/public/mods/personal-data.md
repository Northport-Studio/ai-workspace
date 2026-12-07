---
title: Personal data and context
slug: mods/personal-data
description: What an agent reads from the things a mod adds, how personal fields stay hidden until you allow them, and what a mod keeps for you alone.
section: How-to
group: Connect and configure
order: 34
updated: 2026-12-07
covers:
  - packages/shared/src/entity/mod-kinds.ts
  - packages/shared/src/entity/components.ts
  - apps/api/src/lib/chat/prompt.ts
  - apps/api/src/lib/mods/runner.ts
---

# Personal data and context

The things a mod adds, such as Jira issues, work like any other thing in Yard. You can give them to an agent as context. This page says what the agent reads, and what it does not.

## Give a mod's thing to a chat

Drag the thing's row from [Everything](../features/everything.md) onto the chat, or onto a project's row in the sidebar to add it to that project's context, or choose **Add as context** in its row menu. This works as soon as the mod is on. Its chip in the composer says how many tokens it adds; see [Drag in context](../context/drag-in.md).

The agent gets one Markdown file for the thing:

```text
# PROJ-12 Checkout fails on Safari

Kind: jira.issue · Id: …

- Link.service: jira
- Link.externalId: PROJ-12
- Link.url: https://acme.atlassian.net/…
- Status.state: indeterminate
- Status.label: In progress
```

The file has the title, the kind and id, each field of each component on its own line, and the text body last.

## Personal fields stay hidden

Some fields are someone's personal data, such as an issue's reporter. The thing's `PersonalData` component lists them. They are left out of the file, and the agent is told how many:

```text
(2 personal fields withheld until someone allows them for this chat.)
```

The chip in the composer says **N personal hidden**. Choose it to let the AI read those fields **in this chat only**. Other chats still do not get them. See [Chat](../features/chat.md#things-and-personal-data).

## Keep a thing out of chats

A thing whose `Context` component says `contextual: false` is never given to a chat. A mod's kinds can be given as context unless the mod says otherwise.

A component with `visibleTo` is seen only by the people it lists. Others do not see it in lists, search or context. See [Entities, components, systems](../features/entities.md).

## What a mod's actions see

An action runs as the person who runs it. Its `query` steps return only what that person may see. An action that runs on a project's events runs as the person who started the project.

An `ai` step sends its prompt to the agent of the person running the action. Personal fields are not hidden there: what the prompt names, the agent reads. Name only the fields the step needs, such as `pluck(issues, 'Title.text')`, not whole things. Keys are never filled into an `ai` step. See [Mod reference](reference.md#ai).

## What a mod keeps for you

A mod can keep small values of its own, such as a filter you picked. Each value has a scope:

| Scope | Kept |
| --- | --- |
| `member` | one value per person, on every device |
| `project` | one value per project |
| `org` | one value for the whole org |

A value kept per person is yours. Other people's runs of the mod do not read it. A view that reads a kept value draws again when it changes: your own value only on your screens.

A key marked **Yours** on the setup page is yours too. Only you set it, and it is used only for your runs. See [Keys, webhooks and setup](setup.md).

## What the agent knows about mods

While a mod is on, the agent's instructions name it, list its actions as tools, and include the mod's rules. A mod that is off is not named at all. An action that changes data is marked as asking first: the agent cannot run it without a person.
