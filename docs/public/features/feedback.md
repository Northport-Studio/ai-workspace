---
title: Feedback
slug: features/feedback
description: Send an idea, a problem or anything else to the Yard team, from anywhere in the app.
section: How-to
group: Work together
order: 17
updated: 2027-01-02
covers:
  - apps/web/src/lib/feedback/**
  - packages/shared/ui/app/FeedbackDialog.svelte
  - apps/api/src/v1/feedback.ts
  - packages/shared/src/feedback.ts
  - apps/api/src/lib/feedback.ts
  - apps/web/src/lib/commands/defaults.ts
  - apps/web/src/lib/settings/sections/org-general/OrgGeneralSection.svelte
  - apps/api/src/lib/feedback-to-yard.ts
  - apps/web/src/routes/(app)/admin/feedback/+page.svelte
---

The Feedback button sends a note to the people who run your Yard: on useyard.app that is the Yard team. Use it for an idea, something that went wrong, or anything else.

## Where to find it

Choose **Send feedback** at the right of the status bar, along the bottom of
the window, or press `⌘K` and run **Send feedback**, from any page of your
organization.
In Yard Desktop it is also in the **Help** menu. It opens the **Send
feedback** dialog.

## Send feedback

1. Pick the kind: **Feedback** (where it opens), **Idea** or **Problem**.
2. Give it a **Title (optional)**: without one, the start of the details
   names it in lists.
3. Add **Details**. For a problem, say what you did, what you expected and
   what happened instead. A title or details is needed to send.
4. Choose **Send**.

The dialog shows "Sent from" and the page you are on, so you know what goes
along. A short "Feedback sent. Thanks." confirms it.

If you close the dialog before sending, your draft is kept, kind included:
open it again and carry on where you left off. Once sent, the dialog opens
on **Feedback** again.

## What is sent with it

Along with the kind, title and details, Yard sends:

- who you are (your name and email address);
- the page you were on, without anything after a `?` in its address;
- the organization and project you were in, kept only if you belong to
  them;
- the details of that project's machine (see below);
- the app's version and the size of your window.

Nothing from your docs, files or chats is attached. If something on the
page matters, describe it in the details.

## Suggestions from the chat

When an agent cannot do what you asked because Yard lacks the capability,
its reply can end with **Suggest this to the Yard team**: a small form with
a title and details already filled in, which you can change before you
send it. After sending it says "Sent. Thank you". See
[chat](chat.md#questions-and-action-cards).

You can also ask for it: write "send this as feedback to Yard" (an idea, a
bug, a request) and the agent ends its reply with the same form, filled in
from what you said.

When the agent's box lacks something it needs, such as a system package
or a GPU, the card is titled **Tell the Yard team what is missing**
instead. It is sent as a problem, marked as an environment gap, and Yard
adds the details of the project's machine itself: what kind of machine it
is (Yard's, your organization's or your own), its version, whether it runs
boxes in Docker, its operating system, and whether it has a GPU and the
project uses it. These details come from Yard, never from what the page
sends, and only for a project you belong to. That is what the Yard team
needs to add the missing piece, without anyone logging into the machine.

## Agents sending it themselves

An organization can let its agents send environment reports on their own:
**Agents send feedback**, under **Settings**, **General**, **Sharing**
(organization admins; off by default). With it on, an agent that
runs into something its box lacks, or that has had to work around the same
limit more than once on an item, sends the report itself with `yard
feedback` instead of offering a card, and says so in one line in its reply.

Such a report is stored as sent by the person whose agent turn it was,
marked **sent by an agent**, with the same computer details as a card. An
agent turn can send at most five. With the setting off, `yard feedback` is
refused and the agent offers the card as before.

## What happens next

Feedback you send goes to the admins of the Yard server you use, with who
sent it and from which page. On useyard.app, the admins are the Yard team.
They read everything and use it to decide what to fix and build next.
**Settings**, **General**, **Sharing**, **Where feedback goes** says which it
is for your server.

## On your own server {#self-hosted}

On a Yard you run yourself, feedback stays on your server and shows up in
**Admin**, **Feedback**. To pass it on to the Yard team as well, an instance
admin turns on **Also send feedback to the Yard team** there (off by
default). Each new entry is then also posted to the Yard team's feedback
form: its kind, title, details, the page it came from and, for an
environment gap, the computer's details. Who sent it is never included: no
name, no email.

It goes to the official form unless you give another **Submit address**: the
https address of a Yard feedback form, ending in `/v1/feedback-forms/<name>`.
No key is needed, and nothing else leaves your server.
