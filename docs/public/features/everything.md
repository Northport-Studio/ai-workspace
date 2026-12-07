---
title: Everything
slug: features/everything
description: One page for everything in a workspace — projects, docs, files, chats, charts, tasks, folders and what mods add — with filters, folders that link without moving, and a selection that works across kinds.
section: How-to
group: Plan in docs
order: 2
updated: 2026-12-07
covers:
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/everything/**
  - apps/web/src/routes/(app)/[[]org]/w/[[]workspace]/files/**
  - apps/web/src/lib/everything/**
  - apps/web/src/lib/files/files-list.svelte.ts
  - apps/web/src/lib/files/FilesList.svelte
---

**Everything**, at the top of the sidebar, lists everything in the workspace
on one page: projects, docs, prototypes, sheets, uploads, repositories, chats,
monitors, charts, tasks, folders, and the kinds a [mod](../mods/mods.md) adds (a Jira
mod's issues, say). It replaced the Files and Search pages: their old links open
Everything with the same file or search.

## Finding something

- **Kind**: the chips above the list (All, Projects, Docs, Files, Chats,
  Monitors, Charts, Tasks, Folders, and one per mod kind), each with how many
  there are. Chats and monitors are read as [entities](entities.md).
- **Status**, **Person**, **Date** and **Project** narrow it further;
  **Clear filters** puts them back.
- **Sort** by recent, name or status.
- **Search** matches titles at once and the text inside docs, files and
  messages a moment later.

With the **Files** chip on, files show as a tree of their folders. **Browse
folders** opens the workspace's files with an editor, as the Files page did; see
[Files](files.md#files-page).

A link can set these: `everything?kind=files`, `everything?q=hero`,
`everything?person=Sam`.

## Opening

Click a row to open it. `⌘`-click (Ctrl-click) opens it beside the page you
are on, in a new tab for now.

## Folders

A folder links things without moving them: a doc can be in a folder and still
in its project. Select rows, choose **Move to folder**, and pick a folder or
name a new one. Opening a folder lists only what it links.

## Selecting across kinds

Select rows of any kinds together. The bar at the bottom shows only what every
selected thing supports: **Open**, **Add to chat**, **Add to a project**,
**Move to folder**, **Keep in tray**, and the actions mods offer for those
kinds. A mod's action over several things shows them first, then runs once for
all of them.

## The tray

**Keep in tray** puts things in the tray, a chip at the bottom right of every
page. They stay there while you go elsewhere (and after a reload), so you can
gather things from several pages, then **Add to chat** or **Start a project**
with all of them. **Clear** empties it.

## From anywhere: ⌘K

`⌘K` (`Ctrl+K`) searches everything, files included, from any page. The chips
at the top (All, Projects, Files, Docs, Chats, People, Actions, Mods) show how
many of each match; a `/` prefix picks one as you type (`/f hero`,
`/people sam`). What changed recently, and what is in the project you have
open, goes first.

| Key | Does |
| --- | --- |
| `↑` `↓` | Move |
| `↵` | Open |
| `⌘↵` | Open in a new pane |
| `⇥` | Add to the chat |
| `⌥↵` | Show what can be done with it (open, add to the chat or the tray, start a project, copy its link) |

**Search everything for …**, the last action, opens Everything with what you
typed.

Mods can add their own views to the page (the `everything.view` slot).
