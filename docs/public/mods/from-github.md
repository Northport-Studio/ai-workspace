---
title: Add a mod from GitHub
slug: mods/from-github
description: Find mods on GitHub, add them for yourself, a project or the org, keep them up to date, and remove them.
section: How-to
group: Connect and configure
order: 36
updated: 2026-12-30
covers:
  - apps/api/src/lib/mods/github.ts
  - packages/shared/src/mod/lock.ts
  - packages/shared/src/mod/needs.ts
  - apps/web/src/lib/mods/add/**
  - apps/web/src/lib/mods/page/ModHeader.svelte
  - docker/box/yard.ts
---

# Add a mod from GitHub

Mods can live in a GitHub repository. You can add them to Yard from there.

## Find a mod

1. Open **Mods**.
2. Press **Add from GitHub**. The **Add a mod** page opens. You need edit access to the project.
3. Pick a tab:
   - **Find published**: search repos with the `yard-mod` topic. Your org's repos come first, tagged **Your org**, with their stars.
   - **From a GitHub repo**: type `owner/repo`, and a tag, a branch or a commit under **Version** if you want one. Then press **Open**.
   - **From a folder**: not here yet. It says how to start a mod here instead.

Public repos open at once. A private one needs the Yard GitHub App or your GitHub account connected.

A repo can hold one mod at its top, or several, each in `mods/<id>/`. Each folder needs a `mod.json`.

## Pick the mods

The repo's mods show on the left. Tick the ones you want. The one you pick shows on the right:

- its name, version and description;
- **What it adds**: the kinds, actions and systems;
- **It asks for**: the keys, hosts and other access it needs. Untick what you do not want it to have: it installs without it;
- **Needs …, not in this repo or here**: another mod it needs that is missing;
- **Made for a newer Yard**: it installs once Yard updates;
- any problems in its files;
- the line it writes in `.yard/mods.lock`.

A mod you already have is listed under **Installed from GitHub**, with its repo and version. You can only tick a mod that nothing blocks.

Then choose who it is for, under **Install for**:

| Choice | Who it is for |
| --- | --- |
| **Just me** | only you see what it adds |
| **This project** | only where the page was opened from; shown only when you came from an item's **Mods** tab |
| **This workspace** | everyone in the project |
| **The org** | everyone in the org; an org admin installs it |

A mod that asks for keys, hosts or a service to sign in to (`oauth:`) needs an org admin to add it for everyone. You can still add it for yourself.

Press **Install**. The button says how many mods. A mod that needs another mod from the same repo brings it along.

A repo may have up to 400 files, of at most 256 KB each. A mod whose id is already used here cannot be added.

## What Yard writes in your repository

Yard writes `.yard/mods.lock` in the project's repository. It lists each mod from GitHub with its repo, folder, version and commit. See [Config files in .yard/mods](config-files.md).

## Keep it up to date

Press **Update** on the mod's page. If the repo has a newer version, you get a draft:

```text
Update from northport/mods 1.1.0 → 1.2.0 (4f1c2ab)
```

Read the draft and approve it like any other. See [Change a mod, approve or reject](drafts.md). If you changed a file here and the repo changed it too, the draft keeps your file. Its summary then ends with "kept yours where both changed" and the files.

## Remove it

Press **Remove** on the mod's page and confirm. The mod's files, its history, its cache and its webhooks go. The things it made stay. The mod's line leaves `.yard/mods.lock`.

**Remove** is only for mods from GitHub.

## From a computer

An agent, or you in a terminal on the project's computer, can do the same:

```sh
yard mod add northport/mods --mod mods/boards --for workspace
yard mod update boards
yard mod remove boards
```

`--for` is `me`, `workspace` or `org`; `workspace` means the project. Without it, `yard mod add` adds the mod for you only. `--ref` picks a branch or tag.

To share your own mod this way, see [Publish your mod](publish.md).
