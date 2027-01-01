---
title: API keys
slug: features/api-keys
description: Create, rotate and revoke personal and organization API keys, choose their scopes, and approve the yard CLI's sign-in.
section: How-to
group: Connect and configure
order: 14
updated: 2027-01-01
covers:
  - apps/web/src/lib/settings/registry.ts
  - apps/web/src/lib/settings/ApiKeysPanel.svelte
  - apps/web/src/lib/settings/api-keys-panel.svelte.ts
  - apps/web/src/lib/account/ApiKeysTab.svelte
  - apps/web/src/lib/format/api-keys.ts
  - apps/web/src/lib/state/api-keys.svelte.ts

  - apps/web/src/lib/org-settings/ApiKeysSection.svelte

  - apps/api/src/lib/api-keys.ts
  - apps/api/src/v1/api-keys.ts
  - apps/api/src/v1/cli-login.ts
---

API keys let scripts, CI pipelines and the `yard` CLI call Yard's API
without a browser. How to use one in a request is in the
[API reference](../api.md).

## Personal and organization keys

Keys belong to **You** or the **organization**; there is no separate project key scope.
From project settings, choose the organization or You in the settings scope picker to manage keys.

- A **personal key** acts as you, with the role you have right now in each
  organization. If your role changes, so does what the key can do. Make
  them under **Settings**, **API keys**, in your own (**You**) sections.
- An **organization key** acts for one organization only, for things like a
  deploy pipeline or a shared script. It acts as a **Member** or an
  **Admin**, chosen when it is made, and never more than the admin who made
  it can do now. Organization admins make them under **Settings**, **API keys**,
  in the organization's sections.

No key, whatever its scopes, can manage API keys, sessions, passwords,
passkeys or two-step sign-in, sign in to agents, connect GitHub, approve a
CLI sign-in, invite people or change members, change who can open a
project, change storage, integrations or the vault, delete an
organization, or start a payment or change the plan (reading it works).
Sign in to the app for these. An organization key also does not reach a
person's own settings, notifications or invites.

## Scopes

| Scope | Allows |
| --- | --- |
| **Read** | Listing and opening organizations, projects, files and chats. |
| **Write** | Changing things: files, canvases, chats, and settings the owner may change. |
| **Computers** (`runners`) | Registering and managing machines. |

Give a key only the scopes it needs. A new key starts with **Read**.

## Create a key

1. Choose **Create key**.
2. Give it a **Name** you will recognise later, such as "GitHub Actions
   deploy".
3. Tick its **Scopes**.
4. Choose when it **Expires**: 30 days, 90 days, 1 year or never. For an
   organization key, also choose what it **Acts as**.
5. Choose **Create key** in the dialog.

The key is shown once. Copy it and keep it somewhere safe: Yard stores only
a fingerprint of it and cannot show it again.

The list shows each key's first characters, scopes, when it was last used
and from where, and when it expires. Organization keys also show who made
them.

## Rotate a key

**Rotate** makes a new secret for the same key and shows it once. Choose
what happens to the old secret: **Stop the old secret now**, or keep it
working for 1 hour, 24 hours or 7 days while you swap it everywhere it is
used (**The old secret**). Until then the key is marked "rotating".

## Revoke a key

**Revoke** stops the key at once. Anything still using it gets an error, and a
terminal opened with it (`yard workspace shell`) ends.
This cannot be undone; make a new key instead.

Expired and revoked keys stop working. Each key can make up to 600
requests a minute.

## Sign in the yard CLI

`yard connect` (also `yard login`) makes a personal key for the CLI without
you copying anything:

1. The CLI prints a code and opens the connect page in your browser
   (`/connect?code=…`). Sign in to Yard if you are asked to.
2. The page shows the code, the computer it came from and the server it
   connects to, and what the machine may do: use Yard from the terminal
   (always), and run projects on it if you choose.
3. Check that the code matches the one in your terminal, then confirm. If
   you did not just run `yard connect`, refuse it.

The CLI receives its key (scopes `read`, `write` and `runners`) and the key
appears under **Settings**, **API keys**, where you can revoke it
like any other. `yard logout` revokes it too.

See [installing the CLI](../install/cli.md) and the
[CLI reference](../reference/cli.md).
