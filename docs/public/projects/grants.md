---
title: Access to org resources
slug: projects/grants
description: Choose the machines, agent accounts and secrets a project may use, see them under the project's Access settings, and give guests only the projects they need.
section: How-to
group: Run a project
order: 5
updated: 2027-01-02
covers:
  - apps/web/src/lib/project-new/GrantsLists.svelte
  - apps/web/src/lib/project-new/Summary.svelte
  - apps/web/src/lib/settings/sections/project-access/**
  - apps/api/src/lib/project-templates.ts
  - apps/api/src/v1/secret-names.ts
  - apps/api/src/v1/vault.ts
  - apps/api/src/db/schema/vault.ts
  - packages/shared/src/roles.ts
  - apps/web/src/lib/settings/sections/people/**
---

A project sees only the organization's resources it was given: machines, agent accounts and secrets. Other
projects, and the secrets nobody gave it, are not touched. Inbox and Chat stay shared across the organization.

## When you make the project

**Access to org resources** in the [New project](templates.md) dialog has three lists. The project sees only
what you tick.

- **Machines**: the machine the project runs on is always on. Tick other machines of the organization to let the
  project's agents run commands there, for example for another OS, a real screen or a GPU. See
  [Work on another computer](another-computer.md).
- **Agents**: your own agent accounts, such as your Claude or Codex account. The accounts you have in use are ticked
  to begin with. You can only give your own accounts: nobody gives a project another person's account.
- **Secrets**: the organization's secrets, by name only. The project's work gets them as environment variables.

**Gets access to**, beside the form, lists what the project will see ("`STRIPE_KEY` as env vars").
[Duplicate project](project-home.md#duplicate) gives the copy the same machines, agent accounts and secrets.

## Project → Access {#access}

Open the project's **Settings** and **Access to org resources**:

- **Machines** lists the machines that hold the project, and why: **Home** (its files, containers and agents run
  there), "Keeps it in full", or "Keeps a copy of every project". **All machines** opens
  [Machines](../computers/machines.md).
- **Secrets** lists the project's secrets by name, never their values, with their state: **Set**,
  **Asked for by an agent** or **No value**. Editors can **Set a secret**.
- **Integrations** leads to **Settings › Integrations**: the outside services the project's agents and automations
  use are connected there, for you or for the whole organization.

To give the project another of your agent accounts later, open **Settings › Agents**, open the account's
menu and choose **Pin to a project…**. See [Agents](../features/agents.md).

## Secrets {#secrets}

**Set a secret** asks for a name (capital letters, digits and `_`, like `STRIPE_KEY`), the value, and
**Who sees the name**: **You and org admins** or **Every member**. **Seal and save** seals the value in your
browser with the organization's vault key, so Yard's server never sees it.

When an agent needs a secret the project does not have, it asks for it by name. The name shows as
**Asked for by an agent** until someone sets its value.

A machine opens a secret only for the work that needs it: an agent turn, an automation run, an app start. It can
do that only once it holds the organization's vault. An admin gives a machine the vault under
**Settings → Secrets**, which lists **Computers that hold it** and those **Waiting for approval**, and
takes it back with **Revoke**. A project's secrets work on the machines it may use that hold the vault.

## Guests {#guests}

A guest is someone from outside, such as a client. A guest sees only the projects they are given, writes only
where they are given that, sees nothing of the whole organization, and takes no seat.

Admins invite a guest from **Settings → Members**: **Guests**, then **Invite guest**. A guest invite names the
person's email and the project. See [Sharing and roles](../features/sharing-and-roles.md).
