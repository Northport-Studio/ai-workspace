---
title: Inbox and messages
slug: features/inbox
description: Direct messages and channels with the people in your workspace, unread counts in the sidebar, files pasted into a message, and one Inbox for messages, mentions and comments.
section: How-to
group: Plan in docs
order: 14
updated: 2026-12-04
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

Press **Enter** to send and **Shift Enter** for a new line. To attach a file, paste or drop it into the
conversation. It is uploaded to `uploads/messages/<conversation>/` and sent with your next message, and pictures
show inline. References such as `[[doc:…]](Brief)` and mentions of people become links, so the doc's Linked
panel lists the message.

Hover over one of your own messages to **Edit** or **Delete** it. A deleted message keeps its place as "Message
deleted" and leaves search.

## The Inbox list

Open **Inbox** with no conversation selected to see what is for you, newest first:

| Filter | Shows |
| --- | --- |
| All | Everything below |
| Messages | New messages in your direct messages and channels |
| Mentions | Messages that mention you |
| Comments | Comments in threads you are part of |

## Files from messages

**Files** lists the files sent in your conversations under **Messages**, with the conversation, who sent each
file and when. Nobody else sees them there. **Search** also finds messages by their text, but only in
conversations you are in.
