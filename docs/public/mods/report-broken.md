---
title: Report broken
slug: mods/report-broken
description: When a mod stops working, Report broken reads its last failed run, its webhook calls and its keys, and says what went wrong and what to do.
section: How-to
group: Connect and configure
order: 35
updated: 2026-12-30
covers:
  - packages/shared/src/mod/diagnose.ts
  - apps/api/src/lib/mods/report.ts
  - apps/web/src/lib/mods/ReportBroken.svelte
---

# Report broken

Use Report broken when a mod does not do what you expect: issues stop arriving, an action fails, a test says it did not work.

## Run it

1. Open **Mods**, then the mod.
2. Press **Report broken** at the top. A webhook that keeps refusing calls has its own **Report broken** button too.
3. Optional: write what you expected under **What did you expect? (optional)**.
4. Press **Look**.

Yard reads the mod's last failed run, its webhooks' calls and its setup. It names one cause, and lists what to do under **Suggested fixes**. To read it all again, press **Look again**.

## What it can find

| What it says | What it means | What to do |
| --- | --- | --- |
| A key **is not set** | The run needs a key that has no value for the person who ran it. | Set the key on the setup page. |
| A key **was refused by** the service | The service answered 401 or 403. The key is wrong or expired. | Enter the key again, then run it again. |
| **Waiting, rate limited until** a time | The service asked Yard to slow down. | Wait. The mod starts again by itself. |
| **Blocked a call to** a host | The mod called a host its `mod.json` does not list. | Add the host in a draft. An admin approves it. |
| **The workspace's computer is offline** | Calls to other services run on the computer. | Run it again when the computer is back. |
| **Webhook … refused** | The service signs its calls with another secret than Yard's. | Copy the secret into the service again, or make a new one. |
| **The service answered something the mod did not expect** | The service answered 404, 410 or 422. Its API may have changed, or the thing is gone. | Have an agent draft a change to the mod. |
| **The … step failed** | One of the mod's steps failed. | Have an agent draft a fix. |
| **Nothing failed that Yard can see** | No failed run, refused webhook or missing key. | Tell the agent what you saw. |

A `script` or `ai` step that failed shows as **The script step failed** or **The ai step failed**, with the step's own reason: a script's exit code and the last lines it wrote to stderr, or an answer that did not fit the step's schema. A script that stops because the service answered 401 or 403, and says `401 Unauthorized` or `403 Forbidden` on stderr, counts as a refused key; the Jira mod's sync does this. A service you signed in to with **Connect** that refused its token fails the run with a note to connect again; press **Connect** on the setup page. See [Mod reference](reference.md#script).

Each fix has a button that takes you there:

- **Set the key** or **Open setup** opens the **Set up** tab, at the step that asks for it, such as step 4 for `JIRA_TOKEN`.
- **Open webhooks** opens the **Webhooks** tab.
- **Draft change** opens the mod's editor.
- **Look again** reads the run again.

A fix that is only waiting, such as a rate limit, has no button: it clears by itself.

## Hand it to an agent

Press **Copy for an agent**, then paste into an agent's chat. The copy holds what Yard found and what the agent needs to fix the mod:

- the failed run's steps;
- the webhook's recent calls;
- which keys are set and which are not;
- the names of the mod's files;
- your note.

It never holds the value of a key.

The agent fixes the files and sends a draft. Nothing changes until someone approves it. See [Change a mod, approve or reject](drafts.md).

## Related

- [Keys, webhooks and setup](setup.md): keys, webhook calls and **Replay**.
- [What a mod is](mods.md): turning a mod on and off.
