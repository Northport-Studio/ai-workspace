---
title: Repositories and git
slug: features/repositories-and-git
description: Add GitHub repositories to a workspace, highlight and extract code, and commit, push and open pull requests as yourself.
section: Features
order: 5
updated: 2026-10-05
covers:
  - apps/web/src/lib/repos/**
  - apps/web/src/lib/canvas/repo-menu.svelte.ts
  - apps/web/src/lib/canvas/repo-branch.svelte.ts
  - apps/web/src/lib/canvas/blocks/Repo.svelte
  - apps/web/src/lib/canvas/repo-status.svelte.ts
  - apps/web/src/lib/code/collapsed.svelte.ts
  - apps/web/src/lib/code/diff.ts
  - apps/api/src/lib/repos.ts
  - apps/web/src/lib/canvas/blocks/Code.svelte
  - apps/web/src/lib/code/RepoExplorer.svelte
  - apps/web/src/lib/code/explorer.svelte.ts
  - apps/web/src/lib/code/GitView.svelte
  - apps/web/src/lib/code/WorktreeCard.svelte
  - apps/web/src/lib/code/git.svelte.ts
  - apps/web/src/lib/workspace/BottomArea.svelte
  - apps/web/src/routes/**/git/+page.svelte
  - apps/web/src/lib/state/github.svelte.ts
  - packages/shared/ui/canvas/RepoBlock.svelte
  - packages/shared/ui/canvas/RepoPicker.svelte
  - packages/shared/ui/canvas/BranchPicker.svelte
  - packages/shared/ui/container/GitCard.svelte
  - apps/api/src/v1/github.ts
  - apps/api/src/v1/repos.ts
---

Yard works with GitHub repositories. A workspace keeps a read-only reference
copy of each repository you add. Changes happen in projects, each on its own
branch, and go back to GitHub as commits and pull requests made by you.

## Before you start

Two connections are needed, and Yard asks for each when it is missing:

1. **The Yard GitHub App, once per organization.** An organization admin
   installs it from **Settings → Repositories** on the GitHub account that
   owns the repositories. It decides which repositories Yard may see.
2. **Your own GitHub account, once per person.** Go to **Account → GitHub**
   and choose **Connect GitHub**, or **Use a token instead** to paste a
   personal access token that can read and write contents and pull requests.

You see only repositories that are both in the organization's installation
and visible to your own GitHub account. Pushes, pull requests and merges
always use your own connection, and commits carry your GitHub name and email,
so work on GitHub is attributed to you. Without a connection those actions
are refused. If Yard can no longer use your connection, it says it "needs to
be renewed" with a **Reconnect** button.

## Adding a repository

Choose **Add → Repository** in the canvas toolbar. Search the list and pick a
repository to place it on the canvas. **Connect a repository…** adds one from
your GitHub account to the organization, and **Create repository** makes a
new private repository on GitHub and adds it.

The repository block shows its name, its branch and its files once the copy
is ready. It always says what is true now, without reloading the page:

- **cloning…** or **fetching…** while the runner copies or updates it.
- **The runner is offline.**, with since when, while the workspace's runner
  is away.
- If the last copy or update failed, why, when it happened and when it was
  last tried (for example "4m ago · checked just now").

A failure is not the last word. When the runner comes back, Yard tries the
repository again, and it keeps trying every few minutes while the runner is
online. The error goes away as soon as an attempt works. `yard repo list`
in a terminal reports the same status as the block.

## Choosing the branch

The branch on the repository block is a dropdown. Pick another branch and the
workspace reads that one from now on: the block's files, its code excerpts
and the explorer all follow, and new projects start from it and open their
pull requests against it. It cannot be changed while the canvas is
read-only.

## Browsing and highlighting

Choose **Explore files** on the block, or double-click it, to open the
explorer in a panel over the canvas. It has three columns:

- **Files**: the tree, with a filter. A star on a file highlights it.
- **Code**: the open file with line numbers. Click a line number to pick it;
  `Shift`+click picks a range. Add an optional **Note** and press
  **Highlight lines**, or **Highlight file** with no lines picked.
- **Highlights**: every highlight with its note, which you can edit or
  remove. Click one to jump to it.

Highlights tell agents where to look first. They can still read the whole
repository.

## Extracting files as blocks

With a file open, press **Extract this file**, or **Extract these lines**
with lines picked. The code becomes a read-only block beside the repository
block, joined to it by a line. Right-clicking a file in the tree offers
**Extract as code block** too, and **Add to canvas as a file** for a plain
file block.

## The Git view

Each project works in a git worktree on its own branch. The Git view shows
them all: open the Files view and switch to **Git**, or open a project and
choose its **Git** tab. Each worktree has a card with its repository,
branch, lines added and removed, and one button for the next step:

- **Commit** while there are uncommitted changes. Write a message and press
  **Commit**.
- **Push** once there are commits GitHub does not have yet.
- **Open PR** once the branch is pushed.
- **Merge** while the pull request is open. Yard asks first, then squashes
  the branch into its base on GitHub, as you.

A project's Git tab also lets you change which repositories it has. A
read-only checkout has **Make writable**, which puts it on the project's
branch where it is, keeping what is in it. Under the cards, **+ owner/repo**
adds a worktree of any repository in the workspace that the project does not
have yet. Agents do the same from the project's terminal with
`yard worktree add <repo>` (see [the CLI reference](../reference/cli.md#inside-a-yard-box)).
A worktree made with plain `git worktree add` is one Yard does not know about.

Beside the card, choose **Uncommitted changes**, **All changes** or a single
commit to read its diff file by file. An uncommitted change to one file can
be discarded. Viewers, and everyone while the runner is offline, can read
diffs but not change anything.

The first few files open by themselves. Lockfiles, minified files and very
large changes start closed, so opening the page stays fast. A file with a
long diff shows its first 400 lines, with a button for the rest.

The chevron before a repository's name collapses its card. A collapsed card
keeps its name, branch and number of changed files, and Yard reads nothing
from git for it until you expand it again. The browser remembers which cards
you collapsed, per workspace, project and repository.

## The Git panel

**Git** in the footer opens a panel with every project worktree in the
workspace. Each row has **View diff**, which opens that project's Git tab,
or **Open PR** when a finished project's branch is pushed but has no pull
request yet.

For the full path from spec to merged pull request, see
[projects and specs](projects-and-specs.md).
