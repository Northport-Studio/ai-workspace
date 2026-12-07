---
title: Change a mod, approve or reject
slug: mods/drafts
description: Every change to a mod, yours or an agent's, arrives as a draft. Read it, then approve, refine or reject it. Put back an earlier version from the history.
section: How-to
group: Connect and configure
order: 31
updated: 2026-12-07
covers:
  - apps/api/src/lib/mods/drafts.ts
  - apps/api/src/v1/mods.ts
  - apps/web/src/routes/**/mods/**
  - docker/box/yard.ts
  - apps/api/src/lib/mods/health-check-files.ts
---

# Change a mod, approve or reject

A change to a mod arrives as a **draft** first. It goes live only when approved, or at once for an agent's change when the workspace says so (see [AI changes to mods](mods.md#changes-an-agent-makes)). This is true for a change from an agent, from you, from a By Yard update and from GitHub. The one exception is a project's own mod in `.yard/mods`: it lives in the project's repository, so you change it there, with a commit, and `yard mod draft` refuses it. See [Config files in .yard/mods](config-files.md#project-mods).

## Make a change

There is no editor for a mod's files in the app. The mod's page shows its files to read. To change them:

- **Ask an agent.** Say what you want changed. The agent edits the files on its computer and sends a draft with `yard mod draft`. See [Make a mod with AI](make-with-ai.md).
- **Send a draft yourself.** From a folder with the mod's `mod.json`:

  ```sh
  yard mod draft checklist ./checklist --summary "Add a due date"
  ```

  The command sends every file in the folder. It skips files that start with a dot and `node_modules`. It does not remove files. See [Config files in .yard/mods](config-files.md).

People with view-only access cannot make a draft.

## Read a draft

Open **Mods** in the sidebar, then the mod. A mod with drafts shows how many on the Mods page. Under **Drafts** each draft shows:

- its summary, who made it and when;
- **Asks for new access**, when it adds keys, hosts or other access the mod did not have;
- any problems in the new files;
- the files that changed, with **(new)** or **(removed)** next to a file's name. Open the list to read the new text.

## Decide

- **Approve**: the change goes live as a new version. Approve is not available while the draft has problems.
- **Refine**: write what should change, and **Send back**. The draft shows **Sent back** and your note. Tell the agent in its chat that you sent it back.
- **Reject**: drop the draft.

Decided drafts stay listed under **Decided drafts**.

Approving can fail in two cases:

- A file the draft changes was changed again since the draft was made. Make a new draft.
- The draft asks for new keys or hosts on a mod of the workspace or the org. Then an org admin has to approve it.

## Who can decide

| The mod belongs to | Who can approve, refine or reject |
| --- | --- |
| You | You |
| The workspace | People who can edit the workspace |
| The org, or By Yard | Org admins |

## Change a By Yard mod

Approving a change to a By Yard mod makes the workspace's own copy. Its tag reads **Copy of** the mod's id and version. The By Yard mod itself does not change.

When Yard ships a newer version, press **Check for By Yard's update** on the copy. You get a draft that merges the update into your copy. Where a file changed both in your copy and in the update, the draft keeps your file and says so in its summary.

## Health checks as files

The Health checks mod shows each of the workspace's health checks as a file, `checks/<name>.yaml`. The files are made from the checks when you read them. A change to them is a draft like any other: it shows the diff against the checks as they are, and approving it creates, changes or deletes the checks. A file's `id:` line ties it to its check.

Approving is refused when a check changed after the draft was made. A file Yard cannot read, or one that names an environment the workspace does not have, changes nothing. Approving does not make a copy of the By Yard mod.

## Go back to an earlier version

**History** lists every version. **Put back** next to a version makes it live again, as a new version. Nothing in the history is lost. A By Yard mod has no history to put back.
