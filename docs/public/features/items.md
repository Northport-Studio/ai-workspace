---
title: Items — the work agents do and you steer
slug: features/items
description: Every piece of work in a project is an item with a key (AL-12). List, board and cycles; Plan it to have an agent plan an item for you to approve; an item's page with its conversation, plan, changes and runs; Ready to ship and the merge queue.
section: How-to
group: Run a project
order: 26
updated: 2027-01-02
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

The sidebar has the views: **All items**, **My items**, **Active** (someone or some agent is on it), **Planned** (nobody has started), **Cycles** and **Ready to ship**, then the views you saved. The switch above the list is only **List** or **Board**. **⋯** beside it has **Import**, the **Work table** (each item with its agent, branch, diff and checks) and **Conflicts**.

- **List** groups the items by status. Every row has the same columns: key, title, its state in words, who works on it, the diff, what you can do now (**Review**, **Answer**, **Approve**), priority and when it changed. Click a row to open it beside the list; **Open full page** opens its page. Drag the line between the two to give either more room (a double click puts it back); this browser remembers it. Tick rows to change several at once.
- **Board** shows the same items as cards in four columns: **Planned** (nobody has started on it), **Agents working** (an agent is on it, or it waits for one), **Needs you** (a person reviews, answers or approves) and **Done**. On a narrow screen the columns scroll sideways.
- **Filter** (`/`) narrows the list: `status:planned priority:high`, `assignee:me`, or words from the title. Views you save show in the sidebar under **Saved views**.

**New item** adds a row at the top of the list: type a title and press Enter. An item you make is yours: it is assigned to you, so it shows in **My items**, until you give it to someone else or to nobody.

Rows stay where they are while you look at the list. When an item changes, its row is brought up to date in place; when some would move to another group, appear or go, **3 items moved · Update order** shows at the bottom, and a click puts them in their places. Opening another view does the same.

Right-click a row or a card for what you can do with it: open it, copy its link or ID, start work, mark it done, delete it.

A row and a card also show the item's **labels** as coloured tags, and the key of an open item that blocks it. A card names its latest run and where that ran (`run #1192 · gpu-box`); in the list, rest the pointer on the state to read it.

## Labels

Labels sort items across projects. An **org label** is offered in every project. A **project label** is offered only in its own project.

On an item's page, click **Label** to pick labels from the menu. **New label…** makes a label, for this project or for every project, and puts it on the item. Filter on labels with `label:bug`, or leave them out with `-label:bug`.

Anyone in the org can see the labels. To make or change a project label you must be able to edit that project. To make or change an org label you must be an org editor.

## Plan it

The box above the list says *Describe the work, and an agent plans it for you to approve*. Write what you want and click **Plan it**: an item is made, an agent writes its plan, and the item waits on you on its **Plan** tab.

## An item's page

An item's page (`/<org>/AL/items/AL-12`) has its title with the one thing to do next (**Start**, **Stop**, **Open pull request**, **Reopen**) at the top, its state, agent, priority, labels and repositories on the line under it, and tabs below. Beside the list the same item shows less: the title, its state, and the tabs that hold its work.

| Tab | What is in it |
| --- | --- |
| **Chat** | The chat with the agent on the item: what it does now, what it did, its questions, your replies. |
| **Details** | The description, what is attached (automations, docs, chats) and the item's fields: status, who it is assigned to, priority, due date, labels, repositories. |
| **Plan** | The request, the steps and the done criteria with how far each is, the last check and the whole spec. Narrow it by state, priority or `#tag`. **Approve plan and run** lets the agent build it; **Request changes** sends a note and the agent plans again. When criteria hold the item, **Continue working** sends the agent back to them and **Accept as is** lets it pass. |
| **Changes** | The files the work changed, as a diff. **Make item** starts a new item from the branch, or from its pull request once there is one. |
| **Outputs**, **Preview** | What the work made, and the app it runs when there is one. |
| **Terminals** | The item's terminals. Its runs are under [Runs](runs.md). |
| **More** | The item's **Context**, **Files**, **Screens**, **Children** (sub-items), **Crew** and **Mods**. |

A bar at the bottom of the conversation, over the message box, says where the item stands and what comes next: push the branch, open a pull request, queue it to merge, or **Mark done**. On the other tabs the same step is at the top, beside the title. An item whose agent wrote an automation offers **Open the automation** first. **Reopen** opens a finished item and its work again.

A message to the agent goes to the one that works on the item; pick another in the message box to hand the item over. Each reply names the agent that wrote it.

### The description

An item needs no description: write in the message box and the agent starts on that. **Add description** (at the top of the conversation, or in **⋯**) writes one: what the item is about, in its own document, apart from the spec, the report and the conversation. It is folded to its first line; click it to read all of it. **Edit** opens it in the same editor as Docs (headings, lists, code, pictures, `/` for a block); **Save** keeps it as a new version, and the earlier versions stay. If someone saved a newer version while you were editing, Yard says so and keeps your text: **Save again** replaces theirs, **Cancel** shows it.

Agents read the description too. When you ask about an item from its page, the agent gets its description with your question, and in a box `yard item show AL-12` prints it and `yard item describe AL-12 --file notes.md` saves a new version (`--base <version>` refuses the save if someone changed it since).

### The chat

Write to an item nobody works on yet and the agent starts with your words. From then on a line under the last message says what is happening: waiting for a computer, getting the folder ready, starting the agent, then the step it is on. Right-click a message to copy its text or its link.

The box writes **To the agent** or **To the team**. In both, `@` offers people and agents: a person you mention is told in their Inbox, and a message to the team starts no agent.

What the agent makes shows as a card in the chat. An automation's card asks for the secrets it still needs and has **Turn on**, **Run once** and **Open**.

An item's chat is an ordinary [agent chat](chat.md#workspace-chat). One that began under **Ask** or in Chat can become an item's: use **⋯ › Make a task from this chat**, or ask the agent to. All of them are listed under [Runs › Chats](runs.md).

The conversation draws messages the way Chat does: pictures and videos the agent names show inline, a ```` ```view ```` the agent drafts is drawn as its view, references show as chips with a preview on hover, and attached pictures show as previews. While the agent works, its turn shows the run card as it goes, with the step it is on now (reading a file, running the tests, editing a file).

## Ready to ship

**Ready to ship** lists the Done work of each project that is not queued yet. **Queue to merge** puts one in the project's merge queue, **Queue all** puts all of them; the server merges them one after another and closes them. Files that could not be merged by themselves show at the top: settle those first. The queue itself is under [Runs › Merge queue](runs.md).
