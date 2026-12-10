---
title: Config files in .yard/mods
slug: mods/config-files
description: Where a mod's files are kept, how to get a copy to work on, a project's own mods in .yard/mods, and the one file Yard writes into your repository, .yard/mods.lock.
section: How-to
group: Connect and configure
order: 32
updated: 2026-12-07
covers:
  - packages/shared/src/mod/lock.ts
  - apps/api/src/lib/mods/github.ts
  - apps/api/src/lib/mods/drafts.ts
  - apps/api/src/lib/mods/project-mods.ts
  - docker/box/yard.ts
---

# Config files in .yard/mods

A mod is a folder of files: `mod.json` and the files it names. This page says where those files are kept, how a project's repo can hold its own mods, and which file Yard puts in your repository.

## Where a mod's files are kept

Yard keeps each mod's files itself, with every version. They are not files in your repository. So:

- A mod's page shows its files under **Files**, to read.
- **History** on that page lists the versions.
- A change goes in as a draft, not as a commit. See [Change a mod, approve or reject](drafts.md).

A project's own mods are the exception: they live in its repository. See below.

## A project's own mods in .yard/mods {#project-mods}

Put a mod in a project's repository at `.yard/mods/<id>/mod.json`, with the files it names beside it:

```text
.yard/mods/
  release-notes/
    mod.json
    actions/draft.yaml
    scripts/collect.ts
```

The folder name is the mod's id: a folder copied under another name is a mod of its own. Yard reads the folder from the project's checkout, on the workspace's computer. It runs the same checks as any mod.

- Yard keeps what it read for a minute. When it found no mods, it keeps that for only 5 seconds, because the files may still be coming.
- A file saved under `.yard/mods/` in the project (from Everything, the project's files or the API), and a change to the checkout (an agent's turn ending, a commit, a pull), make Yard read the folder again. Open pages update when something changed.
- To read it again by hand: **Reload** on the Mods page opened from the project, `yard mod reload` in the project's box, or `yard mod reload --project <slug>` on your own computer. The API call is `POST /v1/workspaces/{ws}/mods/reload?project=<id>`.

- The mod is on in that project only, and nowhere else. Its tag is **Project**.
- The project's **Mods** tab lists it, first, with a switch to turn it off there.
- **Mods** in the sidebar shows it when opened from the project, through **Open on the Mods page**.
- You change it in the repository, with a commit, not with a draft.
- A mod here with the same `id` as one the workspace already has is not loaded. Rename it.
- When the workspace's computer is off, Yard keeps what it read last.
- The project's agent runs its actions with `yard mod run <action> --param name=value`. Each value is text. An action that writes is refused there: a person runs it, from ⌘K or a view.
- A program that runs its actions through the API (`POST /v1/workspaces/{ws}/mod-actions/{action}/run`) passes the project's id as `project` in the body. Without it, Yard does not know the mod.

[Pulse](examples/pulse.md) is a whole mod made to sit here: a script step, an `ai` step with a schema, a kept value, a `call`, a kind of its own, OAuth and a secret in setup, and a project tab with a stat grid, an SVG chart, a canvas and a component of its own. Its files are in Yard's repository at `docs/public/mods/examples/pulse`; copy that folder to `.yard/mods/pulse/` in a project's repository to try it.

## Work on a copy

To change a mod's files with your own tools, or an agent's, on a computer:

1. See the files: `yard mod show checklist` lists their names, with any problems. The mod's page shows what is in each one.
2. Edit them in a folder that has the mod's `mod.json` at its top.
3. Check them: `yard mod check checklist ./checklist`. It runs the same checks as publishing. It says `passes the checks`, or lists problems and warnings.
4. Send them: `yard mod draft checklist ./checklist --summary "What changed"`.

`yard mod draft` sends every file in the folder, except files that start with a dot and `node_modules`. A file of the mod that is not in the folder stays as it is. `yard mod draft` cannot remove a file.

## The folder

```text
checklist/
  mod.json          required
  rules.md          rules for the agent
  setup.yaml        the setup page
  actions/add.yaml  steps of an action
  systems/sync.yaml steps of a system
  views/list.yaml   a view
  elements/*.js     custom elements a view uses
```

Only `mod.json` is required. The other names are the usual ones; `mod.json` says which files it uses. See [Mod reference](reference.md) and [View schema](views.md).

## .yard/mods.lock

This is the one mod file Yard writes into the workspace's repository. It lists the mods added from GitHub, one per line:

```text
# Mods installed from GitHub: name repo path version sha. Written by Yard; `yard mod update` changes it.
boards northport/mods mods/boards 1.2.0 4f1c2ab…
```

- `path` is the mod's folder in the repo, or `.` when the repo is one mod.
- `sha` is the commit the files came from.

Yard writes the file on the workspace's computer when you add or remove a mod from GitHub, and when you approve an update to one. It keeps lines you added by hand. Commit it like any other file, so others can see which mods the workspace uses.

If the computer is offline or the workspace has no repository, the file is not written. It is written with the next change. `yard mod add` and `yard mod remove` then say "Not written to .yard/mods.lock (this workspace has no repo)".

See [Add a mod from GitHub](from-github.md).
