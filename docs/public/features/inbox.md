---
title: Inbox
slug: features/inbox
description: One Inbox for what wants you, in threads: mentions, review requests, agent questions, client mail, tests and automations, with snooze, folders, sources and rules.
section: How-to
group: Work together
order: 14
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/\[org\]/(shell)/inbox/**
  - apps/web/src/lib/inbox/**
  - packages/shared/ui/inbox/**
  - apps/api/src/v1/inbox.ts
  - apps/api/src/v1/inbox-sources.ts
  - apps/api/src/lib/inbox/**
---

**Inbox** in the rail (`/<org>/inbox`) is where everything that wants you
arrives, across all projects, as threads. Conversations with people and
agents are in [Chat](chat.md); Inbox is for what needs an answer, a look or a
decision.

## Views

The sidebar lists the views:

| View | Shows |
| --- | --- |
| **All inbox** | Everything below that is not archived or snoozed |
| **Mentions** | Mentions of you and comments in threads you are in |
| **Review requests** | Pull requests waiting for your review |
| **Agent messages** | Questions, proposals and conflicts from agents |
| **Client mail** | Mail that came in through one of your addresses |
| **Tests and CI** | Failed test runs and CI |
| **Automations** | What an [automation](automations.md) sent you |
| **Assigned to me** | Threads you own |
| **Snoozed** | Threads waiting until later |
| **Sent** | Threads you wrote in, newest first |
| **Archive** | Threads you archived |

Your folders follow the views. Over the list, **All**, **Unread** and **From
agents** narrow it further; there is also a project filter and **Search**.
**Mark all read** is in the head, and **New message** writes to an agent or
to people (it opens the conversation in Chat).

The list is in day groups, newest first. A row's badge says what it wants:
**Needs you** (approve a change or a proposal), **Question**, **Failed** or
**Review**.

A thread about an item that has run also shows:

- the run's number, which opens the run;
- the machine it ran on;
- the lines its box added and removed, and how many files they touch
  ("6 files");
- while the run is going, the step it is on and a progress bar.

## A thread

Pick a thread to open it beside the list. Its toolbar has **Reply**,
**Archive**, **Snooze**, **Move to** (a folder), **Create item** (or **Open
item** once there is one), **Link to…** (an item, a run or another object),
and "2 of 31" with previous and next.

Right-click a thread in the list for the same actions, plus **Done**, **Mark
read**, **Copy link** and **Delete thread**. For a thread about an item, **Open
its item in a new tab** is there too.

Under the subject, the thread's offers are buttons: approve a change, answer
a question, retry a failed run, confirm a proposal. Once someone takes one,
it says what was done and by whom.

**Chat in this thread** is a conversation inside the thread for your team and
agents: the sender of a client mail never sees it. Write `@claude` there to
ask an agent.

**Snooze** offers **Later today**, **Tomorrow** (08:00), **Next week** (Monday
08:00), and, for a thread about an item, **Until the item is done** and
**Until tests pass**.

## Keys

With the list focused (not while typing):

| Key | Does |
| --- | --- |
| `J` / `K` | Next / previous thread |
| `Enter` or `O` | Open |
| `R` | Reply |
| `E` or `#` | Archive |
| `S` | Snooze |
| `D` | Done |
| `M` / `U` | Mark read / unread |
| `X` | Select |
| `L` | Link to an object |
| `C` | New message |

## Sources, rules and folders

**Sources and rules** (`/<org>/inbox/rules`) has three parts.

- **Sources**: where threads come from. **Add source** makes a **Mail
  address**, **GitHub reviews**, **Tests and CI** or **Automation** source. A
  new source's hook address is shown once, when it is made or rotated. Each
  source has an on/off switch.
- **Rules**: run top to bottom on each new thread. A rule says **When a
  thread** comes from someone or a domain, is sent to an address, has words in
  the subject or an attachment, or comes in as a kind of thread; **Then** it
  files it in a folder or a project, gives it to someone, labels it, marks it
  read, skips the inbox or sets a reply due time. **Test on my inbox** shows
  which threads already there it would match before you save. Only
  organization admins can change rules.
- **Folders**: where rules and **Move to** file threads. Add, rename, reorder
  and delete them here.

## On a phone

The list takes the screen and a thread opens as a screen of its own with
**Back**. The views and folders are a sheet from the head. See
[the phone app](../install/phone.md).
