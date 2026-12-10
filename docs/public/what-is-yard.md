---
title: What Yard is
slug: what-is-yard
description: Yard is a shared workspace for a product team, with coding agents that work in their own containers and leave pull requests to review.
section: Start
order: 0
updated: 2026-12-09
covers:
  - apps/web/src/lib/marketing/content.ts
  - docs/architecture.md
---

Yard is a shared workspace for everyone working on a product. Each workspace
holds **docs** where people gather notes, images, files, links and
repositories, and edit them together in real time. When a piece of it is
ready to build, you pick what describes it, say what you want
and choose what comes back: a **project** whose coding agent gets that
context, works in its own container and ends with pull requests for someone
to review, a spec to edit first, a prototype, or a research project that
answers a question in a doc of its own.

## The parts

- **Organizations** hold people, settings, computers and storage. You belong
  to one or more and switch between them from the top of the sidebar.
- **Workspaces** live inside an organization. Each one has its own docs,
  prototypes, projects, canvas, files, history and members.
- **Docs** are the pages of a workspace: text with blocks placed in it,
  which gather what a piece of work needs.
- **Blocks** are what sits in a doc or on a canvas: notes, images, files,
  links, repositories and projects.
- **Projects** are pieces of work handed to an agent. A project starts from
  a spec (a note describing the goal and its acceptance criteria), runs in
  its own container with a worktree of each repository on its own branch,
  and finishes with a push and pull requests.
- **Computers** are the machines that do the work: a server, a cloud VM or a
  desktop with a GPU you register, or one Yard provides. Files, containers,
  terminals and agents live on the computer; the website and the API never run
  your code.
- **Agents** are Claude Code, Codex and Cursor, with Grok as Experimental.
  Each person signs in with their own account, and agents only ever run inside containers.
  An agent can call another agent, also on another computer, and its work streams into the same
  chat ([Agents calling agents](projects/agents-calling-agents.md)).
- **Mods** are everything past the core: Yard's own features (actions, monitors, plan, prototypes
  and more) are mods you can turn off, and you can add one from GitHub, have an agent make one, or
  keep one in a project's `.yard/mods` folder. See [What a mod is](mods/mods.md).

## What makes it different

- **Everything is files with history.** Docs, canvases, specs, notes and
  uploads are files under git on the computer. You can see who changed what
  and revert anything.
- **Your machines, your storage.** Register your own computers and keep files
  in your own Cloudflare R2, Amazon S3 or Google Cloud Storage bucket.
- **Agents never push.** You push branches and open, review and merge pull
  requests from Yard, and they are made as you.
- **Agents ask when they are missing context.** Questions show up in the
  project's chat as a short form, and the person who started the work is
  told.

## Where to go next

- **Start:** [getting started](getting-started.md) sets up an organization
  and your first workspace.
- **Install:** [the `yard` CLI](install/cli.md) and [connecting a
  computer](install/runner.md).
- **Mods:** [what a mod is](mods/mods.md), [mods by Yard](mods/by-yard.md),
  [make one with AI](mods/make-with-ai.md) and the [mod reference](mods/reference.md).
- **Features:** [Everything](features/everything.md), [docs, prototypes and canvases](features/canvas.md), [notes](features/notes.md),
  [files](features/files.md), [link blocks](features/link-blocks.md),
  [repositories and git](features/repositories-and-git.md), [projects and
  specs](features/projects-and-specs.md), [agents](features/agents.md),
  [chat](features/chat.md), [terminals](features/terminals.md), [canvas and
  context](features/groups-and-contexts.md), [history](features/history.md),
  [sharing and roles](features/sharing-and-roles.md),
  [comments](features/comments.md), [API keys](features/api-keys.md),
  [storage](features/storage.md), [feedback](features/feedback.md),
  [a workspace's feedback](features/feedback-inbox.md),
  [research projects](features/investigations.md),
  [prototypes](features/prototypes.md), [monitors](features/monitors.md),
  [stats and Insights](features/stats.md) and [apps](features/apps.md).
- **Tutorials:** [canvas basics](tutorials/canvas-basics.md), [your first
  project](tutorials/first-project.md) and [pointing an agent at
  blocks](tutorials/pointing-agents.md), each with a demo you can try on the
  page.
- **Reference:** the [API](api.md), the [CLI](reference/cli.md) and the
  [hotkeys](reference/hotkeys.md).
- **Examples and tips:** [example uses and prompts](examples.md) and
  [tips](tips.md).
