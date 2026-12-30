---
title: Agents
slug: features/agents
description: Connect Claude Code, Codex, Cursor or Grok with your own account, talk to an agent in Chat or with @ in a channel, set up a project's agents and rules, and know what an agent sees and where it runs.
section: How-to
group: Run a project
order: 7
updated: 2026-12-30
covers:
  - apps/web/src/lib/settings/sections/agent-accounts/**
  - apps/web/src/lib/settings/sections/org-agents/**
  - apps/web/src/routes/(app)/*/(shell)/agents/**
  - apps/web/src/routes/(app)/*/(shell)/chat/agent/**
  - apps/web/src/lib/chat-web/AgentDm.svelte
  - apps/web/src/lib/chat-web/agent-dm.svelte.ts
  - apps/web/src/lib/chat/AgentDialogs.svelte
  - apps/web/src/lib/state/agent-accounts.svelte.ts
  - apps/api/src/lib/agents.ts
  - apps/api/src/lib/conversation-agents.ts
  - apps/api/src/lib/conversations/agent-task.ts
  - packages/shared/ui/app/AgentAddPanel.svelte
  - packages/shared/ui/app/AgentLoginPanel.svelte
  - packages/shared/ui/resource/Picker.svelte
  - apps/web/src/lib/chat/AgentPickerPopover.svelte
  - apps/api/src/lib/crew.ts
  - apps/api/src/lib/chat/delegation.ts
  - apps/api/src/lib/chat/remote-sessions.ts
  - apps/runner/src/remote/session.ts
  - packages/shared/ui/app/RemoteSessionCard.svelte
  - packages/shared/src/contract/agent.ts
  - apps/api/src/lib/chat/prompt.ts
  - docker/box/yard-oom.sh
  - apps/runner/src/box/oom.ts
  - apps/runner/src/box/kills.ts
  - apps/runner/src/box/exits.ts
  - apps/runner/src/box/headroom.ts
  - apps/runner/src/container/deps-cache.ts
  - apps/web/src/lib/settings/ResourcesTab.svelte
  - apps/web/src/lib/settings/AgentsSettingsTab.svelte
  - apps/web/src/lib/items/MoreTab.svelte
  - apps/web/src/lib/items/ChangesTab.svelte
  - apps/web/src/lib/items/format.ts
  - apps/web/src/lib/crew/reviewer.ts
  - apps/api/src/lib/diff-reviewer.ts
  - apps/runner/src/agent/background.ts
  - apps/runner/src/agent/adapters/**
  - apps/web/src/lib/chat/FeedBackground.svelte
  - packages/shared/ui/app/BackgroundWorkList.svelte
---

Yard works with **Claude Code**, **Codex** and **Cursor**, and with **Grok**
as Experimental, through the generic ACP bridge and an API key only. You talk
to them in [Chat](chat.md), and they do the work on [items](items.md).

On a Windows computer in [direct mode](../install/runner.md#windows-direct)
agents run on the PC itself, in Git Bash: the programs they start open their
windows on your screen, and they look at them with `yard-shot screen
--window "<title>"`.

## Your own account

There is no shared organization key. Each person signs in to the agents
they use, and every message runs with the account of the person who sent
it. If you send a message without a connected agent, the chat shows
**Connect an agent to chat** with the same sign-in options, and keeps your
message until you are connected.

## Connect an agent

Open **Settings**, then **Agent accounts** under You. Each agent has a group
of its own: choose **Add account** on it. You can **Sign in** with your
account or **Use an API key**.

Signing in runs the agent's own sign-in on one of your organization's
machines, so a machine must be online. Started from a project's chat, it
runs on that project's machine when that one is online; otherwise on your
own computer first, then your organization's, then an official one. If it
fails, **Start again** lets you pick another machine.

1. Choose **Open the sign-in page** and approve Yard there.
2. **Claude Code** and **Cursor** show a code: paste it into Yard and choose
   **Submit**.
3. **Codex** uses a device code instead: copy the code Yard shows, enter
   it on the sign-in page, and Yard notices once you approve it.

If your connection drops for a moment, the sign-in waits for you. If it
takes too long, choose **Start again**.

An API key, like a sign-in, is sealed to your organization's vault: only its machines can open it, Yard's servers cannot.
The machine opens it only for the turn. It is never shown again. A key account
reads "API key" and its menu has **Replace key** instead of **Sign in again**.

Each account row shows who it is signed in as (the provider account's
email, read after sign-in), when it was last used, and what it spent this
month. "Not signed in" or "Signed out" next to its name means it needs your
attention. Its `⋯` menu has:

- **Make default**: the account that runs your work for this agent.
- **Spend cap…**: a monthly cap in dollars (counted per calendar month,
  UTC; empty for no cap), and what happens at the cap: **Pause its runs**
  (turns wait until the month turns or the cap goes up) or **Use the next
  account** (your other account for this agent takes over). An account over
  its cap reads **Over cap**.
- **Pin to a project…**: a pinned account runs only in its projects, in
  place of your default there. **×** on a project's name unpins it. Which of
  the org's agent accounts a project may use at all is a
  [grant](../projects/grants.md).
- **Rename**: another name for the account (up to 60 characters).
- **Sign in again** or **Replace key**, and **Remove**, which forgets it.

You can connect more than one account of the same agent. Signing an account
in again as a different provider account is refused and the old sign-in is
kept: "Signed in as x@…, but this account is y@…. Add it as a new account
instead."

When a turn is refused because an account needs signing in again, the chat
says so with **Sign in again**, which opens the sign-in right in the chat's
page. Once it is signed in again, there or from settings in another tab,
the notice reads "Signed in again" with **Try again** (see
[chat](chat.md#replies)).

## The org's Agents page

**Agents** in the rail (also **Settings**, **Agents** under the org) shows:

- **Default**: the agent and model (and effort) new chats and runs start
  with. A project or a chat can pick another. Only admins change it.
- **Accounts**: everyone's agent accounts, with whose they are, the projects
  they are pinned to, and what each spent this month. Agents run with each
  person's own account; the org holds no keys.
- **Crew presets**: the agents set up in projects, and which projects use
  them.

## Talk to an agent in Chat {#agent-dms}

**Chat** has an **Agents** section beside channels and direct messages. Its
**+** (**New agent DM**) starts a conversation with your agent in a project
(the first one, when you start it there); the head names the project it runs
in. It answers with the project's tools, and makes items, docs or runs when the
work needs one. With people chat off for the org, only **Agents** shows.

In an agent DM:

- **History** lists your other agent DMs, and **New** starts another.
- `⋯` has **Fork into a new DM**, **Second opinion…** (another agent reads the
  conversation and answers beside this agent's reply), **Clear conversation**
  and **Close DM**.
- The ring by the composer shows how much of the context is used; `/compact`
  summarizes and continues in a new chat.

## Ask an agent in a channel {#mention}

Write `@claude`, `@codex`, `@cursor` or `@grok` in a conversation and your own
agent answers, on your own account:

- A top-level message in a channel hands it work: it makes an item in the
  channel's project (or uses the item the message links with `#AL-12`),
  attaches the message's files and references, starts work on it (it queues
  when your account or the agent is busy) and answers in the message's thread
  with the item.
- A reply in a thread, a direct message or a project's conversation is a
  question instead. The agent reads the message and the 8 before it (or the
  whole thread), and answers there.

An agent never makes or changes anything from a conversation by itself: it
posts a proposal that you confirm, or, for someone else's project, a suggested
change that only its owner approves. Someone who cannot edit the project (a
viewer, a client guest) cannot hand work to an agent.

## A project's agents and rules {#crew}

Agents and rules belong to the project; accounts stay personal. **Settings**,
**Agents** of a project lists each agent with its model, effort and
instructions, and the accounts you bound to it (**Your accounts, tried in
order**). A new project starts with one agent per provider and a default
rule. Everyone in the project can read them, so instructions must not hold
secrets.

A **rule** says who does a kind of work: an ordered list of agents, one is
fine, and instructions of its own. **In order** takes the first agent on the
list that can work: one that is off, signed out or out of usage across your
accounts is walked past, and the next takes over. At the end of the list
**When a list has no one left** decides whether it asks you or waits for the
reset. **Agent picks** lets the lead agent choose, only from the list. An
agent's and a rule's instructions reach every turn, also in a terminal. An
item's **More**, **Crew** tab shows the rules that apply to its work. Work a
deleted rule would get goes to the default rule, which cannot be deleted.
Changing the project's rules needs a project owner.

Your account is never used for someone else's turn, and theirs never for yours.

An agent can hand part of the work to a rule with
[`yard crew run`](../reference/cli.md#inside-a-yard-box). The child gets only
the task it was given, and when it finishes it wakes its parent without ending
the parent's turn. By default at most 5 children run at once per turn, one
level deep; both are settings on the **Agents** page under **Working
together**. When the next turn runs on another agent or account, it is told
what it has not seen, and the chat shows that as a line.

### Specs, tags, first tasks and the lead {#lead}

Each agent on the project's **Agents** page also has:

- a **spec**: how it works and what it is good at, sent with every turn it runs;
- **Give it first**: tasks it gets before the others, one per line ("3D
  models", "Windows builds"). The list is not exclusive: the lead still picks
  by the task;
- **tags** such as `3d`, `windows` or `review`;
- **Runs on**: a machine's name, or what it needs (`windows`, `gpu`). Empty
  means the project's own machine;
- **notes** for people, which are never sent to an agent;
- **The lead**: the agent that hands work on. A project has one. Making
  another agent the lead takes the role from the old one.

Rules made before these fields existed carry over once: each agent on a rule
gets the rule's name as a tag, and the first line of the rule's instructions
as a first task. A tag you remove stays removed.

In a chat with two or more agents, the agent is told who the others are and
what each gets first. It hands a task to one by name with
[`yard agent call`](../projects/agents-calling-agents.md). The task runs in a
child chat of the same conversation, under that agent's name, and its end wakes
the caller, just like `yard crew run`. If the agent runs on another machine,
it works there in a [live session](#remote-sessions). If no machine that fits
is online, the call fails with `no_computer` and names the one that is
offline; the lead then asks you whether to wait or to have the work done on
the project's machine (`--computer any`). `yard agent list` shows the agents
and their specs.

### An agent on another machine {#remote-sessions}

An agent whose **Runs on** names another machine (or what it needs, like
`windows` or `gpu`) works on that machine in a session of its own when
another agent [calls it](../projects/agents-calling-agents.md) (see also
[Work on another computer](../projects/another-computer.md#agent-sessions)):

- **Live in the chat.** The chat that called it shows a card that follows the
  session while it runs: what the agent is saying, its last steps, and the last
  lines its commands printed. **Stop** ends it. When it ends, the card shows a
  summary of the reply (or why it failed); **Show details** opens the rest
  again, and **Open its chat** opens the session's own chat.
- **Its own folder.** The session works in `sessions/<session>` under that
  machine's data folder, shown on the card. Each of the project's
  repositories is in it as a git repository of its own, on the branch
  `yard-session`, whose first commit is the item's state, so `git diff`
  there shows what the agent changed. It never touches the item's own
  checkout, and two sessions never share a folder. Later messages in the same
  session work in the same folder.
- **Kept for review.** The folder stays after the session ends. Nothing in it
  reaches the item by itself: the agent says in its reply what it changed
  and where. Folders unused for longer than the machine keeps archives
  (`archiveDays`, 30 days by default) are removed; one with a session running
  is never removed.

This needs the other machine on 0.62.0 or later. With an older one, that
machine becomes the item's remote computer instead, and the agent runs its
builds there with `yard remote run`. Bringing the repositories along needs a
[storage bucket](../projects/another-computer.md), as remote runs do. If the
machine is offline when you send a message in the session, the message fails
and says so; send it again once the machine is back. Which machines a project
may use is a [grant](../projects/grants.md); see
[Machines](../computers/machines.md).

### Who builds, who reviews, ask before {#review}

The top of the project's **Agents** page has four rows, and changes save as
you make them:

- **Who builds**: the model used when nobody picks an agent in the composer.
- **Who reviews**: an agent of the project, or **Nobody** (the default).
  When an agent's turn on an item ends having changed the item's diff, the
  reviewer reads that diff before you do, in the item's box, on the account
  of the person whose turn it was. It leaves its comments on the lines they
  are about, as ordinary diff comments written in its name, which you answer,
  send to the item's agent or resolve on the item's **Changes** tab, and the
  item's conversation gets one line saying how many it left. If it cannot (no
  account of yours for that agent, an answer it could not read), it says why.
  One review runs at a time per item, a turn that leaves the diff as it was is
  not reviewed again, and nothing ever waits on a review.
- **Accounts**: the accounts agents run on here.
- **Ask before**: what agents stop and ask about on every item. A new
  project starts with **Deleting data**, **New secrets** and **Merging to
  main**; **+ Add** types your own, and **×** removes one. Every agent is told
  the list with every turn. With **Merging to main** on it, finished work waits
  for a person's **Merge**: Yard does not queue it for merge by itself, and the
  API refuses a merge nobody pressed. Editors change these two rows; the limits
  below stay the owners'.

## Models and effort

Pick the agent and model from the model button in any composer: the
chat's, an agent DM's, or the [Plan it composer](items.md#plan-it)'s:

| Agent | Models | Effort |
| --- | --- | --- |
| Claude Code | Fable, **Opus**, Sonnet, Haiku | low, medium, high |
| Codex | **Default**, then the models its CLI offers your account | what the CLI offers (low to xhigh) |
| Cursor | **Auto** | none |

When a person has not picked one, the project's default applies (**Who
builds** on the project's **Agents** page), then the organization's (the
**Default** on the org's **Agents** page, set by admins). When none of those
names a model, the agent's default model (in bold) is used. The model button
always names the model a message runs with.

Codex lists the models its CLI offers the account you signed in with: a
ChatGPT plan offers fewer than an API key. Yard asks the CLI when you sign in,
and again after a turn once a day. **Default** passes no model, so Codex runs
the default of your plan; the reply then names the model it ran. A model your
account is not offered (one picked before, or a project default) gives way
to the default, and the chat says so.

A [local model](local-models.md) you serve yourself can be an agent too.

## Agents run only in containers

An agent never runs on Yard's servers or directly on the machine. It
runs inside a container (a box) on the project's machine. Your sign-in is
handed to the box for one turn and removed when the turn ends.

There are two places an agent works:

- In **Chat** (an agent DM, or a project's conversation), it works in the
  project's own box, in the project's files: it can write notes and docs,
  look at uploads, and read the repositories, which are read-only reference
  copies there. It does not change code; code changes happen on an item.
- On an **item**, it works in that item's box. It writes the plan, then
  changes code in the item's worktrees and commits it. It never pushes or
  opens pull requests: people do that from Yard after reviewing the work, or
  Yard does it when the agent finishes. It can read from GitHub (`git fetch`)
  to bring in the base branch; it has no `gh` access, pull requests are managed
  in Yard, which is how **Resolve with the agent** fixes a pull request that
  conflicts. See [repositories and git](repositories-and-git.md).

Agents can take screenshots of what they build with a headless browser.
An item's agent saves them to `.yard/screenshots/`, and the item shows them
under **More**, **Screens** (see [items](items.md)).

Agents put things on a canvas in a tidy way: a repository file goes on as a
linked, read-only code block rather than a copy, a note opens sized for what
it holds (wide when it has pictures or tables).

## How big an agent's box is

Each box gets the CPU cores, memory and `/dev/shm` (shared memory, which
browsers and parallel test runners use) set in the project's **Settings**,
**Resources**. The project's limits apply to every box; under **Items**, an
owner can give one item's box more (or less) of each, and that box restarts
to apply it. `/dev/shm` defaults to 1 GB, at most half the memory limit.

Inside the box, `nproc` and `free` report the box's limits, not the whole
machine's, and `YARD_CPUS` and `YARD_MEMORY_MB` say them plainly. The agent is
told the same in its instructions, and runs heavy checks one at a time when
there is less than 8 GB.

When an item's box starts with less than 8 GB of memory, under 4 CPUs or
under 512 MB of `/dev/shm`, the item's conversation gets one line saying so,
with a **Resources** link for project owners to that item's limits. It is said
again only after the limits change.

## When a command runs out of memory

A project can cap how much memory each of its boxes may use (in the
project's **Settings**, **Resources**, **Limits**). When a command an agent
runs (a type check, a test suite) pushes its box over that limit, the kernel
ends it. Yard says so by name instead of leaving a bare `Killed`:

- In the command's own output, which the agent reads:
  ``yard: `bun run check` was killed: the box hit its 4 GB memory limit (peak 4.0 GB). Run the tests in smaller batches or one file at a time.``
- In the chat, as a line with the command, the limit and the peak, and, for
  project owners, a **Raise memory limit** link to the limit (on an item, to
  that item's own limits). Several kills within a few seconds are one line.
  The agent reads this line in its next turn too.
- When the agent program itself is ended for memory, its turn's error says
  so, with the limit and the peak. When it was stopped any other way, the
  error does not mention memory.

Agents are told not to just run the same command again, but to run tests in
smaller batches or one file at a time, or to borrow memory for one command:

```sh
yard run --memory -- bun run check
yard run --memory 8g -- bun test
```

That works when an owner has set **Check runs may use up to** under the
memory limit. A project without a memory limit has nothing to borrow:
`yard run --memory` then says the command can use what the machine has,
and runs it. The box's limit is raised in place while the command runs (it
does not restart) and goes back afterwards, after an hour at the latest. It
is raised only when the machine has the extra memory free, plus 1 GB, and is
not under heavy load; otherwise the command runs at the normal limit and says
why. The command always runs, and `yard run` ends with its exit code.

## When a command is killed for another reason

Exit code 137 means a process was ended with SIGKILL, and memory is only one
of the reasons. Whatever ended a command, its own output says which, so the
agent does not guess:

- **The box's task limit.** A box may run 8,192 processes and threads at
  once. Past that nothing new can start, and test runners or Chromium's tabs
  crash:
  ``yard: `bun run check` failed: the box reached its limit of 8192 processes and threads, so some could not start. Run fewer test files at once.``
- **Yard stopped it**, and why: an earlier session left it running when a
  new turn started, someone stopped it from the chat, the agent's turn was
  stopped, or the box was stopped (idle, paused under load, replaced
  for new settings):
  ``yard: `bun test ./e2e` was stopped by Yard: an earlier session left it running, and a new turn started in this box.``
- **A signal from inside the box**, when none of the above explains an
  exit 137: a tool's own time-out or a `kill -9`. It was not memory and not
  Yard.

When a box itself ends without Yard stopping it (the machine ran out of
memory, Docker restarted), the chat of the turn running there says **The box
stopped unexpectedly**, with what Docker reports.

Checks started with `yard run` are not tied to the shell that started them:
when the agent's shell is ended (at the end of its turn, or by its own
time-out), the check goes on, Yard shows how it ends, and a new turn does
not stop it. Ctrl-C, a stop from the chat or `--timeout` ends it. A run
killed with SIGKILL reads **Out of memory** only when the box's memory
was the cause; otherwise it reads **Killed**, with the cause.

The project's **Resources** page shows each box's peak memory and how many
processes were ended for memory in the last 24 hours, with the most recent
command.

Dependencies an agent installed in a worktree are kept: when an item's
worktree is removed (the item is done or closed) its `node_modules` are put
aside and come back when it is checked out again with the same lockfile, and
a new item on the same repository and lockfile starts with a linked copy of
another item's. Whoever installed them, they stay writable for every member
of the project, so anyone's `bun install` works on any item. Package caches
(bun, npm, pnpm) live in the project's home and move with the project. Agents
are told to install only when the lockfile changed or a module is missing.

## What an agent is told

With every message, the agent gets:

- where it is, which repositories are there and which of them it may
  change;
- the blocks you selected (with the text of notes) or, with nothing
  selected, none (on an item: a list of everything linked to it; see
  [account preferences](account-preferences.md#default-context) for the account setting that changes this);
- the lines you highlighted in a repository ([repositories and
  git](repositories-and-git.md));
- files you attached;
- the recent conversation and your message.

An item's agent also gets the instructions and the plan. Highlights set
priority, but the agent can still read the whole repository.

Every agent is told to write a data structure (database tables, an API
payload, a config file) in a spec, plan or doc as a [Schema
block](notes.md#schemas) rather than as nested lists, and other tabular facts
as a Markdown table.

It is also told to judge test and typecheck failures with `yard tests
compare`, and to fix only the new ones: what already fails on the base branch
is not its to chase ([test baselines](test-baselines.md)).

Every agent is told how to change files: its own edit tool for one or two
edits, [`yard edit`](../reference/cli.md#inside-a-yard-box) for more in one
call, its write tool for a new file, and never a throwaway script.
`yard edit` checks every edit before it writes anything, so an edit that no
longer matches fails loudly instead of being skipped. Claude Code is also
stopped when it runs Python that rewrites files, and told to use `yard edit`
or its edit tool instead; Codex and Cursor get the rule only.

When you ask an item's agent for a follow-up round, for example after its
pull request was merged, it creates the follow-up itself with
[`yard project create`](../reference/cli.md#inside-a-yard-box) instead of
offering a card, and says what it created. The follow-up starts from the
default branch as it is on GitHub, keeps the repositories and linked blocks,
and already holds the agent's instructions, so you see them on its **Plan**
tab as soon as it is created. It is not started: its agent turns that draft
into a full plan once you open it and send a message.

To hand work to another open item, or coordinate work that overlaps, an
item's agent writes to that item's agent itself with
[`yard project message`](../reference/cli.md#inside-a-yard-box), or leaves a
note on its canvas with `yard project note`. A message starts the other
agent on it (after its current turn when it is busy) and the other agent can
answer the same way; an answer from a turn a message started never wakes
the sender back, so two agents cannot keep each other running. Inside one chat,
a message to another agent shows as a card with its attachments, its reply does
wake the sender, and the exchange stops at the project's **Turn limit** (4 by
default), or does not start when **Agents can message each other** is off. An
item whose work has not started only gets the message, and is not started by
it: the message also lands on its canvas as a note, so its agent has it in full
when someone starts the work.

Because each message carries its own context, a conversation can continue
with another person's account, another agent, or on another machine.

### Which repositories the agent reads

In Chat, the agent works only with the repositories that are part of your
request:

- the repository blocks you selected;
- the repositories of code excerpts in the context;
- a repository your message names;
- for an investigation, the repository blocks on its tab, and for **Draft
  monitors**, the repositories you chose in the dialog.

"The repo" in your message means those. The other repositories of the
project are named to the agent but it is told not to open, search or quote
them, and to put nothing from them on a canvas or in a doc. When your request
needs one, the agent asks first with a question card that names it. Once you
agree, it can use that repository for the rest of the chat. With your
[context setting](account-preferences.md#default-context) set to the whole project, the repository
blocks of every canvas count.

This is an instruction to the agent, not a lock: the project's copies are
all in the same box. An item's agent only sees the repositories of its item.

## Work left running in the background

An agent can start a long command and end its turn without waiting for it:
"the full test run is going in the background, I'll pick up when it
finishes". Yard notices every process the turn left running in the item's
box, and the item reads **Background** ("Background work") instead of done.
The chat lists each one under the agent's last reply, with how long it has
run and a **Stop** button for each.

- A process that listens on a port (a dev server, an API) is a server: it
  gets an **Open** button (the page opens in a new tab at a private address,
  signed in to Yard, see [Open a server running in a project](ports.md)), and
  nobody waits for it. An item with only servers left running reads done, the
  chat lists them under **Serving in the box**, and the agent is not woken
  when one ends or is stopped. A server stays up across later sessions until
  someone stops it. A database started with `yard pg start` or `yard redis
  start` belongs to the box and is not listed at all. When a port starts
  listening while you have the chat open, the chat asks under the list whether
  to [publish it](ports.md#publish-a-port) at an address of its own; a
  published one says where ("Public at …").
- When the last of the others ends (or is stopped), the agent carries on **in the
  same chat** by itself: Yard tells it which commands finished and when,
  and which were stopped and by whom. It reads their output where it sent
  it (Yard cannot know an exit code). Only that turn decides whether the
  work is done.
- A message you send meanwhile runs as usual; the agent is told what still
  runs, and the work stays followed.
- **Stop** on the item, or in its chat once the turn has ended, also stops its
  background work, and nothing is picked up after.
- Pull requests are not merged while background work runs (servers aside):
  merge once it has ended, or stop it first.
- A restart of Yard does not end the work: the item still reads
  **Background**, and a turn the restart cut off carries on once the machine
  is connected.
- Before a new session starts on an item, processes an earlier session
  left behind are stopped, so they do not fight the new one for ports, the
  database or memory. The chat says which ones were stopped. Work a chat is
  still waiting on, in this or another chat of the item, is kept.
- A turn cut off by its machine carries on by itself, up to three times. The
  chat line says why when Yard knows: **the computer stopped answering for
  35 s**, **the computer restarted** (**after it was killed for memory** when
  it was), or **the box ran out of memory**; otherwise **the computer lost its
  connection**, or **the box stopped unexpectedly** when its container ended
  without Yard stopping it. The agent that carries on is told which of its
  commands were stopped; checks started with `yard run` keep running, and a
  new session never stops them either.
- Claude Code keeps its own background shells (`run_in_background`) open in
  the same turn; the item shows the same background state, and the agent
  continues in its own session when they finish (for up to 6 hours, after
  which they are followed like any other process).

A process that clears its own environment, or a service started outside the
box (an app the machine hosts), is not followed.

## When an account runs out of usage

When an agent account hits its AI usage limit, its turns wait instead of
failing, in every chat that uses it; other people's accounts carry on. They
start again by themselves when the provider said the limit resets, or with
**Resume** in the chat. See [chat](chat.md#sending-queue-and-stop). An item
whose turn waits reads "Held by a usage limit".

A turn stopped by the limit partway through its work is not started over.
What it did is kept in the chat, and at the reset the agent carries on where
it stopped, in the same session, rather than being sent your message again.
A multi-agent run it had going (Claude Code's workflows) is resumed from its
journal, which Yard keeps with the chat's transcripts: the agents that
finished are not run again.

When the account's last seen usage was 70% or more of a window, the agent is
told how much is left and asks before starting a large run, such as a
workflow of many agents, so it can wait for the reset instead.

## Plan limits

What each agent tells Yard about its account's limits, shown in the chat's
usage indicator:

| Agent | Tokens | Cost | Plan limits |
| --- | --- | --- | --- |
| Claude Code, signed in with a subscription | yes | yes | 5-hour and weekly windows (and per-model weekly ones when Claude has them), with their reset times |
| Claude Code with an API key | yes | yes | none |
| Codex | yes | no | none (not reported by `codex exec`) |
| Cursor | no | no | none |

Limits are what the agent CLI reports during a turn, kept with the time they
were seen. When a window is used up, its reset time is when waiting turns
start again, if the error itself did not say.

## When an agent needs you

An agent can end its reply with questions, shown as a form in the chat, or
with an offer to connect something that is missing. See
[chat](chat.md#questions-and-action-cards). An item whose agent asks reads
**Asks you**.

Asked about a doc, the agent asks what is open in the doc itself instead, in
the section the question is about; questions about anything else still come
as the form in the chat. See [questions from the agent](notes.md#questions).
This needs a machine on 0.31.0 or later; with an older machine the agent asks
in the chat.
