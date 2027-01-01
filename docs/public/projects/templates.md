---
title: New project and templates
slug: projects/templates
description: Make a project with the New project dialog, start it from a template such as Client website, and save your own templates.
section: How-to
group: Run a project
order: 3
updated: 2026-12-30
covers:
  - apps/web/src/lib/project-new/**
  - apps/api/src/lib/project-templates.ts
  - apps/api/src/lib/template-sites.ts
  - apps/api/src/v1/project-templates.ts
  - apps/api/src/v1/projects.ts
  - apps/web/src/lib/org-home/org-home.ts
  - templates/client-website/**
---

A project groups items, docs, files, prototypes, automations and apps. Repositories are optional: a project can
have none, one or many. A template says what a new project starts with.

## Open New project

Any member of the organization can make a project. Open the dialog in any of these ways:

- **New project** on the organization's home.
- The **New** menu on the organization's home: **Blank project**, **From template…**, **With repos…** (opens
  on the repos step) or **Duplicate…**.
- **New project** in the command palette, or `⌘⌥N` from anywhere in the organization.

## Fill it in

The dialog has four parts. On a phone they are steps: **Basics**, **Parts**, **Repos**, **Access** and **Review**.

1. **Name**, **Key**, **Template** and **Runs on**.
   - The key is 2 to 6 capital letters or digits, starting with a letter. Items get it as their prefix:
     `GULL-1`. Yard suggests one from the name. A key that is taken says which one is free, with **Use it**.
   - **Runs on** is the machine the project lives on: its files, worktrees and agents are there. If no machine
     is online, the dialog says so, with **Connect a machine**. See [Machines](../computers/machines.md).
2. **What the project has**: tick the parts it starts with. A template ticks its own; you can change them at any
   time.
3. **Attach repos**: tick the organization's repositories to attach, and the branch each worktree takes (empty is
   the repository's default branch). The first one you tick is the project's main repository. With no
   repositories in the organization yet, **Connect GitHub** opens the settings for it.
4. **Access to org resources**: the machines, agent accounts and secrets the project may use. See
   [Access to org resources](grants.md).

Beside the form, **Will be created** lists what the project gets, and **Gets access to** what it may use. The
foot sums it up ("6 parts · 2 repos · 8 grants"). **Create project** (`⌘↵`) makes it.

Everything is made at once: if one thing fails, nothing is made. Then the project's folder is set up on its machine
and each repository is cloned. A clone that fails is marked on the repository ("Clone failed"), and the project
stays as it is.

### The parts

| Part | What it makes |
| --- | --- |
| **Items** | Items, with Board and Backlog. |
| **Docs** | Docs, with the template's pages. |
| **Files** | A files folder. |
| **Prototypes** | Prototypes. |
| **Channel** | A channel under Projects in Chat. |
| **Automations** | Automations. |
| **Hosted app** | A hosted app. |
| **Photos** | Photos. |

A blank project starts with **Items**, **Docs**, **Files** and **Channel**.

## The built-in templates

| Template | What it starts with |
| --- | --- |
| **Blank** | Every part, nothing in it yet. |
| **Game with nightly builds** | A new `game` repository, a **Nightly build** automation at 03:00, and the items "Playable first level" (a goal) and "Set up the nightly build". |
| **Client website** | A new `site` repository with the Northport Studio page (below), a hosted app, and the items "Agree the site map with the client" and "First version live" (a goal). |
| **Client project (no code)** | Items, docs, files and a channel for work with a client, no repositories, and the item "Kick-off with the client". |

The dialog can only attach repositories the organization already has. A template's new repositories and forks
are listed under **Will be created** as waiting for the project's settings: you make them there afterwards.

### The Client website template {#client-website}

A project made from **Client website** gets a static web page in `site/` as soon as its machine has set it up: the
Northport Studio home page. It is plain HTML, CSS and JavaScript with no build step, made with Pane, Yard's design
system, and its own brand layer in `brand.css`. Change it to the client's brand and content, and deploy it as is
with [Apps](../features/apps.md).

The page has an enquiry form. It posts to the URL in the form's `data-form-url`: point it at the project's
[feedback form](../features/feedback.md). Until it has a URL, the form only shows what it would send.

## Your organization's own templates

An organization's own templates are listed after the built-in ones. Organization admins make and delete them
with the API:

- `POST /v1/orgs/{org}/project-templates` makes one: its name, parts, repositories, automations and items.
- `POST /v1/projects/{project}/save-as-template` saves a project's parts and repositories as a template. Its
  owners may do this.
- `DELETE /v1/orgs/{org}/project-templates/{id}` deletes one. Projects made from it keep what they have.

`POST /v1/orgs/{org}/projects` makes a project, the same as the dialog. See the [API reference](../api.md).

## Next

The new project opens on its [home](project-home.md).
