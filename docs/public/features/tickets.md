---
title: Tickets — hand work to agents and review it in one place
slug: features/tickets
description: A board of the workspace's tasks as tickets. Plan a ticket until it has what the agent needs, hand it to an agent, a rule or a local model, start it when you decide, follow its project's steps, screenshots, files and report, and approve plans, review work and answer questions without leaving the board.
section: How-to
group: Run a project
order: 26
updated: 2026-12-12
covers:
  - mods/tickets/**
---

# Tickets

**Tickets** is a mod that shows the workspace's tasks as a board of tickets, sorted by where each one stands, and lets you plan them, hand them to agents and review what they did. A ticket is for planning first: adding one never starts work. You start it when its details say everything the agent needs, and from then on the ticket shows where its project stands. It ships with Yard, but it is made only of files a mod may have: a manifest, a frame, views and steps. Imported from GitHub, it works the same.

Turn it on from **Mods**. It asks an org admin to allow what it needs (see [Setup](#setup)), then adds **Tickets** to the sidebar.

## The board

The board has five columns. A ticket moves between them on its own: you never drag it.

| Column | What is in it |
| --- | --- |
| **Inbox** | Tickets that nobody has yet. |
| **Ready** | Tickets handed to an agent or a rule, waiting for you to start them. **Starts when free** marks those you queued to start once their agent is free. |
| **Agents working** | Started tickets whose agent is on them. |
| **Needs you** | A plan to review, finished work to review, or a question from the agent. A project started some other way (from a selection or a chat) that waits on you shows here too; click it to open the project. |
| **Done** | Finished tickets, the 30 most recent. |

Above the columns, a chip for each agent and rule shows whether it is free (a filled dot) or working, and how many open tickets it has. Click a chip to see only its tickets; click it again, or **All**, to see every ticket.

A card shows the ticket's number and title, who it is handed to, what it waits for, how many of its project's criteria are met, and the size of its pull request (`+120 −14`). In progress, it also says what the agent is doing: its steps done and the last thing it did, or else the last thing it said, or else its state ("The agent is working").

Open a running ticket to see its project: where it stands, the latest of its chat, its screenshots and the files it changed, with **Open project** to go there. Under the chat is the same reply box as everywhere in Yard: **@** to add a doc, block or project, the paperclip for files and a screenshot, and **/** for commands. It says which agent reads your reply, and what you attach goes to the agent as context. The boxes to ask for changes to a plan or the work, and to answer a question, are the same box and say the same.

The board follows the app's light or dark theme and its colors.

## Add a ticket

Click **New ticket**. A sidebar opens on the right; on a phone it takes the whole screen. Give the ticket a title and, if you like, details. The details are written in the same editor as Docs: headings, lists, checklists and code, and **@** or **/** to add a doc, a project, a block or a repository. Drop or paste a file or an image to attach it. Under **Hand to**, pick an agent or a rule, or nobody (it goes to the Inbox). **Flow** picks how the agent works: plan first, then build (`spec`), or straight to the work (`direct`). Left empty, the workspace's default. Click **Add ticket**. If something is missing, the sidebar says what and stays open.

Adding a ticket never starts it. It waits in the Inbox or in Ready while you add to its details, and starts only when you click **Start now** or **Start when free** in its drawer (see [Start a ticket](#start)).

When a ticket starts, what its details attach and reference goes to the project as context, as it does from the chat: the agent gets the files and images, and reads the docs, projects and blocks. A repository it references is checked out for the project. On the board, references and files in the details show as chips.

Agents add tickets too. With Tickets on, an agent in a chat can call `tickets.add` (a title, details, who to hand it to and whether to start when free) or `tickets.from-notes`, which turns meeting notes or a list into several tickets. Either asks you to approve before it writes. From a terminal, `yard task add "Title" --agent <name>` does the same.

You can hand a ticket to a rule ("Writing code"), to one of the crew's agents (Claude Code, Codex…), or to a [local model](local-models.md).

## Review in the drawer

Click a card to open its drawer. It opens on the tab that needs you: **Plan** or **Review** when the agent waits on you, **Project** while it works or once it is done, **Ticket** before it starts.

- **Project**: where the ticket's project stands, so the ticket stays up to date with the work. Its state and how many of its steps are done, what the agent did last, the steps of the phase it is in, the criteria met and the pull request, its screenshots (click one to see it wide), the files attached to it and the agent's report. **Open the project** shows the rest. Before the ticket starts, the tab says so.
- **Plan**: the plan the agent wrote. **Approve plan and start** lets the agent build it. To change it, write what to change and click **Send changes**: the agent writes the plan again.
- **Review**: when the work is done, the criteria met, the pull request and its size, and the agent's summary. **Open the project** shows the diff and the checks; **Mark the ticket done** closes it. When the agent asks a question, it shows here: write your answer and click **Answer**.
- **Ticket**: the details and who it is handed to (pick another and click **Save**). **Edit details** opens the same sidebar to change the title and the details. Until the ticket starts, **Start** holds **Start now** and **Start when free**; **Drop** takes it off the board.

## Start a ticket {#start}

A ticket starts only when you say so, from the **Start** part of its **Ticket** tab:

- **Start now** starts it at once, with the agent or rule it is handed to and the model picked for it (nobody, or a person: the workspace's default agent).
- **Start work…** opens the start box on Home with the ticket as a draft: its title and description as the text, its context and repositories as chips, and who works on it and where it runs in the two pickers. Change what you like and send it; closing the box starts nothing.
- **Start when free** queues it: it starts on its own once its agent is free (see below). The card says **Starts when free**. **Don't start yet** takes it out of the queue again.

An agent's `tickets.add` can ask to start when free too, and you approve that before it is written.

On the ticket's page, **Works on it** is one menu of the workspace's people and its agents and rules; an agent shows the model it works with beside it. A ticket handed to someone or to an agent waits in **Todo**. **Runs on** picks the machine its project runs on (the workspace's own machine unless you pick another computer the workspace allows).

**Repositories** lists the repositories the ticket's project works in; **+ Pick** adds them. With none picked, **Start work…** adds the repositories the title, description and context name (by name, `atlas`, or full name, `northport/atlas`, or a file of one that is attached) and offers the workspace's others under **Suggested** in the start box; click one to add it.

## Start when free {#start-when-free}

A ticket queued with **Start when free** starts on its own once its agent is free. Tickets checks every minute. For each waiting ticket, oldest first, it starts the ticket if its agent (or one of its rule's agents) is free and has not just been given another ticket. A ticket handed to an agent that is off waits.

The ticket starts as the person who turned Tickets on, so they need the right to start projects in the workspace.

## The sidebar row

The **Tickets** row in the sidebar counts the projects that need you: a plan to review, work to review or a question. Rest the pointer on it for its peek: tabs for what needs you, what is in progress and the backlog, each with its count. Click one to open it, or drag it onto a ticket to attach it. The peek is a bar beside the sidebar or a card by the row; switch in its head ([peeks](../mods/reference.md#peeks)). Esc or moving away closes it.

## Setup

Tickets asks an org admin to allow, once:

- reading tasks, projects and agents (`read: task`, `read: project`, `read: agent`); reading projects also lets the **Project** tab show a project's steps, report, files and screenshots;
- reading the workspace's computers and people (`read: computer`, `read: person`), for **Runs on** and **Works on it**;
- adding, changing and starting tasks (`core.task.create`, `core.task.set`, `core.task.start`);
- attaching context to a task and removing it (`core.task.attach`, `core.task.detach`); you can only attach things you can see yourself;
- approving a plan and replying to an agent (`core.project.approve`, `core.project.reply`).

Until then the board shows nothing and every call is refused. Each action runs with the rights of the person who uses it: someone who may not start projects cannot start one from the board.
