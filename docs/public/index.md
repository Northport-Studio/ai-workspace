---
title: What Yard is
slug: index
description: Yard is a shared canvas for a product team, with coding agents that work in their own containers and leave pull requests to review.
section: Start
order: 0
updated: 2026-10-03
covers:
  - apps/web/src/lib/marketing/content.ts
  - docs/architecture.md
---

Yard is a shared workspace for everyone working on a product. Each workspace
is a **canvas** where people put notes, images, files, links and
repositories, and edit them together in real time. When a piece of it is
ready to build, you select the blocks that describe it and start a
**project**: a coding agent gets that context, works in its own container
and ends with pull requests for someone to review.

## The parts

- **Organizations** hold people, settings, runners and storage. You belong
  to one or more and switch between them from the header.
- **Workspaces** are the canvases inside an organization. Each one has its
  own files, history, members and chat.
- **Blocks** are what sits on a canvas: notes, images, files, links,
  repositories, groups and projects.
- **Projects** are pieces of work handed to an agent. A project starts from
  a spec (a note describing the goal and its acceptance criteria), runs in
  its own container with a worktree of each repository on its own branch,
  and finishes with a push and pull requests.
- **Runners** are the machines that do the work: a server, a cloud VM or a
  desktop with a GPU you register, or one Yard provides. Files, containers,
  terminals and agents live on the runner; the website and the API never run
  your code.
- **Agents** are Claude Code, Codex and Cursor. Each person signs in with
  their own account, and agents only ever run inside containers.

## What makes it different

- **Everything is files with history.** The canvas, specs, notes and
  uploads are files under git on the runner. You can see who changed what
  and revert anything.
- **Your machines, your storage.** Register your own runners and keep files
  in your own Cloudflare R2, Amazon S3 or Google Cloud Storage bucket.
- **Agents never push.** You push branches and open, review and merge pull
  requests from Yard, and they are made as you.
- **Agents ask when they are missing context.** Questions show up in the
  project's chat as a short form, and the person who started the work is
  told.

## Where to go next

- [Getting started](getting-started.md): sign up, set up an organization and
  open your first workspace.
