---
title: Pages
slug: features/pages
description: Reports, pages and dashboards an agent writes under a project's pages/ folder, shown rendered with versions, comments pinned to places and a private link behind Yard's sign-in.
section: How-to
group: Run a project
order: 22
updated: 2026-11-13
covers:
  - apps/web/src/lib/pages/**
  - apps/web/src/routes/(app)/p/**
  - apps/api/src/lib/pages/**
  - apps/api/src/v1/pages.ts
  - apps/runner/src/pages/**
  - packages/shared/src/pages.ts
  - packages/shared/src/contract/page.ts
  - packages/shared/ui/page-card.ts
---

When an agent writes something for people to read (a security review, a
findings list, a dashboard with charts), it writes it as a file in the project:
`pages/<name>.html` or `pages/<name>.md`. Yard shows it rendered, keeps a
version every time it is saved, lets people comment on places in it, and gives
it a private link that opens only behind Yard's sign-in. Nothing goes to
claude.ai or anywhere else outside the workspace.

## The Pages tab

A project with at least one `.html`, `.htm` or `.md` file under `pages/`
(subfolders included) has a **Pages** tab between **Changes** and **Files**,
with the number of pages. Each row shows:

| Column | What it says |
| --- | --- |
| Page | The title (the HTML `<title>` or first `<h1>`, the Markdown's first `#` heading, else the file name) and the path |
| Version | The latest version, when it was saved and by whom (the agent, or the person who saved it) |
| Comments | Open threads, or how many were resolved, or **None** |
| Shared | **Workspace**, **People** or **Only here** |

The **⋯** menu opens the page, shares it, shows its versions, or shows the file
in **Files** (pages are ordinary files there too). The list updates by itself
when a page is saved.

When an agent links a page in its reply (`[Security review](pages/security-review.html)`),
the chat shows a card with its title, path, version and open comments; it opens
the page in the Pages tab.

## A page, rendered

A page opens in a frame on a host of its own (`pages-<project>-<id>.<preview
domain>`), never on Yard's own address. The page's own inline scripts run, so
charts and tables work, but it cannot load anything from another site or send
anything anywhere: scripts, styles, fonts and pictures load only from the
page's own folder, and every request out (`fetch`, a form) is blocked. It
cannot read Yard's cookies or call Yard.

The bar above it has the title and path, the version picker, **Comments**,
**Open** (the page in a tab of its own, signed in) and **Share**. Markdown pages
are shown as formatted text; HTML written inside Markdown is shown as text.

## Comments pinned to the page

Press **Comment on the page** and click a place, or select some text: a new
comment opens beside the page, pinned there. Pins are numbered on the page and
in the panel; clicking either one shows the other. Threads are answered,
resolved and reopened as other [comments](comments.md), live for everyone who
has the page open.

A comment is made on the version shown and stays there: on a later version it
says **on v3**. Write `@` and an agent's name in a comment (`@Claude Code`) and
the thread goes to your chat of the project, with the page, its version, where
it is pinned and the words there; the thread then says **Sent to the project
chat**, and the agent answers in the chat and in the thread
(`yard comments list` shows page threads with their pins).

## Versions

Every save of the file is a version: a commit of the project's history that
changed it, kept a few seconds after the last write (and at the end of every
agent turn). The version picker opens **Versions**: each with its number, when
and by whom. Pick an older one and the latest is shown with what changed since
marked: added paragraphs, rows and headings in green, changed ones in yellow
with the removed words struck through. **Whole page** shows the older version as
it was. Editors can **Restore v3**, which saves it again as the newest version;
nothing is lost.

## Sharing behind sign-in

**Share** gives the page a link, `https://<yard>/p/<id>`, that only ever opens
behind Yard's sign-in:

| Who can open it | |
| --- | --- |
| People in this workspace | Anyone who can see the workspace reads it and comments on it. |
| Only people I add | Those people too, and the members of the organization you pick, even without the workspace: they see this page and its comments, and nothing else. |
| Only this project | No link: the page shows in the Pages tab only. A new page starts here. |

**Which version**: **Always the latest**, or **Keep it at v4**, which keeps
showing v4 while the agent goes on saving. Editors share; viewers see how a page
is shared. Taking someone off the page closes it to them at once.

## Where agents put pages {#setting}

**Workspace settings › Agents › Pages agents make** (owners change it):

- **Keep them in the project** (the default): agents are told to write
  reports, pages and dashboards under `pages/`, and never to publish them on
  claude.ai.
- **Let agents publish on claude.ai too**: Claude Code may also use Artifacts
  and Claude Docs, which live on the agent account's claude.ai, outside the
  workspace.

**Turn off claude.ai Artifacts and Claude Docs in boxes** (on by default)
starts Claude Code without those tools at all, so nothing leaves by mistake.
