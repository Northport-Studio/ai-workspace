---
title: Tickets — hand work to agents and review it in one place
slug: features/tickets
description: A board of the workspace's tasks as tickets. Hand one to an agent, a rule or a local model, start it now or when an agent is free, and approve plans, review work and answer questions without leaving the board.
section: How-to
group: Run a project
order: 26
updated: 2026-12-11
covers:
  - mods/tickets/**
---

# Tickets

**Tickets** is a mod that shows the workspace's tasks as a board of tickets, sorted by where each one stands, and lets you hand them to agents and review what they did. It ships with Yard, but it is made only of files a mod may have: a manifest, a frame, views and steps. Imported from GitHub, it works the same.

Turn it on from **Mods**. It asks an org admin to allow what it needs (see [Setup](#setup)), then adds **Tickets** to the sidebar.

## The board

The board has five columns. A ticket moves between them on its own: you never drag it.

| Column | What is in it |
| --- | --- |
| **Inbox** | Tickets that nobody has yet. |
| **Ready** | Tickets handed to an agent or a rule, not started. **Starts when free** marks those that start once their agent is free. |
| **Agents working** | Started tickets whose agent is on them. |
| **Needs you** | A plan to review, finished work to review, or a question from the agent. A project started some other way (from a selection or a chat) that waits on you shows here too; click it to open the project. |
| **Done** | Finished tickets, the 30 most recent. |

Above the columns, a chip for each agent and rule shows whether it is free (a filled dot) or working, and how many open tickets it has. Click a chip to see only its tickets; click it again, or **All**, to see every ticket.

A card shows the ticket's number and title, who it is handed to, what it waits for, how many of its project's criteria are met, and the size of its pull request (`+120 −14`).

The board follows the app's light or dark theme and its colors.

## Add a ticket

Click **New ticket**. A sidebar opens on the right; on a phone it takes the whole screen. Give the ticket a title and, if you like, details. The details are written in the same editor as Docs: headings, lists, checklists and code, and **@** or **/** to add a doc, a project, a block or a repository. Drop or paste a file or an image to attach it. Under **Hand to**, pick an agent or a rule, or nobody (it goes to the Inbox). Then pick when it starts:

- **Wait in Ready**: it waits until you start it.
- **When free**: it starts on its own once its agent is free (see [Start when free](#start-when-free)).
- **Now**: it starts at once.

**Flow** picks how the agent works: plan first, then build (`spec`), or straight to the work (`direct`). Left empty, the workspace's default. Click **Add ticket**. If something is missing, the sidebar says what and stays open.

When a ticket starts, what its details attach and reference goes to the project as context, as it does from the chat: the agent gets the files and images, and reads the docs, projects and blocks. A repository it references is checked out for the project. On the board, references and files in the details show as chips.

Agents add tickets too. With Tickets on, an agent in a chat can call `tickets.add` (a title, details, who to hand it to and whether to start when free) or `tickets.from-notes`, which turns meeting notes or a list into several tickets. Either asks you to approve before it writes. From a terminal, `yard task add "Title" --agent <name>` does the same.

You can hand a ticket to a rule ("Writing code"), to one of the crew's agents (Claude Code, Codex…), or to a [local model](local-models.md).

## Review in the drawer

Click a card to open its drawer. It opens on the tab that needs you.

- **Plan**: the plan the agent wrote. **Approve plan and start** lets the agent build it. To change it, write what to change and click **Send changes**: the agent writes the plan again.
- **Review**: when the work is done, the criteria met, the pull request and its size, and the agent's summary. **Open the project** shows the diff and the checks; **Mark the ticket done** closes it. When the agent asks a question, it shows here: write your answer and click **Answer**.
- **Ticket**: the details, and who it is handed to and **Start when free**. **Edit details** opens the same sidebar to change the title and the details. **Start now** starts it; **Drop** takes it off the board.

## Start when free

A ticket marked **Start when free** starts on its own once its agent is free. Tickets checks every minute. For each waiting ticket, oldest first, it starts the ticket if its agent (or one of its rule's agents) is free and has not just been given another ticket. A ticket handed to an agent that is off waits.

The ticket starts as the person who turned Tickets on, so they need the right to start projects in the workspace.

## The sidebar row

The **Tickets** row in the sidebar counts the projects that need you: a plan to review, work to review or a question. Hover over it to see how many need you, how many agents are working and how many tickets are ready, and the next one that needs you.

## Setup

Tickets asks an org admin to allow, once:

- reading tasks, projects and agents (`read: task`, `read: project`, `read: agent`);
- adding, changing and starting tasks (`core.task.create`, `core.task.set`, `core.task.start`);
- approving a plan and replying to an agent (`core.project.approve`, `core.project.reply`).

Until then the board shows nothing and every call is refused. Each action runs with the rights of the person who uses it: someone who may not start projects cannot start one from the board.
