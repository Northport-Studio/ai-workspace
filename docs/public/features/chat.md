---
title: Chat
slug: features/chat
description: Channels for the org and for each project, direct messages, threads, and agent DMs, with @agent in any conversation, the shared composer, queued messages and question cards.
section: How-to
group: Run a project
order: 8
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/\[org\]/(shell)/chat/**
  - apps/web/src/lib/chat-web/**
  - apps/web/src/lib/composer/**
  - apps/web/src/lib/chat/AgentReply.svelte
  - apps/web/src/lib/chat/composer-commands.ts
  - apps/web/src/lib/shell/panel/RightPanel.svelte
  - packages/shared/ui/chat/MessageHoverBar.svelte
  - apps/api/src/v1/chats.ts
  - apps/api/src/v1/agent-chats.ts
  - apps/api/src/v1/conversations-org.ts
  - apps/api/src/lib/conversation-agents.ts
---

**Chat** is where people and agents talk. Open it from the rail, or press `G C`. It is org-wide, at `/<org>/chat`: the list of conversations on the left, the open one in the middle, and a thread beside it when one is open. On a phone the list shows first and a conversation takes the whole screen.

## The list

From the top:

- **Threads**: the threads you are in, newest first. Each opens beside its channel.
- **Mentions**: messages that mention you, with their count.
- **Org channels**: channels for everyone in the org, or for the members you choose.
- **Project channels**: each project's channels, with the project's colour. A channel a client can read says so.
- **Direct messages**: one person or a few.
- **Agents**: your agent accounts, and your DMs with them. A DM whose agent is at work says **working**.

Unread conversations are bold. `⌥↑` and `⌥↓` walk the list; add `⇧` to go to the unread ones only.

At the foot, set your status: **Active**, **Focusing** or **Away**, or **Clear status**.

If people chat is turned off for your org, only **Agents** shows.

## Channels and direct messages

The **+** beside **Org channels** or **Project channels** opens **New channel**: a **Name**, a **Description**, the **Project** it belongs to (**None** makes an org channel) and **Who can read it**:

| Choice | Who reads it |
| --- | --- |
| **Everyone in the org** | Every member of the org. |
| **Members only** | The people you add. |
| **The project** | Everyone in the project. |
| **With client** | The project, and the client people it is shared with. |

The **+** beside **Direct messages** opens **New message**: find people and **Open**.

A conversation's head shows its name and description, the objects linked to it, its members and who is here now. **Pinned** lists the pinned messages, **Files in channel** the files sent there, and the search field finds words in it. The **⋯** menu has **Edit channel**, **Copy link**, **Mark as read** and **Archive channel**.

## Messages {#replies}

Write in the box at the bottom (**Message #design**) and press Enter. Hover a message for its actions:

- **React** with an emoji.
- **Reply in thread** opens the thread beside the conversation. Its box can **Also send to** the channel.
- **Ask agent about this** hands the message to the **Ask** panel on the right.
- **Link to an object** ties it to an item, a doc or another object.
- **Make an item** makes an [item](items.md) from it in the conversation's project.
- **More**: **Copy link**, **Pin to channel**, **Mark unread**, **Insert into a doc**, and on your own messages **Edit** and **Delete**.

**Insert into a doc** puts the message as a card at the end of one of the project's docs. It goes into the doc you opened last in that project. If you have not opened one, you pick the doc from a list. It is there only in a conversation that is in a project.

A message that names a pull request (`[[pr:repo::12]]` or a GitHub pull request link) shows a card for it with **Open** and **Make item**. **Make item** opens the new-item dialog filled in from the pull request: its title, its branch and where it goes.

`↑` in an empty box edits your last message. Enter saves an edit, Esc cancels it.

## The composer {#attachments}

Chat, the [item conversation](items.md#an-item-s-page) and the **Ask** panel share one composer:

- `@` mentions a person or an agent.
- `#` links an object: an item, a doc, a prototype and the rest. It shows as a chip.
- `/` runs a command, as the message's first word.
- The paperclip attaches: **Upload** from this device, **From Files** in the project, or **Link object**. You can also paste or drop files and pictures on the box.

## An agent in a conversation {#mentions}

Write `@claude` (or the name of another agent) in a channel, a direct message or a thread to ask an agent. Your own agent answers, on your own account. It reads the message, the last few before it (or the whole thread) and what they link to; it never reads a conversation you are not in.

An agent never changes anything from a conversation by itself. It posts a card with what it proposes, and you confirm it. For someone else's project it suggests the change, and only the project's owner can approve it.

## Agent DMs {#workspace-chat}

Under **Agents**, open an agent, or **New agent DM** (**+**). An agent DM is your own chat with the agent in a project (`/<org>/chat/agent/<chat>`): it runs with the project's tools, answers, and makes items, docs or runs when the work needs one.

Its head has **History** (your other agent DMs, with the ones still working), **New** for another one, and **⋯**: **Fork into a new DM**, **Second opinion…** (another agent reads the conversation and answers beside this one), **Send with ⌘↵** or **Send with Enter**, **Clear conversation** and **Close DM**.

### Attach a chat to work {#attach}

A chat starts attached to nothing: ask, think aloud, plan. When it turns into work, attach it:

- **⋯ › Make a task from this chat** makes an item with the chat as its conversation.
- **⋯ › Make it the chat of a task…** gives it to an item you already have.
- Or say so: "make a task of this", "attach this to AL-12". The agent does the same.

Ask for an automation and the agent makes an empty draft, attaches the chat to it and writes the steps into it. What a chat is attached to shows as chips under its head; the × on a chip lets go of it. What it made shows as cards in the chat.

The box also has **Dictate**, **Attach a screenshot** and a ring that shows how much of the model's context the conversation uses.

`/` offers the commands:

| Command | What it does |
| --- | --- |
| `/new` | Start another agent DM. |
| `/fork` | Start a new DM from this one, with this message. |
| `/clear` | Clear the conversation: the agent starts fresh. |
| `/compact` | Summarize the conversation and continue in a new chat with the summary. |
| `/screenshot` | Attach a screenshot of a screen, window or tab. |
| `/stop` | Stop the agent's turn (while it works). |
| `/discard` | Empty the message, its attachments and context. |

Files and changes the agent made stay when you clear, compact or close.

### Context size {#context-size}

The ring by the box fills as the conversation takes up the model's context window, and turns amber from 80%. Hover it for the figure. `/compact` makes room. What an agent is given is explained in [what the AI gets](../context/what-the-ai-gets.md).

### Sending, queue and stop {#sending-queue-and-stop}

While the agent works, **Stop** ends its turn. A message you send meanwhile waits in the queue over the box. **Send now** hands a queued message to the agent at once, the **×** takes it back, and **Clear queue** takes them all back. A message marked **waiting for usage** goes once your agent account has usage again.

Commands the agent left running show there too, **in the background**, each with **Stop**.

### Questions and action cards {#questions-and-action-cards}

When the agent needs you, it asks with a card in the conversation: each question with its options, the one it would pick marked. Pick your answers and **Send answers**, or **Decide for me** to let it take its own picks. When a turn fails, a card says why, with **Retry**.

## Replies

A reply is Markdown. Names of files that exist link to them, pictures the agent made show in the reply, and references to items, docs and other objects show as chips; hover one for a preview.

## Beside a page {#pages-with-their-own-chat}

Every page with an object (an item, a doc, a file, a run) has a right panel. Its **Chat** tab is the conversation about that object with your team; until there is one, **Ask instead** asks your agent in the **Ask** tab. **Ask** answers questions about what is on the page, and **Open in Chat** moves the conversation into Chat.
