---
title: Change a mod, approve or reject
slug: mods/drafts
description: Every change to a mod, yours or an agent's, arrives as a draft. Edit a mod in its editor, read a draft, then approve, refine or reject it. Put back an earlier version from the history.
section: How-to
group: Connect and configure
order: 31
updated: 2026-12-30
covers:
  - apps/api/src/lib/mods/drafts.ts
  - apps/api/src/v1/mods.ts
  - apps/web/src/lib/mods/ModEditor.svelte
  - apps/web/src/lib/mods/editor/**
  - apps/web/src/lib/mods/page/**
  - docker/box/yard.ts
---

# Change a mod, approve or reject

A change to a mod arrives as a **draft** first. It goes live only when someone approves it, or at once for an agent's change when the project says so (see [AI changes to mods](mods.md#changes-an-agent-makes)). This holds for a change from an agent, from you, from a By Yard update and from GitHub.

The one exception is a project's own mod in `.yard/mods`. It lives in the project's repository, so you change it there, with a commit, and `yard mod draft` refuses it. See [Config files in .yard/mods](config-files.md#project-mods).

## Make a change

Open **Mods**, then the mod. At the top of its page:

- **Edit** opens the mod's editor. When the mod already has a draft, the button says **Open editor**.
- **Copy and change** shows instead on a mod that came with Yard. You change your own copy; see below.

The editor has three parts: a chat with the agent, the mod's files with the open file in a code editor, and the drafts to review with a live preview. Change a file, then **Save as draft** (⌘S). **Discard** drops your edits. On a phone the editor is not shown; open it on a larger screen.

You can also let an agent do it, or send a draft from a terminal:

- **Ask an agent.** Say what you want changed, in the editor's chat or any chat. The agent edits the files on its computer and sends a draft with `yard mod draft`. See [Make a mod with AI](make-with-ai.md).
- **Send a draft yourself.** From a folder with the mod's `mod.json`:

  ```sh
  yard mod draft checklist ./checklist --summary "Add a due date"
  ```

  The command sends every file in the folder. It skips files that start with a dot, and `node_modules`. It does not remove files. See [Config files in .yard/mods](config-files.md).

People with view-only access cannot make a draft.

## Read a draft

A mod with drafts shows how many on the Mods page. Its page shows the newest draft at the top, and all of them under **Change to review** on the **Overview** tab. Each draft shows:

- its summary, who asked for it and when;
- **Asks for new access**, on a line of its own, when it adds keys, hosts or other access the mod did not have;
- any problems in the new files;
- each changed file, with the removed lines in red and the new lines in green.

## Decide

- **Approve**: the change goes live as a new version. You cannot approve while the draft has problems.
- **Refine…**: write what should change, then **Send back**. The draft shows **Sent back** and your note. Tell the agent in its chat that you sent it back.
- **Reject**: drop the draft.
- **Edit by hand**: open the draft in the editor and change it yourself.

Decided drafts stay listed under **Decided changes**, as **Approved** or **Rejected**.

Approving can fail in two cases:

- A file the draft changes was changed again since the draft was made. Make a new draft.
- The draft asks for new keys or hosts on a mod of the project or the org. Then an org admin has to approve it.

## Who can decide

| The mod belongs to | Who can approve, refine or reject |
| --- | --- |
| You | You |
| The project | People who can edit the project |
| The org, or By Yard | Org admins |

## Change a By Yard mod

Press **Copy and change** on a mod that came with Yard. Approving a change makes the project's own copy. The By Yard mod itself does not change.

When Yard ships a newer version, press **Update** on the copy. You get a draft that merges the update into your copy, with a summary like "Update from By Yard 1.2.0 → 1.3.0". Where a file changed both in your copy and in the update, the draft keeps your file. The summary then ends with "kept yours where both changed" and the files.

## Health checks

Health checks are part of Automations now. You no longer change them as files of a mod. See [Automations](../features/automations.md).

## Go back to an earlier version

**History** on the **Overview** tab lists every version. **Put back** next to a version makes it live again, as a new version. Nothing in the history is lost. A By Yard mod has no history to put back.
