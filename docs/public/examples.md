---
title: Example uses and prompts
slug: examples
description: Ways teams use Yard, each with a prompt you can copy into Items or a chat.
section: How-to
group: Examples and tips
order: 1
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/*/*/items/**
  - packages/shared/ui/objects/StartWork.svelte
  - apps/web/src/lib/composer/Composer.svelte
  - apps/web/src/lib/container/done-bar.ts
  - apps/web/src/lib/chat-web/AgentDm.svelte
  - apps/web/src/lib/chat/AgentReply.svelte
---

Each example says what to put in a doc, what to link, and a prompt to
start from. To have an agent do the work, type the prompt in **Items**
and press **Plan it**: the agent plans it for you to approve first (see
[Your first item](tutorials/first-project.md)). To ask about something
without changing any code, use **Ask** (`⌘J`) or a chat. Link the doc,
the files and the repository in the message with **Attach** or `#`
([Pointing an agent at things](tutorials/pointing-agents.md)).

## Fix a bug from a report

Put the bug report in a doc (paste the issue link, the screenshot and
the error from the logs into it), make an item with **Plan it**, and link
the doc and the repository in the item's conversation:

```text
Fix the crash in the screenshot. The stack trace is in the note. Find the
cause, fix it, and add a test that fails without the fix. Do not change the
public API.
```

## Build a feature from a sketch

Drop the mockup into a doc, write the behaviour under it as a checklist,
and link the doc and the repository:

```text
Add bulk select to the asset grid as in the sketch. Shift-click selects a
range, the floating bar offers Move to folder and Delete, and Delete can be
undone for 8 seconds. Use the existing BulkActionBar component.
```

## Build UI with the design system

Keep a design system doc (see [tips](tips.md)), link it, and link the
mockup of the screen you want built:

```text
Build the settings page in the mockup with the components in the design
system doc. No new colours or spacing values: use the tokens. Match the
mockup at desktop and phone widths.
```

## Write up research without a repository

Items do not need a repository. Attach the interview notes, the survey
export and the links:

```text
Summarise the interviews into the five most common problems, with a quote
for each and how many people mentioned it. Put the numbers in a table and
write the result as findings.md.
```

At the end, **Take files into the workspace…** brings the write-up into the
project's files.

## Get up to speed on a repository

Add the repository and ask in a chat:

```text
Explain how authentication works in this repository: where sessions are
created and checked, and which files I would change to add passkeys.
```

## Review a pull request with context

Link the item the work came from and the repository:

```text
Review the open pull request against this item's plan. List every acceptance
criterion it does not meet yet and anything it changes that the plan does
not ask for.
```

## Plan before building

**Plan it** already has the agent plan before it works. When you want a
longer plan to keep and discuss first, ask for it in a doc:

```text
Do not change any code yet. Read the repository and the notes, and write a
step-by-step plan for moving image uploads to the storage bucket, with the
risks of each step. Write it as plan.md.
```

## Turn a meeting into tasks

Paste the meeting notes into a doc and link it:

```text
Turn these notes into a checklist of tasks, one line each, with the person
named next to it where the notes say who. Group them by area.
```

## Show numbers as a picture in the chat

Ask in a chat for a view instead of a table of text. The agent draws it in
its reply with stat boxes, a chart or a drawing:

```text
Show this week's signups by day as stat boxes for the total and the change,
and a bar chart under them.
```

**Save to mod** under the drawn view keeps it as a draft of one of your
mods. See [Views in a chat](mods/views.md#chat).

## Make a small mod for one project

Ask an item's agent for a mod that lives in the project's repository, under
`.yard/mods/`:

```text
Make a mod in .yard/mods/standup that counts the commits on main since
yesterday with a script step and shows the number on a project tab.
```

It is a commit, not a draft, and it is on in that project only. The
[Pulse example](mods/examples/pulse.md) is a whole one to copy from; see
[Config files in .yard/mods](mods/config-files.md#project-mods).

## Hand part of the work to another computer

When a step needs a machine with a GPU or another platform, ask the
item's agent to call an agent there:

```text
Have the agent on the GPU computer run the image benchmark on this branch
and report the numbers; carry on with the docs meanwhile.
```

That agent works in its own folder on that computer, and its turns stream
into the item's conversation as it runs. See [Work on another computer](projects/another-computer.md).
