---
title: Feedback
slug: features/feedback
description: Send an idea, a problem or anything else to the people who run Yard, from anywhere in the app.
section: How-to
group: Work together
order: 17
updated: 2026-10-13
covers:
  - apps/web/src/lib/feedback/**
  - packages/shared/ui/app/FeedbackDialog.svelte
  - apps/api/src/v1/feedback.ts
  - apps/web/src/routes/(app)/admin/feedback/+page.svelte
  - packages/shared/src/feedback.ts
  - apps/api/src/lib/feedback.ts
---

The Feedback button sends a note straight to the people who run your Yard
instance. Use it for an idea, something that went wrong, or anything else.

## Where to find it

In a workspace, choose **Send feedback** (the megaphone) at the right end of
the footer, the bar along the bottom. It opens the **Send feedback** dialog.
On a phone it is the **Send feedback** row of the account panel, behind your avatar at the top right.

The same button is in the top bar of the organization's pages, in the
corner of **Account settings** and at the top of the admin pages, on a
desktop and on a phone.

## Send feedback

1. Pick the kind: **Idea**, **Problem** or **Other**.
2. Give it a **Title (optional)**: without one, the start of the details
   names it in lists.
3. Add **Details**. For a problem, say what you did, what you expected and
   what happened instead. A title or details is needed to send.
4. Choose **Send**.

The dialog shows "Sent from" and the page you are on, so you know what goes
along. A short "Feedback sent. Thanks." confirms it.

If you close the dialog before sending, your draft is kept, kind included:
open it again and carry on where you left off. Once sent, the dialog opens
on **Idea** again.

## What is sent with it

Along with the kind, title and details, Yard sends:

- who you are (your name and email address);
- the page you were on, without anything after a `?` in its address;
- the organization and workspace you were in, kept only if you belong to
  them;
- the details of that workspace's runner (see below);
- the app's version and the size of your window.

Nothing from your board, files or chats is attached. If something on the
page matters, describe it in the details.

## Suggestions from the chat

When an agent cannot do what you asked because Yard lacks the capability,
its reply can end with **Suggest this to the Yard team**: a small form with
a title and details already filled in, which you can change before you
send it. After sending it says "Sent. Thank you". See
[chat](chat.md#questions-and-action-cards).

When the agent's box lacks something it needs, such as a system package
or a GPU, the card is titled **Tell the Yard team what is missing**
instead. It is sent as a problem, marked as an environment gap, and Yard
adds the details of the workspace's runner itself: what kind of runner it
is (Yard's, your organization's or your own), its version, whether it runs
boxes in Docker, its operating system, and whether it has a GPU and the
workspace uses it. These details come from Yard, never from what the page
sends, and only for a workspace you belong to. That is what the Yard team
needs to add the missing piece, without anyone logging into the machine.

## Agents sending it themselves

An organization can let its agents send environment reports on their own:
**Let agents send feedback about the environment to Yard**, under
**Settings**, **General** (organization admins; off by default). With it on, an agent that
runs into something its box lacks, or that has had to work around the same
limit more than once in a project, sends the report itself with `yard
feedback` instead of offering a card, and says so in one line in its reply.

Such a report is stored as sent by the person whose agent turn it was,
marked **sent by an agent**, with the same runner details as a card. An
agent turn can send at most five. With the setting off, `yard feedback` is
refused and the agent offers the card as before.

## What happens next

The people who run your Yard see everything sent, with who sent it and
from which page, and mark each one as seen or done. Reports about the
environment are labelled **environment** and show the runner's details;
those an agent sent itself are labelled **sent by an agent**.

On an instance you run, an instance admin can have all of it arrive in a
workspace as well and work on it there. This is set in **Admin**, under
**Feedback**, with **Also send to a workspace**. Each item in the admin
inbox then has **Open in workspace** and lists the projects and
prototypes made from it: see
[a workspace's feedback](feedback-inbox.md#yard).
