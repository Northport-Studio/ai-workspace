---
title: Add a mod from GitHub
slug: mods/from-github
description: Find mods on GitHub, add them for yourself, the workspace or the org, keep them up to date, and remove them.
section: How-to
group: Connect and configure
order: 36
updated: 2026-12-07
covers:
  - apps/api/src/lib/mods/github.ts
  - packages/shared/src/mod/lock.ts
  - packages/shared/src/mod/needs.ts
  - apps/web/src/lib/mods/AddFromGitHub.svelte
  - docker/box/yard.ts
---

# Add a mod from GitHub

Mods can live in a GitHub repository. You can add them to Yard from there.

## Find a mod

1. Open **Mods** in the sidebar.
2. Press **Add from GitHub**. You need edit access to the workspace.
3. Search. Yard lists repos with the `yard-mod` topic. Your org's repos come first, tagged **Your org**, with their stars.
   Or type `owner/repo` and press **Open** with the repo's name.

A repo can hold one mod at its top, or several, each in `mods/<id>/`. Each folder needs a `mod.json`.

## Pick the mods

For each mod in the repo, Yard shows:

- its name, version and description;
- **Adds**: the kinds, actions and systems it adds;
- **Asks for**: the keys, hosts and other access it needs;
- **Needs …, not in this repo or here**: another mod it needs that is missing;
- **Made for a newer Yard**: it needs a newer Yard than this one;
- any problems in its files;
- **Installed** and the version, when it is here already.

You can only pick a mod that has none of these blocks.

Then choose who it is for:

| Choice | Who may pick it |
| --- | --- |
| **This workspace** | people who can edit the workspace |
| **Just me** | anyone who can add mods |
| **The org** | org admins |

A mod that asks for keys, hosts or a service to sign in to (`oauth:`) needs an org admin to add it for the workspace. You can still add it for yourself.

Press **Install**. A mod that needs another mod from the same repo brings it along.

A repo may have up to 400 files, of at most 256 KB each. A mod whose id is already used here cannot be added.

## What Yard writes in your repository

Yard writes `.yard/mods.lock` in the workspace's repository. It lists each mod from GitHub with its repo, folder, version and commit. See [Config files in .yard/mods](config-files.md).

## Keep it up to date

Press **Check for updates** on the mod's page. If the repo has a newer version, you get a draft:

```text
Update from northport/mods 1.1.0 → 1.2.0 (4f1c2ab)
```

Read the draft and approve it like any other. See [Change a mod, approve or reject](drafts.md). If you changed a file here and the repo changed it too, the draft keeps your file. Its summary then ends with "kept yours where both changed" and the files.

## Remove it

Press **Remove** on the mod's page and confirm. The mod's files, its history and its webhooks go. The things it made stay. The mod's line leaves `.yard/mods.lock`.

Remove is only for mods from GitHub.

## From a computer

An agent, or you in a terminal on the workspace's computer, can do the same:

```sh
yard mod add northport/mods --mod mods/boards --for workspace
yard mod update boards
yard mod remove boards
```

`--for` is `me`, `workspace` or `org`. Without it, `yard mod add` adds the mod for you only. `--ref` picks a branch or tag.

To share your own mod this way, see [Publish your mod](publish.md).
