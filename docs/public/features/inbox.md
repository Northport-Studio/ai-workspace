---
title: Inbox and messages
slug: features/inbox
description: Direct messages and channels with the people in your workspace, unread counts in the sidebar, files and references in a message, and one Inbox for messages, mentions and comments.
section: How-to
group: Plan in docs
order: 14
updated: 2026-12-11
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/inbox/**
  - apps/web/src/lib/messages/**
  - apps/api/src/v1/conversations.ts
  - apps/api/src/lib/conversations.ts
---

# Inbox and messages

**Inbox** in the sidebar is where people in a workspace talk to each other. Agent chats stay in projects; Inbox is
for people. The number beside **Inbox** counts the messages you have not read yet, and it changes as messages
arrive.

## Start a conversation

In Inbox, next to **Messages**:

- **New direct message** (the envelope) starts a conversation with one or more people. If a conversation with
  exactly those people already exists, Yard opens that one.
- **New channel** (the `#`) starts a named channel. Choose who joins it. You can add more people later.

Only the people in a direct message or channel can read it. That covers the conversation itself, search results
and the Linked panel of anything a message mentions. A project's conversation is open to everyone in the
workspace.

## Write

Press **Enter** to send and **Shift Enter** for a new line. The toolbar under the field has **+** (attach), **@**
(reference), code, list, link and emoji.

**Attach.** Paste or drop a file anywhere on the conversation, press **⌘U** (Ctrl U), or pick **+**: Upload from
computer, From workspace files, From a project, A canvas block, Screenshot of an app, or one of the pictures shared
here recently. Each file waits above the field as a card with its size, its pages or rows, and its upload progress;
**×** removes it. Files are uploaded to `uploads/messages/<conversation>/` and sent with your next message. Several
pictures show as a 2×2 gallery with "+N"; other files as a card with **Preview**, **Use in…** and download.

**Reference.** Type `@` to pick a person, doc, task, project, pull request, file or message. Tabs with counts narrow
the list (**Tab** moves to the next kind), and a preview says who in the conversation can open it. **Enter** inserts
it as a tag such as `@Brief` instead of `[[doc:…]](Brief)`, and Backspace removes the whole tag; **Shift Enter**
inserts it as a card on its own line. What the draft references shows in a **Referencing** row.
In the conversation, a task, pull request, doc section or message referenced on its own line shows as a live card.

**Quote.** Paste or drop a copied message link alone into the field to quote that message above your reply.
References and mentions of people become links, so the doc's Linked panel lists the message.

Hover over one of your own messages to **Edit** or **Delete** it. A deleted message keeps its place as "Message
deleted" and leaves search.

## Ask your agent

Type `@` and pick **Claude (your agent)**, or write `@claude`, to ask your own signed-in agent in any conversation
you are in. The `@` list only offers your own agents. The answer is signed "Claude · your name's agent" and ends with
what it read: by default the last 8 messages (or the thread) and what they reference. **Read more** asks it again with
the 50 messages before that. An agent never reads a conversation you are not in.

Ask it to create a project and it posts a proposal card: title, description, repository, checkout, branch, context,
cycle, task, reviewers and account. Nothing is made until you press **Start project**. **Edit…** changes the fields,
and changes asked for in the card's thread update it and show what changed. Once started, the card follows the project
with **Open** and **Open beside**.

When your agent suggests a change to someone else's project, only its owner sees **Approve** and **Decline**.
Approve can cover just this change, your changes in this thread, all your changes to the project, or ask once per
thread. The owner sees their rules under **Approval rules** on the project's **Crew** tab, where **Remove** takes one
away. A change a rule let through still shows in the thread, with **Undo** for the owner.

A project's **Chat** tab is the one conversation everyone on the project writes in. Each person's agent works in
their own session; only the owner's agent changes the project. **Share a summary…** there shares an editable summary
of your agent session, which the other people's agents read as context.

## The chat button {#chat-button}

The round button at the bottom right of every workspace page counts your unread messages (muted conversations
don't count). It opens a list of:

- **Open projects**: the projects you have open as tabs. With the work split into panes, each one says which pane
  it is in. A project's chat is a column in its pane, so clicking a project focuses that pane, or opens the
  project.
- **People**: your direct messages, the unread ones first.
- **Groups**: your channels.

A person or a group opens as a chat box docked at the bottom right. Several sit side by side, with the newest
next to the button. Up to four fit on a wide screen. The ones with no room, and any you minimise, become small
tabs above the button. A box's header can minimise it, close it, or open the conversation as a tab in Inbox. This
browser remembers which boxes were open, so they come back after a reload. `Esc` closes the list.

A phone has no chat button or boxes. A bar along the bottom of the screen has **Home**, **Inbox**,
**Everything**, **Chats** and **Search**, one tap from any page. **Chats** lists your conversations in Inbox, and
one opens full screen.

## The Inbox list

Open **Inbox** with no conversation selected to see what is for you, newest first:

| Filter | Shows |
| --- | --- |
| All | Everything below |
| Messages | New messages in your direct messages and channels |
| Mentions | Messages that mention you |
| Comments | Comments in threads you are part of |

## Files from messages

[Everything](everything.md) with the **Files** chip on lists the files sent in your conversations under
**Messages**, with the conversation, who sent each file and when. Nobody else sees them there. ⌘K and Everything's
search also find messages by their text, but only in conversations you are in.

## When Messages is off

Direct messages and channels are the **Messages** [mod by Yard](../mods/by-yard.md). With it turned off, the
conversations leave the sidebar, `yard conversation` stops and their API answers `404`; nothing is deleted. Inbox
itself stays: it is part of Yard's core.
