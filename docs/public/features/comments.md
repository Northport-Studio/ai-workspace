---
title: Comments
slug: features/comments
description: Comment on any item, doc, file, run, prototype or photo, or on a place in it, attach files, mention people and agents, and resolve threads when done.
section: How-to
group: Plan in docs
order: 13
updated: 2026-12-31
covers:
  - apps/web/src/lib/comments/**
  - packages/shared/ui/comments/**
  - apps/web/src/lib/shell/panel/comments.svelte.ts
  - apps/web/src/lib/shell/panel/RightPanel.svelte
  - apps/api/src/v1/comments.ts
---

Comments let you talk about a piece of a project where it is, instead of in a separate chat. A comment starts a **thread**. A thread is on one object (an item, a doc, a file, a run, a prototype, a photo), either on the whole of it or on a place in it.

## Where to comment

Open the object, then the **Comments** tab of the right panel. It lists the object's threads and has a box for a new one. Write and press **Comment** (or `⌘/Ctrl+Enter`).

Some pages put a thread at a place in the object:

| Where | The place |
| --- | --- |
| A doc | Select a passage and pick **Comment** in the menu over it. The thread quotes the passage, and the passage is underlined. See [Docs](docs.md#comments). |
| A file or a diff | Lines of the file, shown as "Line 7" or "Lines 12–14". On a diff, see [repositories and git](repositories-and-git.md#comments-on-lines). |
| A canvas, a picture or a photo | A point or an area you drag out, shown as a pin. See [Photos](photos.md). |
| A prototype | A point on a screen. See [prototypes](prototypes.md#comment). |

A thread at a place says where it is above its comments; click that to go there.

At the top of the Comments tab, **Open** and **Resolved** switch between the threads still under discussion and the closed ones, each with its count.

## Answering and mentioning

Write in a thread's box and press **Answer**. Answers notify the others who took part in the thread.

Write `@` and a name to bring someone in, for example `@sam`. They get it in their [Inbox](inbox.md). `@` an agent to ask it: it answers in the thread.

`/` in the box offers `/screenshot` (where your browser can share a screen) and, in a thread, `/resolve` or `/reopen`.

Mentions and replies are also emailed to people who turned on **Mentions and replies** under **Settings › Notifications**. Every such email has a link to turn it off again, no sign-in needed.

## Attaching files {#attachments}

A comment or an answer can carry attachments. Press **Upload** for a file from this device, **From Files** for a file of the project, or paste or drop a file, a doc or a block on the box. Up to ten per comment. An upload is saved with the comment once it is in; one that failed says why and stays out. A comment may be only attachments, with no words. They show as chips under the comment.

## Resolving and reopening

When a thread is settled, press **Resolve**. It moves to **Resolved**, marked with who resolved it, and its mentions and replies stop asking for anyone in the Inbox. **Reopen** brings it back. Answering a resolved thread reopens it too.

## Reactions, muting, items and links {#thread-actions}

Under each comment, press a reaction (thumbs up, heart, done, looking) to add yours; press it again to take it back. The number is how many people gave it, and yours is highlighted.

The **⋯** menu at the top of a thread has:

- **Copy link to thread** puts a link on the clipboard that opens this thread.
- **Make item** makes an item in the project from the thread's first comment. **Make item** under a comment makes one from that comment. The first line becomes the title, and the description has the comment's words and a link back to the thread. A message says the new item's key.
- **Mute thread** stops notifications from the thread for you: answers and `@` mentions in it no longer reach your Inbox or email. **Unmute thread** turns them back on. Muting only affects you.

## Editing and deleting

**Edit** and **Delete** sit next to your own comments. When the last comment of a thread is deleted, the thread goes too. Project owners can delete anyone's comment.

## Who can comment

| Role | Can do |
| --- | --- |
| Owner and Editor | Read, start and answer threads, react, make items, resolve and reopen. |
| Viewer | Read every thread, and mute or copy links to them. |
| Not in the project | Nothing: threads are not visible. |

Roles are explained in [sharing and roles](sharing-and-roles.md). New comments, answers and resolved threads appear for everyone who has the object open, without reloading.
