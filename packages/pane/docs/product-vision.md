# The product this system is for - notes

The owner's thinking, collected on 2026-12-29. These are notes on ideas, not a spec, and they will not be kept up to
date. The design system (Pane, see [decisions.md](decisions.md)) is the actual deliverable; this doc explains what it
must be able to carry.

## Why

- The owner likes building productivity tools and uses them for their own work and for clients. They built **Yard**
  over the past year, before that a studio dev tool for Northport Studio, and now **Shed**. **Internalize** is their
  healthcheck and monitoring platform.
- There are too many separate tools. The owner would rather own one, where things link to each other and they mostly
  own the data.
- The honest risk: the scope is huge, and it is "already too complicated and big". The design system's job is to keep
  that manageable: one set of rules, so every new app looks and works like the rest.

## What it is

One connected app that merges Yard, Shed, Internalize and the tools the owner would otherwise buy. It is for their own
projects, Northport Studio and its clients, and private projects. It is "a JARVIS, but also anything". It is mainly
for the owner and their team; selling it is not the main goal, though Yard is the part companies could buy.

### Main idea: structure and interoperability

- **Everything is an object**: org, folder, file, repo, branch, project, agent, automation, issue, doc, message,
  prototype, app, machine, person. Every object can be linked, mentioned, commented on and given feedback, and dragged
  from one app into another. It works a bit like an ECS: apps are views over shared objects.
- **Hierarchy: org -> projects -> items.**
  - **Org**, for example Northport Studio. It has the linked GitHub org, members, machines/runners, agents,
    integrations and stored logins, named secrets and billing. The Inbox, Chat, People, Agents and Machines are
    shared across the whole org. Org home is the overview of all projects.
  - **Projects**, for example Yard, Shed, Ferry (game #1) and client work. The project is the ground everything else
    is grouped by. Each has a key, a colour dot and its own issues with boards, any number of repos (0..n) with their
    worktrees and branches, prototypes, docs, files, automations, hosted apps, runs and a project channel. It gets
    access to org resources (machines, agents, named secrets) as needed.
  - **Items** carry their project key (SHED-41, YARD-142, FERRY-7). Mentioning another project's item is normal, and
    the chip shows which project it belongs to.
  - **Context switching:** the project is a scope in the shell, not a separate place. Pick "Shed" once and Items,
    Docs, Files, Automations and Apps all stay on Shed until you change it (Cmd+P). "All projects" groups every list
    by project. Breadcrumbs read Northport Studio / Shed / Items / SHED-41.
  - Automations can belong to the org (daily research into the inbox) or to a project (the nightly Ferry build).
- **Flow:** open the app -> the org is linked to GitHub -> add folders, files, agents, people -> create projects, then
  attach any number of repos to them if they need code (each attached repo gets worktrees on its own branches).
- **Agents everywhere.** In any app you can ask an agent to do the work: build, research, write, fix, create an
  automation, build an integration, make a prototype, run tests. There is no single house agent: the agents are the
  models the org connects (Claude, Codex, Grok, Cursor and others), picked per run.
- **Work is agentic, not Jira.** Items are work agents mostly do and people steer. Items are grouped by what needs a
  person (review, answer, approve), what agents are working on, what is queued and what is planned. An item opens
  conversation-first: the plan, the outputs (diff, preview, recording) and the chat. Code is edited in the item's
  worktree, or in Files for any file. Moving an item by hand is only a status change; an agent starts only from an
  explicit **Start work** button (on planned items and on docs). **Ask Claude** (or another agent) sits in the top
  bar of every app and opens a chat panel on the right that sees what is on the page.
- **Everything is files.** Storage is the backbone. Each project is a folder of plain files (recordings, assets,
  builds). Yard's objects live in the project's hidden `.yard/` folder (shown with "Hidden files"), since each has
  its own page: `.yard/docs/recorder-spec.ydoc/` (Markdown), `.yard/prototypes/onboarding.yproto/` (whatever the
  prototype needs: HTML pages, images, video or audio), `.yard/items/SHED-41.item/` (Markdown, attachments, worktree
  link), `.yard/automations/nightly-playtest.flow/` (flow.yaml plus scripts) and `.yard/repos/`. Each bundle keeps its
  own meta (chat, runs, comments) in `.meta/`. `.doc` is left to Word. Opening one shows its own view; **Raw** shows
  the files and lets you edit them. Logins and cookies stay in the vault, referenced by name.
- **Machines.** Storage syncs between the org's machines. Primary machines always keep a full copy (unless they run
  out of space); the others keep files on demand. Sync between your own machines is free; **Yard Cloud** backup is a
  paid add-on.
- **Agents with several accounts.** The org can connect more than one account of the same model (for example
  Claude - Personal Pro and Claude - Team Max) and picks one per run.
- **GitHub per person.** Each member links their own GitHub account; repos are added through it (or the org's app),
  so different people can attach different repos to a project. A repo can be limited to people whose own GitHub
  account has access. Public repos can be added read only, or to contribute through a fork (open-source work).
- **Composers take attachments** everywhere: files, images and linked objects.

### Where things run

- **Local by default**: install the app and it runs on your own machine.
- **Remote when wanted**: open it on the web or on a remote machine, so agentic development can run there.
- **Host runner**: a connected machine runs builds, agents and quick hosted apps and demos, persistent to some degree,
  so demos can be shared fast.
- **Local dev matters.** Yard already works for game dev, but the result cannot be playtested or run locally. Shed was
  a test of that; ideally this app replaces Shed, so Shed is not a product on the site. The UI must support running
  and playtesting locally while development stays collaborative.
- The UI always shows where something runs (Local - machine / Remote - box / Web) and lets you move it.

## Apps in it (now and later)

| App | What it does |
|---|---|
| **Inbox** | One inbox that every tool, automation and agent can post into. Each item shows an overview of what it is about and has a chat inside it. The owner's favourite part. |
| Projects / Yard | Projects, worktrees, branches (edit existing ones), specs, prototypes, canvases, tests, reviews |
| Code editor | The file explorer is a full IDE when needed: syntax highlighting, tabs, a terminal, agent diffs (Monaco/VS Code level) |
| Files / storage | Org and project storage, uploads, local disk and remote boxes, linked to everything |
| Repos | Repo management, branches, worktrees |
| **Automations** | Like Zapier, but agentic. Jobs built by an agent or by hand. Triggers: schedule, webhook, event, manual. Steps: HTTP calls, scripts, agent calls, formatting, notifications. Stored logins with cookie retention. "Build an integration for X" makes the agent write and test a script. Healthchecks (Internalize) become one kind of automation. Example: daily agentic research on a topic -> script -> format -> webhook -> inbox. |
| Chat | People and agents, channels and DMs, objects shared into threads |
| Docs | A docs editor with linked objects, comments and embeds |
| Issues | An issue tracker that agents can work on |
| Apps / hosting | Quick apps and demos run on the host runner |
| Later | CMS, CRM, a database viewer, a books library, a video editor (agentic: "make this video" in a chat), anything else. Each app is a module or child app in the same shell. |

## What this asks of the design system

- One shell (rail, sidebar, main, agent panel, status bar with run location) that every app plugs into.
- One object chip, one hover preview, one drag-to-link and one drop target, shared by every app.
- One comment and feedback pattern that attaches to any object.
- An agent run card (steps, tool calls, tests) that can appear anywhere.
- Dense, clear, soft, light and dark; desktop and phone.
- Marketing pages: the same base, but with room for variation (custom home pages, mega menus).

## Open questions (for later)

- How much of Yard should be rebuilt first, and what does "Yard" become: the shell, or one app inside it?
- Where exactly the line falls between Shed and the host runner.
- Data ownership: what lives locally, what syncs, and what clients can see.
