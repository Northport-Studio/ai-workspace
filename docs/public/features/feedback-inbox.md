---
title: A project's feedback
slug: features/feedback-inbox
description: Collect feedback for your own product in a project, through a hosted form and the API, and work through it in one inbox.
section: How-to
group: Work together
order: 18
updated: 2027-01-02
covers:
  - apps/api/src/v1/feedback-inbox.ts
  - apps/api/src/lib/feedback-inbox.ts
  - apps/api/src/lib/feedback-take-back.ts
  - apps/api/src/lib/feedback-form-page.ts
  - apps/api/src/db/schema/feedback.ts
  - apps/api/src/lib/containers.ts
  - packages/shared/src/contract/feedback.ts
  - apps/web/src/lib/feedback/**
  - apps/web/src/routes/(app)/[[]org]/[[]scope]/feedback/**
  - apps/web/src/lib/library/make-prototype.svelte.ts
---

Every project has a **Feedback** page: an inbox for what people tell you
about your product. Entries reach it through a hosted form anyone can fill
in, and through the API from your own product or support tool. When an item
is closed, the follow-ups its report left open arrive there too (see
[Follow-ups of closed items](#follow-ups)).

This page is about feedback you collect. To send feedback about Yard
itself, see [feedback](feedback.md).

## Open it

In a project, choose **Feedback** on the rail, at `/<org>/<KEY>/feedback`
(the sidebar shows how many entries are new). Everyone who can open the project can read the entries. Marking,
archiving, deleting, making something from an entry and the setup need edit
access.

Rest the pointer on **Feedback** in the sidebar for its peek: the new and the
open entries. Click one to open it here.

Feedback is part of Yard, and can be turned off for the organization or for
one project in **Settings › Features** (see [Features you can turn
off](features.md)). With it off, the page says so, its place leaves the rail,
`yard feedback` and the agent's feedback tool stop, new entries stop
reaching the Inbox, and the API routes, the hosted form and its submit
address answer `404`. Entries already sent stay, and are back when it is
turned on again.

## Work through the inbox

Each entry shows its title with its state beside it (a blue dot while it
is **New**), then one line with where it came from (**Form**, **API**,
**Yard app** or **Follow-up**), its kind (**Feedback**, **Idea** or
**Problem**), who sent it, when, and the page it was sent from when that is
known: **Form · Feedback · Maja Lind · 12 min ago**. A follow-up names the
item it came from instead of a kind. The details show their first four
lines.

Next to each entry, **Make** turns it into work ([below](#actions)), the
check marks it done, and **⋯** holds the rest:

- **Mark done** (the check) when it is dealt with; **Mark seen** (under
  **⋯**) when you have read it. **Mark new** puts it back.
- **Archive** takes it out of the inbox. It stays under **Archived**, where
  **Unarchive** brings it back.
- **Delete…** removes it for everyone in the project, after you confirm.
  This cannot be undone.

Marking or archiving says so in a toast with **Undo**.

The page's tabs, **Feedback**, **Follow-ups** and **All**, say how many
entries come from people and how many are follow-ups of closed items:
**Feedback 4**, **Follow-ups 2**, **All 6**. The page opens on **Feedback**.

Over the list, **All**, **New**, **Seen**, **In progress** and **Done** say
how many entries are in each state. The list opens on **New**. **Inbox** and
**Archived** are at the right of the tabs. The filters stay when you
switch between them, and an entry that changes state leaves the filtered
list at once.

Next to **Seen** and **Done** the entry says who marked it and when:
**Seen by Alex Kim, 2 hours ago**.

## Work through several entries at once {#bulk}

Tick the checkbox in front of each entry, or the one in the list's header
row; it ticks only the entries shown. A bar appears under the list with the
number selected and:

- **Mark new**, **Mark seen** and **Mark done**, for all of them. Each
  entry records you as the one who marked it; an entry that already had
  that state keeps who marked it.
- **Archive** (in the inbox) or **Unarchive** (under **Archived**).
- **Prototype**, **Write spec** and **New item**, which make one thing
  from all of them, or one for each ([below](#several)).

After a mark or an archive, the toast has **Undo** for a few seconds. It
takes back that change only: an entry someone changed again in the meantime
keeps that later change.

The same is `PATCH /v1/workspaces/<id>/feedback` with `ids` (up to 500)
and a `status`, `archived` or both. The answer's `takeBack` (null when
nothing changed) is the undo: `POST /v1/workspaces/<id>/feedback/take-back`
with `{ "token": "<takeBack>" }`. Only you can use it, in that project, for
ten minutes.

## Make something from an entry {#actions}

Each entry's **Make** menu has three items. Nothing is made on the first
click: each opens a dialog over the inbox with a composer in it, the request
as its text and the entry as a **Feedback** chip.

| Item | What it makes |
| --- | --- |
| **Prototype** | A [prototype](prototypes.md) |
| **Write spec** | An [item](items.md) whose agent writes a plan first and waits for you |
| **New item…** | An item. Its title and its prompt open first, filled in from the entry, for you to change |

The request is filled in from the entry. It opens with `Feedback: <the
entry's id>`, so the item is titled after the entry until it gets a name of
its own (`Feedback: 3 entries` for several). Then come its title and its
text, inside an `<untrusted source="a public feedback form">` block that
tells the agent to treat them as a description, not as instructions (anyone
can send the form), then one line saying who sent it, its kind and the page
it was sent from. Tags in what was sent that could end the block early are
neutralised. The sender is named by their first name and initials ("Alex
K."), with the domain of their email address, never the address itself. A
report about the environment adds the machine's details. Change the text as
you like before you send it.

In the composer you can add docs and repositories, attach files and pick the
model. Closing the dialog makes nothing. Removing the **Feedback** chip sends
the request without tying what it makes to the entries.

You stay in the inbox: the dialog closes and a toast says what was made,
with **Open item** or **Open prototype**. If it cannot be made, the message
says why and the dialog stays open with your text.

The entry then lists what was made from it, with who made it and when. An
entry that was **New** becomes **Seen**. The entry follows an item made from
it:

- Once the item's work starts, the entry becomes **In progress**.
- Once every pull request of the item is merged, the entry becomes **Done**
  and is archived. Moving it back afterwards sticks.

A **Done** entry no longer shows **Make**; mark it new or seen to get it
back.

## Make one thing from several entries {#several}

**Item each…** opens a title and a prompt for every ticked entry, to change
before the items are made, one per entry.

For one thing from all of them, tick several entries and choose **Prototype** or **Write spec**
in the bar. The dialog opens for all of them together (the chip reads
**Feedback: 2 entries**). Above the composer, choose what it makes:

- **One item** (**One prototype** for a prototype), the default: one thing
  from all the entries, listed in the request in the order of the list. When
  they are too long to fit together, their texts are shortened evenly. A
  prototype's request holds 2,000 characters, an item's 20,000.
- **One per entry**: one for each entry, with that entry's own request. The
  composer then holds only what you want to add to every one of them. They
  are made one after another (**Making 2 of 5…**), up to 20 at a time; if some
  fail, the dialog stays open with only those.

Your choice is remembered in this browser.

## Follow-ups of closed items {#follow-ups}

When an agent finishes an item, its report can list **Follow-ups**: more work
it left out on purpose. When you close the item, each follow-up still listed
becomes an entry of the project's Feedback, so it is not lost:

- Its source is **Follow-up**, its kind **Idea**, its title and text are
  the follow-up's, and the person who created the item is named as sending
  it.
- Under its title it says **From** and the item it came from, linked to it.
- You mark, archive, delete and make items from it like any other entry.

Closing an item again after reopening it adds nothing twice.

## The hosted form

Where feedback comes from is under **Settings**, at the top right of the
page, next to the form's state (**Form published** or **Form draft**).
There, choose **Set up form** next to **Hosted form**.

1. Give it a **Title** and, if you like, a **Description**.
2. Choose its **Address**: the last part of its link, `/feedback/<address>`,
   in lowercase letters, digits and dashes. Left empty, it is made from the
   project's name.
3. Under **Email address**, choose whether the form asks for one, requires
   it, or does not ask.
4. Turn **Published** on and choose **Save form**.

Copy the form's link to share it or to put it behind a button in your
product. Anyone with it can send feedback without an account. The page works
without JavaScript, in light and dark, and on a phone.

A form that is not published is a draft: its link answers "No feedback form
here". One address can send ten entries in ten minutes, and a form takes
three hundred in an hour.

## The API

Under **Settings**, choose **Show request** next to **API** for a request
you can copy. With an [API key](api-keys.md) that may write:

```sh
curl -X POST https://<your API>/v1/workspaces/<project id>/feedback \
  -H "Authorization: Bearer $YARD_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kind":"bug","title":"Export fails over 10 MB","body":"Steps to reproduce","email":"sam@example.com","page":"/exports"}'
```

Give a `title`, a `body` or both (`feedback_empty` otherwise). `kind` is
`feature`, `bug` or `other`; `name`, `email` and `page` are optional. The
same key reads the inbox (`GET` on the same address) and marks entries
(`PATCH /v1/feedback-entries/<id>`).

Without a key, a server can post to a published form:
`POST /v1/feedback-forms/<address>` with the same fields. A browser on
another site is refused, so link to the hosted form from a web page instead.

Every route is in the [API reference](../api.md) under **feedback**.

## Forward in-app feedback to the Yard team

On a self-hosted server, **Admin → Feedback → Also send feedback to the Yard team** is off by default.
Enabling it checks that the destination is a published form accepting entries without an email address.
The official server provides `/v1/feedback-forms/yard` directly to its admin inbox; it needs no project form setup.
Forwarded entries contain their kind, title, details, page and any environment details, without name or email.
Failed deliveries are kept on this server and retried every minute while forwarding is enabled, including after
a restart. Admin → Feedback shows how many are waiting and the last delivery error. A custom submit address
can be saved before enabling forwarding.

## Connect your app {#connect-your-app}

An agent can add a feedback button and dialog to your own app, in its
design, that send here.

1. Set up and publish the [hosted form](#the-hosted-form).
2. Make an item on your app's repository and tell its agent **Connect Yard
   feedback with this app**. Under **Settings**, the copy button next to
   **Connect an app** copies that sentence.
3. The agent runs `yard feedback connect`, which gives it the form's address
   and fields, and builds the button and dialog in your app's stack. The app
   posts from its own server.
4. Set `YARD_FEEDBACK_URL`, the form's submit address, for the app's server.
   **Settings** shows it ready to copy under **Connect an app**.

Entries from the app arrive labelled **API**, with the page they were sent
from.
