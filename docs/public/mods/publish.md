---
title: Publish your mod
slug: mods/publish
description: Put a mod you made on GitHub, with a version, a tag, a changelog and a release, so others can add it. What Yard checks before it publishes.
section: How-to
group: Connect and configure
order: 37
updated: 2026-12-30
covers:
  - apps/api/src/lib/mods/github.ts
  - packages/shared/src/mod/lock.ts
  - apps/web/src/lib/mods/publish/**
  - docker/box/yard.ts
---

# Publish your mod

Publishing puts a mod's folder in a GitHub repository, so others can add it. See [Add a mod from GitHub](from-github.md).

You can publish mods made here and mods from GitHub. You need edit access to the mod. You cannot publish a By Yard mod: press **Copy and change** first, then publish your copy.

## Publish from the mod's page

1. Open **Mods**, then the mod.
2. Press **Publish**. The publish page opens.
3. Fill in:
   - **Where it goes**: **Next to our other mods** (or **Back to** the repo, for a mod that came from GitHub) puts it in `mods/<id>/` of a repo you name, `owner/repo`. **A new repo** makes a repo for this one mod, with the mod at its top. Yard makes it with your GitHub account, so that needs to be connected.
   - **Who can install it**: **Anyone · public** or **Your org · private repo**. You choose this only for a new repo. A repo that is there already keeps its own setting.
   - **Version**: pick a fix, a feature or a breaking change. Yard marks the one it **suggested**. You can also type your own.
   - **What's new**: the changelog. Yard writes it from the changes; you can edit it.
   - **Files**: what goes out.
4. Press **Preview the release**. Yard runs the checks below and writes what's new. Nothing is sent yet.
5. Press **Publish v**… with the version on it.

Publishing does this:

- commits the folder to the repo's default branch, with the new version in `mod.json`;
- tags the commit `<id>-v<version>`, such as `boards-v1.2.0`;
- makes a GitHub release with the changelog;
- adds the `yard-mod` topic to the repo, so others find it when they add a mod.

People who installed the mod then see the new version under **Mods**.

Yard writes with Yard's GitHub App when the app is installed on the repo. Otherwise it writes with your own GitHub account.

## The version Yard suggests

| What changed since the last version | Version |
| --- | --- |
| A kind, action, system or view was removed | breaking: `2.0.0` |
| One was added, or the mod asks for more access | feature: `1.3.0` |
| Anything else | fix: `1.2.1` |
| The first release | feature |

The changelog lists what was added, removed and asked for. A change with none of these says "Fixes."

The version must be newer than the one published last. A tag that exists already stops the publish.

## What Yard checks

Problems stop the publish:

- a file has something that looks like a key: a private key, an AWS key, a GitHub token, a Stripe key, a webhook secret, a Slack token, an Atlassian token, an Anthropic key, or a password. Keys belong on the mod's **Set up** tab, not in its files. A key's name under `needs` (`secret: STRIPE_KEY`) is fine.
- a file calls a host its `mod.json` does not list under `needs`;
- any problem in the mod's files.

Warnings do not stop it:

- a file has an email address;
- there is no `README.md`;
- the README has no picture of what the mod shows.

## From a computer

The publish page shows the same commands under **Or from a terminal**:

```sh
yard mod check boards ./boards
yard mod publish boards --repo northport/mods --path mods/boards
yard mod publish boards --repo northport/mods --path mods/boards --yes
```

`yard mod check` runs the checks on a folder. `yard mod publish` without `--yes` only shows what it would do: the tag, the kind of version, the changelog, problems and warnings. With `--yes` it publishes. `--version` and `--changelog` set your own.

A mod that did not come from GitHub needs `--repo`. The command cannot make a repo; make it in the app or on GitHub first.
