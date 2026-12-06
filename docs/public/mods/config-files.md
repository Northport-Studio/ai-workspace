---
title: Config files in .yard/mods
slug: mods/config-files
description: Where a mod's files are kept, how to get a copy to work on, and the one file Yard writes into your repository, .yard/mods.lock.
section: How-to
group: Connect and configure
order: 32
updated: 2026-12-06
covers:
  - packages/shared/src/mod/lock.ts
  - apps/api/src/lib/mods/github.ts
  - apps/api/src/lib/mods/drafts.ts
  - docker/box/yard.ts
---

# Config files in .yard/mods

A mod is a folder of files: `mod.json` and the files it names. This page says where those files are kept, and which file Yard puts in your repository.

## Where a mod's files are kept

Yard keeps each mod's files itself, with every version. They are not files in your repository. So:

- A mod's page shows its files under **Files**, to read.
- **History** on that page lists the versions.
- A change goes in as a draft, not as a commit. See [Change a mod, approve or reject](drafts.md).

> **Note**
> Yard does not read mods from a `.yard/mods/` folder in your repository yet. A folder you put there is not loaded as a mod. Send it as a draft instead.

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
