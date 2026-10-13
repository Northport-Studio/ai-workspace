---
title: A workspace's feedback
slug: features/feedback-inbox
description: Collect feedback for your own product in a workspace, through a hosted form and the API, and work through it in one inbox.
section: How-to
group: Work together
order: 18
updated: 2026-10-13
covers:
  - apps/api/src/v1/feedback-inbox.ts
  - apps/api/src/lib/feedback-inbox.ts
  - apps/api/src/lib/feedback-form-page.ts
  - apps/api/src/db/schema/feedback.ts
  - apps/api/src/lib/containers.ts
  - packages/shared/src/contract/feedback.ts
  - apps/web/src/lib/feedback/inbox.svelte.ts
  - apps/web/src/lib/feedback/made.ts
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/feedback/**
---

Every workspace has a **Feedback** page: an inbox for what people tell you
about your product. Entries reach it through a hosted form anyone can fill
in, and through the API from your own product or support tool. On your own
Yard instance it can also take what people send with Yard's Feedback
button.

This page is about feedback you collect. To send feedback about Yard
itself, see [feedback](feedback.md).

## Open it

In a workspace, choose **Feedback** in the sidebar. Everyone who can open
the workspace can read the entries. Marking, archiving, deleting, making
something from an entry and the setup need edit access.

## Work through the inbox

Each entry shows its state, where it came from (**Form**, **API** or
**Yard app**), its kind (**Idea**, **Problem** or **Other**), who sent it,
when, and the page it was sent from when that is known.

- **Mark seen** when you have read it and **Mark done** when it is dealt
  with. **Mark new** puts it back.
- **Archive** takes it out of the inbox. It stays under **Archived**, where
  **Unarchive** brings it back.
- **Delete** removes it for everyone in the workspace. This cannot be
  undone.

Above the list, **All**, **New**, **Seen**, **In progress** and **Done** say
how many entries of the list are in each state: **All 6**, **New 3**,
**Seen 1**, **In progress 1**, **Done 1**. Choose one to show only the entries in that state, and **All**
to show them all again. The filter stays when you switch between the inbox
and **Archived**, and an entry that changes state leaves the filtered list
at once.

Next to **Seen** and **Done** the entry says who marked it and when:
**Seen by Alex Kim, 2 hours ago**. An entry done because a project made
from it was started says so: **Done when Alex Kim started Export over
10 MB**.

## Work through several entries at once {#bulk}

Tick the checkbox in front of each entry, or **Select all** above the
list (with a state chosen, it ticks only the entries shown). A bar appears under the list with the number selected and:

- **Mark new**, **Mark seen** and **Mark done**, for all of them. Each
  entry records you as the one who marked it; an entry that already had
  that state keeps who marked it.
- **Archive** (in the inbox) or **Unarchive** (under **Archived**): they
  leave the list together.
- **Prototype**, **Write spec** and **Start work**, which make one thing
  from all of them ([below](#several)).

The same is `PATCH /v1/workspaces/<id>/feedback` with `ids` (up to 500)
and a `status`, `archived` or both. Ids of entries in another workspace
are left out of the answer.

## Make something from an entry {#actions}

Each entry has three buttons that turn it into work. Nothing is made on
the first click: each opens a step where you check the request and choose
what the agent should read.

| Button | What opens | What it makes |
| --- | --- | --- |
| **Prototype** | The context picker, with the request above the boards | A [prototype](prototypes.md) block on a board |
| **Write spec** | The project dialog on **Spec first** | A [project](projects-and-specs.md) whose agent drafts spec.md and waits for you |
| **Start work** | The project dialog on **Start right away** | A project whose agent starts on it at once |

The request is filled in from the entry: its title, its text, then one
line saying who sent it, its kind and the page it was sent from. The
sender is named by their first name and initials ("Henrik S."), never
their last name, with the domain of their email address, so the agent
knows which organisation or product it came from. Their email address
itself is never put in: without a name, only its domain is. Yard's own
feedback names its page with Yard's domain in front ("useyard.app/…"). A report
about the environment adds the runner's details. Change the text as you
like before you confirm.

- In the project dialog, **Edit context** adds blocks from any board and
  tab. You also choose the repositories, attach files, pick the model and
  can still switch between **Spec first** and **Start right away**.
  **Cancel** makes nothing.
- For a prototype, select the blocks it should be made from and choose
  **Build prototype**. It is made on the tab most of those blocks are on
  and joined to the ones on that tab; with none selected, on the first
  tab of the first board.

Your pinned blocks go along, as with every request.

After **Start work** you stay in the inbox, to go on with the next entry:
a message names the project, with **Open project** to go to it. After
**Write spec** the project opens, since its spec waits for your review.

The entry then lists what was made from it, with who made it and when:
**Project: Export over 10 MB**, **Prototype on Board 1**. Each is a link
to the project or to the block on its board. Something deleted since is
listed as removed. An entry that was **New** becomes **Seen**.

A project made from an entry shows its state next to its link, as the
sidebar reads it: **Working**, **Needs input**, **Needs push**,
**Needs PR**, **Mergeable**, **Merged**. The entry follows the project:

- Once the project is started and its worktrees are set up, the entry
  becomes **In progress**, marked by whoever started it (**Write spec**
  and **Start work** start it at once; a project created without starting
  is started by its first message or spec edit).
- Once every pull request of the project is merged, the entry becomes
  **Done** and is archived. Moving it back afterwards sticks.

While an entry is not done, the buttons stay, so it can lead to a
prototype first and a project after. A **Done** entry no longer shows
**Prototype**, **Write spec** and **Start work**; mark it new or seen to
get them back. The selection bar hides them too when every selected entry
is done.

## Make one thing from several entries {#several}

When several entries ask for the same thing, or belong in one piece of
work, tick the checkbox in front of each. A bar appears under the list
with the number selected and the same three buttons: **Prototype**,
**Write spec** and **Start work**. Each opens the same step as on a single
entry, for all the selected entries together, and makes one prototype or
one project.

The request starts with a line saying how many entries it holds, then
lists them, numbered in the order of the list, each as it would read
alone. When the entries are too long to fit together, their texts are
shortened evenly; the titles and the sender lines stay. A prototype's
request holds 2,000 characters, a project's 20,000. Change the text as
you like before you confirm.

Every selected entry then lists what was made, and each that was **New**
becomes **Seen**. **Clear** unticks them all. The selection is for the
list you are looking at: it is dropped when you switch between **Inbox**
and **Archived**.

## The hosted form

Under **Where feedback comes from**, choose **Set up form**.

1. Give it a **Title** and, if you like, a **Description** that says what
   you want to hear about.
2. Choose its **Address**: the last part of its link, `/feedback/<address>`,
   in lowercase letters, digits and dashes. Left empty, it is made from the
   workspace's name.
3. Under **Email address**, choose whether the form asks for one, requires
   it, or does not ask. A form that does not ask does not keep one.
4. Turn **Published** on and choose **Save form**.

**Copy link** gives you the link to share or to put behind a button in your
product. Anyone with it can send feedback without an account: what it is
about, a title (optional) and details, and their name and email address if they give
them. The page works without JavaScript, in light and dark, and on a phone.

A form that is not published is a draft: its link answers "No feedback
form here". Turn **Published** off to stop taking entries without losing
the form or what was sent.

One address can send ten entries in ten minutes, and a form takes three
hundred in an hour.

## The API

Choose **Show request** next to **API** for a request you can copy.

With an [API key](api-keys.md) that may write, add an entry to the
workspace:

```sh
curl -X POST https://<your API>/v1/workspaces/<workspace id>/feedback \
  -H "Authorization: Bearer $YARD_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"kind":"bug","title":"Export fails over 10 MB","body":"Steps to reproduce","email":"sam@example.com","page":"/exports"}'
```

Give a `title`, a `body` or both: an entry with neither is refused
(`feedback_empty`), and one without a title is listed by the start of its
`body`. `kind` is `feature`, `bug` or `other`; `name`, `email`
and `page` are optional. The same key reads the inbox
(`GET` on the same address) and marks entries
(`PATCH /v1/feedback-entries/<id>`).

Without a key, a server can post to a published form:
`POST /v1/feedback-forms/<address>` with the same fields. This is for your
own backend; a browser on another site is refused, so link to the hosted
form from a web page instead.

Every route is in the [API reference](../api.md) under **feedback**.

## Yard's in-app feedback in a workspace {#yard}

On an instance you run, what people send with the Feedback button, an
agent's suggestion card or `yard feedback` goes to the admin inbox. An
instance admin can have it arrive in a workspace as well, and work on it
there next to the feedback from their own form and API.

1. Open **Admin**, then **Feedback**.
2. Under **Also send to a workspace**, choose the workspace it should go
   to. The list has the workspaces you have edit access to.
3. Choose **Connect** and confirm.

Only instance admins see this setting. A workspace's own Feedback page
does not show or change it.

From then on every new item also arrives in that workspace, labelled
**Yard app**, with the sender's name and email address, the page, and the
runner's details when it has them. What is in the admin inbox at that
moment is brought along; what is archived there stays there.

In the admin inbox, each item then has **Open in workspace**, which opens
the workspace's Feedback page at that entry. Projects and prototypes are
made there, with the [buttons on the entry](#actions); the admin inbox
lists what was made from an item as links, so you see it is being worked
on.

An item has one state: marking or archiving it in the workspace does the
same in the admin inbox, and the other way round. Deleting the entry in
the workspace leaves the item in the admin inbox.

Everyone who can open the workspace can read these entries, so choose a
workspace whose members may see who sent what. Only one workspace is
connected at a time: choosing another and **Move here** moves it.
**Disconnect** stops new items arriving; the entries already there stay.
