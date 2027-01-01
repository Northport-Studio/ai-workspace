---
title: Repositories and git
slug: features/repositories-and-git
description: Connect GitHub repositories to your organization, attach them to a project, read them in Files, review an item's changes with comments and conflicts, and push and open pull requests as yourself.
section: How-to
group: Run a project
order: 5
updated: 2026-12-30
covers:
  - apps/web/src/lib/repos/**
  - apps/web/src/lib/settings/sections/repos/**
  - apps/web/src/lib/settings/sections/org-github/**
  - apps/web/src/lib/settings/sections/github-accounts/**
  - apps/web/src/lib/items/ChangesTab.svelte
  - apps/web/src/lib/items/changes.svelte.ts
  - apps/web/src/lib/code/git.svelte.ts
  - apps/web/src/lib/code/GitPanel.svelte
  - apps/web/src/lib/code/ConflictEditor.svelte
  - apps/web/src/lib/code/manual-merge.svelte.ts
  - apps/web/src/lib/code/conflict-markers.ts
  - apps/web/src/lib/code/worktree-actions.svelte.ts
  - apps/web/src/lib/code/WorktreeDialog.svelte
  - apps/web/src/lib/conflicts/**
  - packages/shared/ui/git/**
  - packages/shared/ui/diff/**
  - apps/api/src/lib/comments-box.ts
  - apps/api/src/lib/github/pulls.ts
  - apps/api/src/lib/repos.ts
  - apps/api/src/v1/github.ts
  - apps/api/src/v1/repos.ts
  - apps/runner/src/git/hunk.ts
---

Yard works with GitHub repositories in two steps. A repository is connected
to your organization once; after that a project attaches it, and each
agent's work happens in a worktree of it on a branch of its own. Changes go
back to GitHub as commits and pull requests made by you.

## Before you start

Two connections are needed, and Yard asks for each when it is missing:

1. **The Yard GitHub App, once per organization.** An organization admin
   installs it under **Settings**, **GitHub app**, on the GitHub account
   that owns the repositories. It decides which repositories Yard may see.
   The page lists the installations as **Installed**, **Suspended** or **Not
   installed yet**.
2. **Your own GitHub account, once per person.** Under **Settings**, your
   **GitHub** section, choose **Link GitHub**, or paste a **Token**: a
   personal access token that can read and write contents and pull requests
   (and workflows, to push changes under `.github/workflows/`). You can link
   more than one account; **Make default** picks the one used unless a
   repository says otherwise, and **Who pushes** shows which account pushes
   to which repository.

You see only repositories that are both in the organization's installation
and visible to your own GitHub account. Pushes, pull requests and merges
always use your own connection, and commits carry your GitHub name and
email, so work on GitHub is attributed to you. Without a connection those
actions are refused. If Yard can no longer use your connection, it offers
**Reconnect**.

## Connecting a repository

**Settings**, **Repos** at the organization level lists every repository
connected to it. **Add a repository** connects one your GitHub account can
see, or creates a new one. **Disconnect** takes one away again once no
project uses it.

A project then attaches the repositories it works in: its **Settings**,
**Repos**, which also sets its main repository and who can edit.

### Contributing to someone else's repository

To contribute to a repository you cannot push to (an open source project,
for example), fork it on GitHub and connect **your fork**. Yard sees that it
is a fork and marks it **Fork**. Projects push their branches to your fork,
and their pull requests open on the repository it was forked from, from your
fork's branch (`you:branch`), into the branch of the same name there
(usually `main`). Merging them is up to that repository's maintainers,
unless your account may merge there.

## Reading a repository in Files

The [Files app](files.md) lists a project's repositories in its column,
each with its branch. Open one to browse its folders. The inspector beside
it shows the repository's remote, **Branch** (the branch the project reads
it at, with a picker to read another), whether its copy is cloning, fetching
or offline, **Fetch**, **Read-only**, **Find a file** (`⌘O`) and **Search**
(`⌘⇧F`, the text of every file).

The reference copy is only read: nothing is uploaded, renamed or edited in
it. A file of it opened in the editor says so. Changes are made on a
project's branch, in a worktree.

## Read-only repositories

A repository that is only there for reference (a design system, another
team's service) can be marked **Read-only** in its inspector. Agents and
people read it; nothing is written to it:

- new work only reads it, and no worktree of it is made (`yard worktree add`
  is refused);
- nothing is written to or pushed from a worktree of it made before, and
  automatic pushes and pull requests skip it;
- agents are told it is a reference that must not be changed.

Turn **Read-only** off to undo it. Fetching still works.

## The branch work starts from {#the-branch-a-project-starts-from}

New work starts each repository from the project's main branch on a branch
of its own, and its pull request goes back into it. A repository added to
running work later can start from another branch:
`yard worktree add <repo> --base <branch>` in the box. A branch that is not
on GitHub is refused, and nothing is created.

Work that follows other work (a sub-item on its parent's branch) starts from
the parent's branch, pushed first, its pull request going into it. It is
rebased when the parent's branch moves (never while its own agent works; a
conflict goes to its agent), and moved onto the main branch once the
parent's merges.

## Worktrees in the Code app

The [Code app](code.md) opens a worktree in the editor. Its **Git** tab in
the bottom panel shows the branch and how far it is from its base, its
uncommitted changes or the whole branch ("Compare with main"), each file's
diff with **Open in editor**, and **Push** and **Open PR** (or the pull
request once there is one).

A worktree's menu has **Rename branch…** (before it is pushed: a branch that
was pushed keeps its name) and **Remove worktree…**: its checkout goes, its
branch stays, and working on it again checks it out again. Removing asks
first when there are uncommitted files, since those would be lost.

## An item's Changes tab

An [item](items.md)'s **Changes** tab shows what its agent changed, per
repository. **What to show** picks **Uncommitted**, the last commit, the
whole branch since its base, or one commit (**Pick a commit**). Each file
opens its diff, unified or split (**Diff layout**, kept). `J` and `K` walk
the files, `V` ticks one viewed and folds it. A long diff shows only its
start.

Each block of changes has **Revert this change**. After you confirm, Yard
takes just that hunk back out of the worktree. Nothing is committed. On
uncommitted changes it is simply gone; on a commit's diff it becomes an
uncommitted change you can commit or discard.

### Comments on lines

Point at a line of a diff and press the **+** at its start to comment on
that line. The thread hangs under the line, and everyone with access to the
project sees it as it is written; `@name` tells someone. Under it:

- **Send to agent** posts the comment to the item's chat, quoting the file,
  the line and what was said, and the agent works on it there. Its button
  then reads **Send again**. **Send N comments to …** above the files sends
  every open comment of the repository in one message.
- **Answer** adds to the thread.
- **Resolve** marks it done; **Reopen** brings it back.

The agent reads the comments with `yard comments list` and resolves what it
addressed with `yard comments resolve <thread> --note "<what was done>"`.
The thread then shows **Resolved by** the agent, with the note as its
answer. When the line a comment is on no longer reads as it did, the
comment is listed as **Outdated**. See the [CLI reference](../reference/cli.md).

### Conflicts

The item's conflicts are settled on the same tab. There are two kinds.

- **A file two writers changed** (you and an agent, say): the three-way view
  shows **Ours** and **Theirs** per change, with **Take ours**, **Take
  theirs**, **Take both**, or **Use the proposal** when an agent proposed a
  result; **Ask the agent** hands it over.
- **A merge of the base left half done**: **Resolve manually** merges the
  base into the branch and keeps the conflicts in the files. Each conflict
  offers **Take ours**, **Take theirs** and **Take both**, or you edit the
  result. **Save file** writes it; **Start over** goes back to what was
  saved. **Commit merge** is offered once no conflict is left. Nothing is
  pushed until you push. **Abort merge** puts the worktree back where it was.

Files that are not text, or too large to edit there, keep the branch's
version; to settle those differently, abort and ask the agent.

To have Yard push, resolve conflicts and merge several finished items one
after the other, queue them for merge (see [runs](runs.md)).

## What agents and terminals may do on GitHub

In an agent's turn, `git fetch origin` works with the Yard GitHub App's
access, which can only read the project's repositories: agents never get
your own GitHub connection, so they cannot push, and they have no `gh`
access to manage pull requests. Pushes happen from Yard, as you, to the
repository's own address on GitHub; a push from a checkout whose git
settings point elsewhere (`insteadOf`, a push URL, a proxy) is refused, and
fetches go to the repository's own address too, whatever `origin` says.

A [terminal](terminals.md) gets the same read-only access: `git fetch` and
`gh pr view` work, and `yard git push` pushes the project's branches as you,
through Yard. The token is only in that process's environment, never in a
file.

A worktree made with plain `git worktree add` is not one Yard manages:
nothing in it is pushed or shown under Changes, and `yard worktree list`
prints it as not managed. The agent is told about such checkouts at the
start of each turn and asked to move their work to its own branch.
