---
title: Keys, webhooks and setup
slug: mods/setup
description: Set up a mod that talks to another service. Save its keys, test them, make the webhook the service calls, and see which hosts the mod may reach.
section: How-to
group: Connect and configure
order: 33
updated: 2026-12-30
covers:
  - packages/shared/src/mod/needs.ts
  - apps/api/src/lib/mods/outside.ts
  - apps/api/src/lib/mods/webhooks.ts
  - apps/api/src/lib/mods/oauth.ts
  - apps/web/src/lib/mods/ModSetup.svelte
  - apps/web/src/lib/mods/ModWebhooks.svelte
  - apps/web/src/lib/mods/page/SetupTab.svelte
  - apps/web/src/lib/mods/page/KeysTab.svelte
  - apps/web/src/lib/mods/page/WebhooksTab.svelte
  - mods/jira/**
---

# Keys, webhooks and setup

A mod that talks to another service has a **Set up** tab on its page. Open **Mods**, then the mod. The steps are numbered. Do them in order.

While some steps are not done, the tab and the top of the page say **Setting up · 1 of 2**. When all are done, it says **Set up**. The tab also says which hosts the mod calls, such as "Calls out only to `*.atlassian.net`".

## Keys

A key step has a box. Paste the key and press **Save**. Whose key it is comes from the mod's `mod.json`. The **Keys** tab lists each key with it:

| On the Keys tab | Who sets it | Used for |
| --- | --- | --- |
| **Each member** | each person, for themselves | that person's runs |
| **Org** | org admins only | everyone's runs |
| **Each member, or the org's** | each person | your key when you set one, the org's otherwise |

After you save a key, it is never shown again, also not to you. The step says **Set** or **Not set**. To change a key, paste a new one and save. **Remove** deletes it.

Keys never pass through Yard's API in the clear. They are filled in on the project's computer, when the mod calls the service.

## Sign in to a service (OAuth) {#oauth}

Some mods have you sign in to the service instead of pasting a key. The **Set up** tab then shows the service with **Connect**:

1. Press **Connect Acme**. The service's own sign-in page opens.
2. Sign in there and allow what Yard asks for.
3. You come back to the mod's page. The service says **Connected**.

Its tag says whose sign-in it is. **Yours** is used for your runs only. **For the org** is used for everyone's, and only an org admin can connect it.

Yard keeps the token sealed, like a key, and never shows it. When it runs out, Yard gets a new one by itself. If the service refuses, the next run fails and asks you to connect again. **Disconnect** forgets the token.

The mod's maker sets up the app at the service first. Its client id and secret are keys on this page. See [Mod reference](reference.md#oauth).

## Test

A test step runs an action that only reads, such as "who am I" on the service. It shows **Works** and the answer, or the error, and the tokens it used when it asks an agent. Test after you save the keys.

## Webhooks

A webhook step lets the service tell Yard when something changes.

1. Press **Make the webhook**. You need edit access to the project.
2. Copy the address and the secret. The secret is shown this once.
3. Paste both into the service's webhook settings. The step's help text says where.
4. The step says **Waiting for a test event…** until the service sends one. Change anything in the service to send one; the step then says when it came, or that it was refused and why.

The webhook then shows on the mod's **Webhooks** tab, with:

- how calls are checked, such as `hmac-sha256`, or **Unsigned**;
- **Last call** and when, or how many calls were **refused**;
- **Calls**: the calls Yard kept, with their state: `pending`, `done`, `failed` or `dead`. **Replay** sends a call through again.
- **New secret**: makes a new secret, or saves the one the service gave you. It is shown once.
- **Remove**: removes the webhook and the calls it kept. The service's calls then get 404.

A call with a wrong signature gets 401 and counts as refused. A call that fails is tried again after 30 seconds, 2, 8 and 32 minutes. After 5 tries it is `dead`. Replay it when the cause is fixed.

When a webhook keeps refusing calls, it has a **Report broken** button. See [Report broken](report-broken.md).

## Which hosts a mod can reach

A mod calls only the hosts it lists in its `mod.json`, such as `network: *.atlassian.net`. A call to any other host is refused. The calls go out from the project's computer, not from Yard's servers. `http` steps are checked on each call and each redirect. A `script` step's calls go through a proxy on the computer that lets through the same hosts. See [script](reference.md#script) for what holds on a computer without Docker.

A draft that adds a host or a key says **Asks for new access** on its own line. See [Change a mod, approve or reject](drafts.md).

## When a service says slow down

If the service answers "too many requests", the mod waits for as long as the service asks: at least a minute, at most a day. The **Set up** tab shows **Waiting: rate limited until** a time.

## Values and mappings

Some mods need a few values before they work, such as which site to read. A **field** step asks for them in boxes; a **mapping** step asks what each of the service's values means in Yard, such as which Jira status is **Working**. Only org admins fill them in, once for everyone, and **Change** edits them later. A mapping starts with the values the mod lists; **Add** puts in one your service names its own way.

## Example: Jira

The Jira mod's setup has these steps:

1. **Your Jira site**: an admin types the site (`acme.atlassian.net`), the project keys to sync (`SHOP, OPS`; empty means every project the key can see) and the id of the transition to use. **Set the Jira site** (⌘K) sets the same values.
2. **Make an API token**: a link to Atlassian.
3. **Your Atlassian email**: a key, yours.
4. **The API token**: a key, yours.
5. **Test the key**.
6. Text: how the sync works (below).
7. **A webhook, so changes arrive at once**, optional but quicker: make it, then in Jira go to Settings → System → WebHooks → Create. Paste the address and the secret, and tick Issue created, updated, deleted and Comment created. The step waits for Jira's first event.
8. **Which statuses mean what**: each Jira status and the Yard status it stands for (To Do → Ready to start, In Progress → Working, In Review → Ready to push, Done).

Issues then arrive as things you can open, search and start an item from. When the item is ready, the mod moves the issue on in Jira.

### The sync

Every 5 minutes the mod asks Jira for the issues changed since it last looked, with Jira's search (`GET /rest/api/3/search/jql`, `updated >= …`, oldest first, page by page). It runs as the person who turned Jira on for the project with the **On in this workspace** switch, with their email and token. Until someone turns it on that way, the sync does not run.

- The first run brings in issues changed in the last 30 days, up to 500. Each later run starts from the newest change it saw, less 2 minutes, in the Jira user's time zone. A run brings at most 500; the next run goes on from there.
- The webhook and the sync save issues the same way, so an issue is one thing whichever brings it. An older change never overwrites a newer one.
- **Sync Jira now** in ⌘K runs it at once, with your own key.
- If Jira says to slow down, the sync waits as long as Jira asks: up to 20 seconds within the run, or else it skips runs until then.
- If Jira refuses the key, the run fails and **Report broken** points at setup step 4.

## Write your own setup

A mod's setup page comes from its `setup.yaml`. The steps are `text`, `link`, `secret`, `test`, `webhook`, `field` and `mapping`. See [Mod reference](reference.md#setup).
A service people sign in to is not a setup step: list it under `oauth` in `mod.json`, and the **Set up** tab shows it. See [Mod reference](reference.md#oauth).
