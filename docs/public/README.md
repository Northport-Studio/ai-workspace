# Product docs

The documentation people read at `/docs` on the website, as Markdown. The
web app reads every `*.md` file under this folder except this one at build
time (`apps/web/src/lib/docs/docs.ts`) and renders it into a static page:
`features/canvas.md` at `/docs/features/canvas`. The API reference at
`/docs/api` is generated from the API's OpenAPI document; `api.md` is its
introduction.

`/docs` itself is the hub: a search field, popular tasks, and a card per
topic (Get started, Projects and agents, Context, Mods, Computers,
Self-hosting, Reference and the rest) listing every page in it. The topics
and their pages, in reading order, are `TOPICS` in
`apps/web/src/lib/docs/topics.ts`; the sidebar is grouped the same way. A new
page goes in a topic there, or the build stops and names it.

## Who the pages are for

Product docs are for people using Yard: members, viewers and an
organization's own admins (roles, API keys, integrations, their own
computers). Hosting, instance administration (the **Admin** pages, the
`admin` API scope, `/v1/admin`, server environment variables) go in
`docs/hosting.md`, not here. Write from the user's side: "Feedback you send
goes to the Yard team", not what an instance admin sees.

## Front matter

| Field | Meaning |
| --- | --- |
| `title` | The page heading, the sidebar entry and the window title. |
| `slug` | The page's path under `docs/public` without `.md`; must match the file. |
| `description` | One sentence for search engines and link previews. |
| `section` | The kind of page, in Diátaxis terms: `Start`, `Tutorials`, `How-to`, `Reference` or `Install`. Search shows it; the sidebar groups by topic (`topics.ts`). |
| `group` | How-to pages only: the task they help with, `Plan in docs`, `Run a project`, `Work together`, `Connect and configure` or `Examples and tips`. |
| `order` | A whole number; pages in a section are listed by it. |
| `updated` | `YYYY-MM-DD`: when the page was last checked against the code. |
| `covers` | A list of repository paths or globs: the code the page describes. |

```markdown
---
title: The canvas
slug: features/canvas
description: Blocks, selection, groups and moving around the canvas.
section: How-to
group: Plan in docs
order: 1
updated: 2026-10-03
covers:
  - apps/web/src/lib/canvas/**
---
```

A missing or malformed field fails the build, with the file named.

## Body

Plain Markdown (no HTML). `##` and `###` headings make the "On this page"
list; a heading gets an id from its text, or an explicit one with
`## Groups {#groups}`.

Link to another page by its file, relative to this one:
`[the canvas](../features/canvas.md#groups)`. A link to a page that does not
exist fails the build.

Code blocks next to each other that each name a tab after the language
(`sh tab="Windows"`) are one block with a tab per system, the first showing:

````markdown
```sh tab="macOS and Linux"
curl -fsSL https://api.useyard.app/install.sh | sh
```

```sh tab="Windows"
irm https://api.useyard.app/install.ps1 | iex
```
````

A live block is a fenced block whose language is `demo` followed by its id.
The demos run on sample data in the page; `desktop-downloads` is live, the
desktop app's downloads read from this Yard's public releases:

````markdown
```demo canvas-select
```
````

The demos live in `apps/web/src/lib/docs/demos/`; an unknown id fails the
build.

## Keeping pages current

`bun run check:docs` reads every page's `covers` and warns when any covered
file changed in git after the page's `updated` date. A `covers` entry that
matches no file is an error. When a change alters what a page describes,
update the page and its `updated` date in the same change (AGENTS.md).
