---
title: Publish your mod
slug: mods/publish
description: Put a mod you made on GitHub, with a version, a tag, a changelog and a release, so others can add it. What Yard checks before it publishes.
section: How-to
group: Connect and configure
order: 37
updated: 2026-12-07
covers:
  - apps/api/src/lib/mods/github.ts
  - packages/shared/src/mod/lock.ts
  - apps/web/src/lib/mods/publish/PublishPage.svelte
  - docker/box/yard.ts
---

# Publish your mod

Publishing puts a mod's folder in a GitHub repository, so others can add it. See [Add a mod from GitHub](from-github.md).

You can publish mods made here and mods from GitHub. You cannot publish a By Yard mod. You need edit access to the mod.

## Publish from the mod's page

1. Open **Mods** in the sidebar, then the mod.
2. Press **Publish**.
3. Fill in:
   - **Repo**: `owner/repo`.
   - **Folder**: where the mod goes in the repo. It starts as `mods/<id>`, or the folder the mod came from. Leave it empty to put the mod at the repo's top.
   - **Make the repo (private)**: tick it if the repo does not exist yet. This needs your GitHub account connected to Yard. It is not offered for a mod that came from GitHub.
4. Press **Check**. Yard runs the checks below and suggests a version and a changelog. You can change both.
5. Press **Publish** with the version on it.

Publishing does this:

- commits the folder to the repo's default branch, with the new version in `mod.json`;
- tags the commit `<id>-v<version>`, such as `boards-v1.2.0`;
- makes a GitHub release with the changelog;
- adds the `yard-mod` topic to the repo, so others find it in **Add from GitHub**.

Yard writes with Yard's GitHub App when the app is installed on the repo. Otherwise it writes with your own GitHub account.

## The version Yard suggests

| What changed since the last version | Version |
| --- | --- |
| A kind, action, system or view was removed | major: `2.0.0` |
| One was added, or the mod asks for more access | minor: `1.3.0` |
| Anything else | patch: `1.2.1` |
| The first release | minor |

The changelog lists what was added, removed and asked for. A change with none of these says "Fixes."

The version must be newer than the one published last. A tag that exists already stops the publish.

## What Yard checks

Problems stop the publish:

- a file has something that looks like a key: a private key, an AWS key, a GitHub token, a Stripe key, a webhook secret, a Slack token, an Atlassian token, an Anthropic key, or a password. Keys belong on the mod's setup page, not in its files. A key's name under `needs` (`secret: STRIPE_KEY`) is fine.
- a file calls a host its `mod.json` does not list under `needs`;
- any problem in the mod's files.

Warnings do not stop it:

- a file has an email address;
- there is no `README.md`;
- the README has no picture of what the mod shows.

## From a computer

```sh
yard mod check boards ./boards
yard mod publish boards --repo northport/mods --path mods/boards
yard mod publish boards --repo northport/mods --path mods/boards --yes
```

`yard mod check` runs the checks on a folder. `yard mod publish` without `--yes` only shows what it would do: the tag, the kind of version, the changelog, problems and warnings. With `--yes` it publishes. `--version` and `--changelog` set your own.

A mod that did not come from GitHub needs `--repo`. The command cannot make a repo; make it in the app or on GitHub first.
