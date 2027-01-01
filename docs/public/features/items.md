---
title: Items — the work agents do and you steer
slug: features/items
description: Every piece of work in a project is an item with a key (AL-12). List, board, cycles and backlog; Plan it to have an agent plan an item for you to approve; an item's page with its conversation, plan, changes and runs; Ready to ship and the merge queue.
section: How-to
group: Run a project
order: 26
updated: 2027-01-01
covers:
  - apps/web/src/routes/(app)/*/*/items/**
  - apps/web/src/lib/items/**
  - apps/api/src/v1/items.ts
  - apps/api/src/v1/labels.ts
  - apps/api/src/v1/item-work.ts
---

# Items

An **item** is one piece of work in a project: a feature, a bug, a question for an agent. Each has a key made of the project's key and a number (`AL-12`), a status, a priority and someone who works on it, a person or an agent. Items replace the old task board and Projects page: their addresses open **Items** now, and an old task number such as `T-42` opens the item it became.

Open **Items** from the rail, or press `G T`. Under a project (`/<org>/AL/items`) you see that project's items; under **All projects** (`/<org>/all/items`) every project's, each row with its project.

## The list and the board

The sidebar has the views: **All items**, **My items**, **Active** and **Backlog**, then **Cycles**, **Projects** and **Ready to ship**, then the views you saved. The switch above the list does the same: **List**, **Board**, **Cycles**, **Backlog**, **Projects**, **Ready to ship**.

- **List** groups the items by status. Click a row to open it beside the list; **Open full page** opens its page. Tick rows to change several at once.
- **Board** shows the same items as cards in status columns.
- **Filter** (`/`) narrows the list: `status:planned priority:high`, `assignee:me`, or words from the title. Views you save show in the sidebar under **Saved views**.

**New item** adds a row at the top of the list: type a title and press Enter.

The rows of the list line up in columns. An empty one keeps its place, so nothing moves from row to row:

- **The item**: its status, key and title, and **Blocked by AL-9** when another open item blocks it. While an agent is on it, the line below says what the agent does and in which run. A long title ends in "…"; point at it to read it all.
- **Labels**: at most two coloured tags, then "+2" for the rest; point at them to see them all.
- **Next step**: one button for what it waits for, such as **Review** or **Answer**. Without one, the progress of the run, or a note such as `no agent yet` or `run #1192 · gpu-box`. Point at the row, select it or move to it with the keyboard, and **Start work** takes the note's place. A row that has a button does not offer **Start work**; open the item for that.
- **Changed lines**, **priority** and when it was last **updated**.

Labels are hidden when the list is narrow, for example beside an open item. On a phone the changed lines and the progress bar are left out too; open the item to see them.

Under **All projects** you choose the fields yourself, under **Display**. Each field has its own column: switch it off and the column goes. In a narrow list the fields are on a line under the title.

A card on the **Board** shows the labels, what blocks the item and its latest run under the title.

## Labels

Labels sort items across projects. An **org label** is offered in every project. A **project label** is offered only in its own project.

On an item's page, click **Label** to pick labels from the menu. **New label…** makes a label, for this project or for every project, and puts it on the item. Filter on labels with `label:bug`, or leave them out with `-label:bug`.

Anyone in the org can see the labels. To make or change a project label you must be able to edit that project. To make or change an org label you must be an org editor.

## Plan it

The box above the list says *Describe the work, and an agent plans it for you to approve*. Write what you want and click **Plan it**: an item is made, an agent writes its plan, and the item waits on you on its **Plan** tab.

## An item's page

An item's page (`/<org>/AL/items/AL-12`) has its title, status, priority and who works on it at the top, and tabs below:

| Tab | What is in it |
| --- | --- |
| **Conversation** | The chat with the agent on the item: what it did, its questions, your replies. |
| **Plan** | The plan the agent wrote and its done criteria. **Approve plan and run** lets the agent build it; **Request changes** sends a note and the agent plans again. |
| **Changes** | The files the work changed, as a diff. **Make item** starts a new item from the branch, or from its pull request once there is one. |
| **Outputs**, **Preview** | What the work made, and the app it runs when there is one. |
| **Terminals**, **Runs** | The item's terminals, and every run of its agent and its tests. |
| **Canvas**, **More** | The item's canvas, and under **More** its **Context**, **Files**, **Screens**, **Children** (sub-items), **Crew** and **Mods**. |

A bar under the head says the next step: push the branch, open a pull request, queue it to merge, or close it. **Close** marks the item done; **Reopen** opens it and its work again.

### The description

Over the tabs is the item's **Description**: what the item is about, in its own document, apart from the spec, the report and the conversation. A long one is folded to a few lines; **Show more** opens it. **Edit** opens it in the same editor as Docs (headings, lists, code, pictures, `/` for a block); **Save** keeps it as a new version, and the earlier versions stay. If someone saved a newer version while you were editing, Yard says so and keeps your text: **Save again** replaces theirs, **Cancel** shows it.

Agents read the description too. When you ask about an item from its page, the agent gets its description with your question, and in a box `yard item show AL-12` prints it and `yard item describe AL-12 --file notes.md` saves a new version (`--base <version>` refuses the save if someone changed it since).

### The conversation

The conversation draws messages the way Chat does: pictures and videos the agent names show inline, a ```` ```view ```` the agent drafts is drawn as its view, references show as chips with a preview on hover, and attached pictures show as previews. While the agent works, its turn shows the run card as it goes, with the step it is on now (reading a file, running the tests, editing a file).

## Ready to ship

**Ready to ship** lists the Done work of each project that is not queued yet. **Queue to merge** puts one in the project's merge queue, **Queue all** puts all of them; the server merges them one after another and closes them. The queue itself is under [Runs › Merge queue](runs.md).
