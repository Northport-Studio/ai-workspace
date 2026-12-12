---
title: Repositories and git
slug: features/repositories-and-git
description: Connect GitHub repositories to your organization, add them to a workspace, highlight and extract code, and commit, push and open pull requests as yourself.
section: How-to
group: Run a project
order: 5
updated: 2026-12-12
covers:
  - apps/web/src/lib/repos/**
  - apps/web/src/lib/canvas/repo-menu.svelte.ts
  - apps/web/src/lib/canvas/repo-branch.svelte.ts
  - apps/web/src/lib/canvas/repo-branch-tags.ts
  - apps/web/src/lib/canvas/repo-block-menu.ts
  - apps/web/src/lib/workspace/work-draft.svelte.ts
  - apps/web/src/lib/workspace/start-composer.svelte.ts
  - packages/shared/ui/app/composer/ComposerChips.svelte
  - apps/web/src/lib/canvas/repo-refs.svelte.ts
  - apps/api/src/lib/github/pulls.ts
  - apps/web/src/lib/org-settings/RepositoriesSection.svelte
  - apps/web/src/lib/canvas/blocks/Repo.svelte
  - apps/web/src/lib/canvas/repo-status.svelte.ts
  - apps/web/src/lib/code/diff.ts
  - apps/api/src/lib/repos.ts
  - apps/web/src/lib/canvas/blocks/Code.svelte
  - apps/web/src/lib/code/RepoExplorer.svelte
  - apps/web/src/lib/code/explorer.svelte.ts
  - apps/web/src/lib/code/repo-updates.svelte.ts
  - apps/web/src/lib/project/ProjectChanges.svelte
  - apps/web/src/lib/code/git.svelte.ts
  - apps/web/src/lib/terminal/TerminalPanel.svelte
  - apps/web/src/lib/project/diff-review.svelte.ts
  - apps/api/src/lib/comments-box.ts
  - apps/runner/src/git/hunk.ts
  - apps/web/src/lib/state/github.svelte.ts
  - packages/shared/ui/canvas/RepoBlock.svelte
  - packages/shared/ui/container/WorktreeChecklist.svelte
  - apps/web/src/lib/settings/logo.svelte.ts
  - apps/api/src/lib/workspace-logo.ts
  - packages/shared/ui/resource/Picker.svelte
  - apps/web/src/lib/canvas/repo-refs.ts
  - packages/shared/ui/container/CommitPicker.svelte
  - packages/shared/ui/container/GitActionBar.svelte
  - apps/web/src/lib/project/ConflictNotice.svelte
  - packages/shared/ui/container/GitOperationDialog.svelte
  - apps/web/src/lib/code/ConflictEditor.svelte
  - apps/web/src/lib/code/manual-merge.svelte.ts
  - apps/web/src/lib/code/conflict-markers.ts
  - apps/web/src/lib/container/git-ladder.ts
  - apps/api/src/v1/fs.ts
  - apps/api/src/lib/repos.ts
  - apps/api/src/v1/github.ts
  - apps/api/src/v1/repos.ts
---

Yard works with GitHub repositories in two steps. A repository is connected to
your organization once; after that you add it to a workspace's canvas, and
remove it from there, like any other block. The workspace reads a repository
from a read-only reference copy. Changes happen in projects, each on its own branch, and go
back to GitHub as commits and pull requests made by you.

## Before you start

Two connections are needed, and Yard asks for each when it is missing:

1. **The Yard GitHub App, once per organization.** An organization admin
   installs it under **Settings**, **Repositories**, on the GitHub account that
   owns the repositories. It decides which repositories Yard may see. The
   admin's own GitHub account must be able to see the installation: one that
   belongs to someone else's account is refused ("not yours").
2. **Your own GitHub account, once per person.** Under **Account settings**, **GitHub**,
   choose **Connect GitHub**, or **Use a token instead** to paste a
   personal access token that can read and write contents and pull requests
   (and workflows, to push changes to files under `.github/workflows/`).

You see only repositories that are both in the organization's installation
and visible to your own GitHub account. Pushes, pull requests and merges
always use your own connection, and commits carry your GitHub name and email,
so work on GitHub is attributed to you. Without a connection those actions
are refused. A push that adds or changes a GitHub Actions workflow
(`.github/workflows/`) also needs the App's **Workflows** permission; when it
is missing, Yard says so and names the file. If Yard can no longer use your
connection, it says it "needs to be renewed" with a **Reconnect** button.

## Connecting a repository

A repository is connected to the organization, under **Settings**,
**Repositories**: pick it from what your GitHub account can see, or create a
new one. Every workspace of the organization can then add it to its canvases.
An admin disconnects it there too, once no workspace shows it and no project
works in it; Yard says which workspace still has it.

### Contributing to someone else's repository

To contribute to a repository you cannot push to (an open source project, for
example), fork it on GitHub and connect **your fork**. Yard sees that it is a
fork and shows "Fork of `owner/name`" under it in **Settings**,
**Repositories**. Projects push their branches to your fork, and their pull
requests open on the repository it was forked from, from your fork's branch
(`you:branch`), into the branch of the same name there (usually `main`). Yard
follows those pull requests there: their state, whether they can be merged,
their descriptions and the open criteria. Merging them is up to that
repository's maintainers, unless your account may merge there.

The switch next to "Fork of …" keeps a fork's pull requests on the fork itself
instead, for a fork you work on as your own copy. A fork connected before Yard
recognised forks gets its "Fork of …" line when it is connected again.

A project's follow-up branches (a sub-project on its parent's branch) exist only
in your fork: their pull requests can only open once they target a branch the
other repository has, so open the parent's first.

## Reading a file at a branch or worktree

**Everything** lists the repositories (filter **Repositories**), and **More in workspace**, **Manage repositories** opens a page of them. A pinned repository (on **Pinned**) shows the branch the workspace reads; hovering it shows its branch, open pull requests and last push to its default branch. Clicking one opens its page on **Overview**: its open pull requests, its recent pushes to the default branch, its open issues and its branches, each with a tab of its own (**Pull requests**, **Branches**, **Issues**, **Pushes to main**), and **Files** for its tree. On **Files**, **Search** (or ⌘/Ctrl+Shift+F, from any tab of the page) searches the text of every file of the repository; the hits are listed by file, and a hit opens its file with that line marked. Every pull request, branch, issue and push there is a context item: drag it into the context box, onto a project, a doc or the composer, pin it, or use its buttons. A file opens in a tab, read only. The picker at its top right reads it at another branch or in a project's worktree.

Select lines and a menu offers **Ask**, **Start a project from this**, **Attach to a project or your context** and **Copy a reference**. Its chip is the selection: drag it onto a chat, a tab, the context box or a project in the sidebar. Selected text in a doc offers the same.

## Adding a repository to a canvas

Choose **Add** in a canvas's toolbar, then **Repository**. Search the list and pick a
repository to place it on the canvas. The list is what the organization has
connected. **Connect a repository…** connects another one from your GitHub
account without leaving the canvas, and **Create repository** makes a new
private repository on GitHub, connects it and adds it.

There is nothing to set up in the workspace in between: Yard fetches its
copy when the block is added.

## Removing a repository from a canvas

Delete its block. The repository stays connected to the organization, so it
can be added again, here or on another canvas. When no canvas or doc of the
workspace shows it any more (its block or a code excerpt of it), Yard removes the
workspace's copy a few seconds later; **Undo** brings the block back, and the
copy with it. The copy stays for as long as a project still works in the
repository.

The repository block says three things at a glance:

- **The workspace's main branch of it**, with the commit it is at and when it
  was last fetched. When that is not the repository's default branch on
  GitHub, a line under it says so: "Main branch here. GitHub's default is
  `main`."
- **The projects working in a worktree of it**, under "N projects" and
  "merge into" the main branch: each with its pull request number and its changes.
  Click one to open that project.
- **Four buttons**: **New project** (the Write spec dialog with the
  repository as context), **Pull requests** and **Branches** (each with its
  count once known, see below) and **Explore files**.

A block made taller also lists its top-level files. Everything else is in
its `⋯` menu (see below). It always says what is true now, without
reloading the page:

- **Cloning…** or **Fetching…** while the computer copies or updates it.
- **The computer is offline.**, with since when, while the workspace's computer
  is away.
- If the last copy or update failed, why, when it happened and when it was
  last tried (for example "4m ago, checked just now").

A failure is not the last word. When the computer comes back, Yard tries the
repository again, and it keeps trying every few minutes while the computer is
online. The error goes away as soon as an attempt works. `yard repo list`
in a terminal reports the same status as the block.

The copy follows its branch. Where the Yard GitHub App is installed, a push
updates it straight away; otherwise it is fetched every couple of minutes
while the block is on screen. The block's files, its code excerpts and the
explorer change with it.

## The block's menu

The `⋯` button in the block's header, or a right-click on the block, opens
its menu:

- **This canvas** (the workspace's copy of the repository): **Main branch** (with the branch), **Mark as
  read-only** or **Allow edits**, and **Refresh test baseline** (with how old
  the baseline is, and how many tests fail on it).
- **On GitHub**: **Projects merge into** (with the main branch; shown here,
  set with **Main branch**) and **Open on GitHub**.
- Then **Ask the agent**, **Comment**, **Link to project** and
  **Show on sheet**, and last **Remove from canvas…**, which asks first.

## Choosing the main branch

Each workspace keeps a main branch for every repository it has. It starts as
the repository's default branch on GitHub, and can be any other branch, for
example `develop` or `release/2.4` when that is where work is based.

**Main branch** in the block's menu lists the repository's branches,
newest first with the default branch on top, each with its last commit and
tags: `default`, `PR #n` for a branch with an open pull request, and `in a
project` for a branch a project works on. Pick another branch and it is the
main branch from now on: the block's files, its code excerpts and the
explorer all follow, new projects start from it, and their pull requests go
into it (also those opened with **Open PR** in the Git view). Follow-up
projects an agent creates with `yard project create` start from it too.
Someone who can only view the canvas cannot change it.

Projects that already exist keep the branch they started from: their pull
requests still go there.

## Pull requests and branches

The repository block's **Pull requests** and **Branches** buttons each
open a window you can move and resize, listing the repository's open pull
requests (author, target branch, whether it has conflicts, how its checks
went) or its branches.

Every row has **New project from this**. Pick what the project is for:
**Work on it**, **Fix conflicts**, **Fix review comments / CI** or **Review**
(a branch offers **Work on it** and **Review**). The Write spec dialog
opens with the repository block as context and instructions for that intent,
which you can change.

The last choice, **Only create the branch** (on a pull request **Only check it
out**), asks for no task: **Create branch** makes the project with its
worktree on a branch of its own, named after the branch or pull request, and
no agent starts. Give it a task later in the project's chat or spec.md.

- A project from a **pull request** works on the pull request's own branch,
  so what it pushes updates the pull request. A branch can be checked out in
  one place only: when another project already works on it, or the workspace
  reads the repository at it, creating the project is refused and says where
  it is. Pull requests from forks are listed but cannot start a project,
  since their branch is not in the repository.
- A project from a **branch** works on that branch as it is: its commits are
  in the worktree, and what the project pushes updates it. In the dialog you
  can switch to a branch of its own that starts there instead. The branch the
  workspace reads always gets a new branch.

The lists need GitHub access to the repository: your own connection, or the
organization's GitHub App.

## The branch a project starts from

In the **Write spec** dialog every repository that gets a new worktree has a
branch button: a new branch from the workspace's main branch (the default), a new
branch from another one, or an existing branch as it is (see
[Projects and specs](projects-and-specs.md)). With no instructions written,
**Create empty project** makes the project with its branches and starts no
agent; when exactly one other branch is picked, the project is named after it.

The [work composer](canvas.md#work-composer) offers the same choice without
the dialog. With **Work** chosen, each repository chip (one you added, or a
repository block among the chips) shows where the project starts, `new from
main` by default. Click it for **Where the project starts**: **A new branch
from main**, **A new branch from another one** (the chip then reads `new from
release/2.4`) or **An existing branch, as it is**, from a searchable list with
each branch's last commit. Under them it says where the pull request goes:
into the branch a new branch starts from when you picked one ("The pull request
goes into `release/2.4`, the branch it starts from."), otherwise into `main`,
the main branch. A branch still to be picked holds the project until it is: the
line under the composer says "Pick the branch for …, or go back to a new
branch."

A fourth choice, **Read-only reference**, makes no branch at all: the project
gets a copy of the repository to read, at `main` or at a branch you pick from the
same list, with no branch of its own and no pull request in it. The chip then
reads `read-only` (or `read-only at release/2.4`), and the popover says "Read
only: the project makes no branch and no pull request in this repository." Any
branch on GitHub can be read, even the workspace's own or one another project
works on. A repository the workspace marks read-only offers only this choice, so
you can still pick the branch it is read at.

With **Ask** (or **Investigate**) chosen, each repository chip names the branch
the agent reads, `main` by default, or the branch the chip came in at (dropped
from a branch row, or named by a doc). Click it for **Which branch to read** and
pick another from the list: the question is answered from that branch. An Ask
that becomes a project checks its repositories out read-only, at the branch
picked.

A repository added to a project later can start from another branch too:
`yard worktree add <repo> --base <branch>` in the project's box. A branch that
is not on GitHub is refused, and nothing is created.

A [sub-project](projects-and-specs.md#sub-projects) starts each repository its
parent works on from the parent's branch, pushed first, its pull request going
into it. It follows that branch: rebased when the parent's branch moves (never
while its own agent works; a conflict goes to its agent), and moved onto the
main branch, with its pull request, once the parent's merges.

## Working in the repository's own checkout

By default every project gets a worktree of its own: a separate copy of the files on a `ctr/<project>` branch.
For a big repository (a 2 GB game, say), or a team that works on one thing at a time, checking those files out
again for every project costs time and disk. **Settings → Projects → Checkout** chooses what a new project gets:

- **Worktree** (the default): a new worktree per project, as above.
- **The repository's own checkout**: the project works in `repos/<repo>` itself. No files are copied.

When you start a project, its options show the checkout, preset to the workspace's. The project keeps its choice
when the workspace setting changes later.

In the repository's own checkout a project works on the workspace branch (usually `main`), or on a new branch
`ctr/<project>` made in the same checkout. Its prompt and `yard worktree list` name the real path and branch.

- **One project at a time.** Only one open project can hold a repository's checkout. Starting a second one asks
  you to use a worktree for it, or to wait until the first project is closed or archived.
- **Nothing is reset.** While a project holds the checkout, Yard's fetches never reset it or touch work that is
  not committed.
- **No push by itself.** On the workspace branch Yard never pushes for the project. The project's Changes tab
  lists the commits that are not pushed yet, and a person pushes them. When "Merging to main" is in the
  workspace's Ask before list, Yard asks first. On a new branch, pushing and pull requests work as they do for
  worktrees.

## Read-only repositories

A repository that is only there for reference (a design system, another
team's service, a spec repository) can be marked read-only in a workspace:
**Mark as read-only** in its block's `⋯` menu. A lock and "read-only"
show on the block. From then on:

- New projects only read it. The **Write spec** dialog shows it as
  read-only and cannot switch it to a worktree, and repositories the
  context names are checked out read-only. Its chip in the work composer
  still picks the branch it is read at.
- No worktree of it is made: adding one from a project (or `yard worktree
  add` in a box) is refused, and a checkout an agent makes by hand is not
  adopted.
- Nothing is written to or pushed from a worktree of it made before it was
  marked, and automatic pushes and pull requests skip it.
- Agents are told it is a reference that must not be changed.

**Allow edits** in the same menu undoes it. Fetching still works.

## Test baseline

A repository with a test config has a **test baseline**: the commit it was
taken at and how many tests and type errors fail there. **Refresh test
baseline** in the block's `⋯` menu shows how old it is and how many fail, and
takes a new one. Agents use it to tell their own failures from the ones already on the
branch: see [Test baselines](test-baselines.md).

## Workspace logo

A workspace shows a small logo next to its name in the top bar, the
workspace switcher and the list of workspaces; without one it shows its
initials. When the first repository is added, the picture of its owner on
GitHub becomes the logo. Change it in the workspace settings under
**General**, **Logo**:
**From GitHub** takes it from one of the workspace's repositories,
**Upload…** takes a picture from your computer, and **Remove** goes back to
the initials. A picture in the workspace's files (on **Everything**) becomes the logo with **Use as workspace
logo** in its menu. Pictures are cropped to a square and made small in the
browser before they are saved.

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

A Markdown file opens rendered, as a page, and a JSON file as a tree. Two
tabs in the top right corner of the block, **View** and **Raw**, switch
between that and the file's text. The choice is kept on the block, so
everyone sees the same; someone who can only view the workspace switches for
themselves.

The JSON tree folds: click an object or an array to open or close it.
**Expand all** and **Collapse all** do it for the whole document, and the
filter keeps only the keys and values that match what you type. JSON that
does not parse, a file too large to read whole, and an excerpt of a few
lines of JSON are shown as text.

## The Git view

Each project works in a git worktree on its own branch. The Git view, on the
project's **Changes** tab (**Git**), shows its worktrees. Each worktree has a card with its repository,
branch, lines added and removed, and one button for the next step:

- **Commit** while there are uncommitted changes. Write a message and press
  **Commit**.
- **Push** once there are commits GitHub does not have yet.
- **Open PR** once the branch is pushed.
- **Merge** while the pull request is open and GitHub can merge it. Yard
  asks first, then squashes the branch into its base on GitHub, as you.
- **Resolve conflicts** when the pull request conflicts with its base, and
  **Checking…** while GitHub is still working that out.
- **Finish or abort the merge…** when a merge was left half done.

Under the card's head, a bar shows where the branch stands: **↑** commits
ahead of its base (for example `main`), **↓** commits behind it, the number
of changed files, and the pull request with whether it can be merged. It
also has the actions that move the branch:

- **Fetch** asks GitHub what is new. Nothing in the worktree changes; the
  counts are current afterwards.
- **Pull** appears when the branch on GitHub has commits you do not have
  here. It only ever fast-forwards: if both sides have new commits, nothing
  changes and Yard says so.
- **Update from main** appears when the branch is behind its base. It
  merges the base into the branch (Yard never rebases and never
  force-pushes). If that would conflict, the worktree is left exactly as it
  was and the conflicting files are listed.
- **Migrations numbered twice.** When the branch and its base both added a
  drizzle migration with the same number (`0042_…sql` on each side), the
  update does not stop on `meta/_journal.json` and the snapshots: the
  base keeps its numbers, the branch's migrations move up after the base's
  highest, and the journal and snapshots are made again (with the
  repository's `drizzle-kit generate` when it is installed in the
  worktree, or else by adding the moved entries to the base's journal). The
  merge is committed without the agent, and the message says what moved.
  Only when something else conflicts too is the agent asked.

When a pull request conflicts, a card lists the files and offers **Resolve
with the agent**: Yard fetches the base and asks the agent, in your chat,
to merge it. The files the request names are read again as it is sent, so
they are the ones that conflict then. The agent is asked to read each conflicted file, settle it, run the checks and
commit. Nothing is pushed: when the agent is done, **Push** sends the merge
and GitHub looks at the pull request again. A merge that stopped half way
can be handed to the agent the same way, or undone with **Abort the
merge**, which puts the worktree back where it was.

To resolve the conflicts yourself, pick **Resolve manually**: next to
**Resolve with the agent** on the card, in the dropdown of **Resolve
conflicts** in a finished project's next-step bar, or in the **Finish or abort
the merge…** dialog. Yard fetches the base, merges it into the branch and
keeps the conflicts in the files, then opens the Changes tab on that
repository, where the conflict editor takes the place of the diff:

- The files in conflict are listed on the left (a list box on a phone), each
  with how many conflicts it has left.
- Each conflict shows what this branch has (**Yours**) and what the base
  brings (**Theirs**). Pick **Keep yours**, **Keep theirs**, **Keep both**,
  or **Edit result** to write the lines yourself. A choice can be changed
  until the file is saved. **Keep yours**, **Keep theirs** and **Keep both**
  above the conflicts settle the whole file at once, and **Edit whole file**
  opens it as text, conflict markers and all.
- **Save file** writes the file to the worktree; **Start over** goes back
  to what was saved.
- **Commit merge** is offered once no conflict is left in any file. It saves
  what is not saved yet and commits the merge. It is refused while a file
  still has conflict markers. Nothing is pushed: **Push** sends the merge
  and GitHub looks at the pull request again.
- **Abort merge** puts the worktree back where it was before the merge.

Files that are not text, or too large to edit there, are kept as this
branch has them; a file deleted on one side stays deleted. To settle those
differently, abort and ask the agent.

To have Yard push, resolve conflicts and merge several finished projects
one after the other, queue them for merge (see
[Projects and specs](projects-and-specs.md#merge-queue)).

Pushes, opened and merged pull requests and new conflicts are also
recorded as lines in the project's chat. A conflict is said once per base
commit, in the project's main chat: syncing again or pushing a commit that
does not fix it says nothing new (see [Chat](chat.md#pushes-and-pull-requests-in-the-chat)).

In an agent's turn, `git fetch origin` works with the Yard GitHub App's access,
which can only read the repositories in the workspace: agents never get your
own GitHub connection, so they cannot push, and they have no `gh` access to
manage pull requests. Pushes happen from Yard, as you, to the repository's
own address on GitHub; a push from a checkout whose git settings point
elsewhere (`insteadOf`, a push URL, a proxy) is refused, and fetches go to the
repository's own address too, whatever `origin` says. A terminal gets the same
read-only access as an agent, never your own connection: `git fetch` and
`gh pr view` work, and `yard git push` pushes the project's branches as you,
through Yard. The token is only in that process's environment, never in a
file. What an agent asks Yard to do on GitHub (fetch, add a checkout, create a
project) uses the GitHub App, never your connection.

A project's Changes tab also lets you change which repositories it has. A
read-only checkout has **Make writable**, which puts it on the project's
branch where it is, keeping what is in it. Under the cards, **+ owner/repo**
adds a worktree of any repository in the workspace that the project does not
have yet. Agents do the same from the project's terminal with
`yard worktree add <repo>` (see [the CLI reference](../reference/cli.md#inside-a-yard-box)).
A worktree made with plain `git worktree add` is not one Yard manages: when it
sits in the project's folder, beside the project's own checkout of that
repository or deeper, the project's **Repositories** card lists it under
**Not managed by Yard** with its path and branch, and `yard worktree list`
prints it too. Nothing in it is pushed or shown under Changes; move the work to
the project's branch in its own checkout and remove it with
`git worktree remove`, or with **Remove** on its row. Remove first says how
many commits its branch has that the project's branch lacks and whether it has
uncommitted changes; the branch itself is kept. The project's agent is told
about such checkouts at the start of each turn and asked to move their work.
One made in the project's folder for a repository the
project has no checkout of yet becomes the project's worktree.
With **Delete worktrees when done** on, a checkout is removed once its pull
request merges, and `yard worktree list` shows it as `removed`. The next
message to the project's agent, Start, or `yard worktree add <repo>` checks it
out again on the project's branch, from the base branch when the old one is
gone.

Beside the card, choose **Uncommitted changes**, **All changes** or a single
commit to read its diff file by file. Shift-click a second commit to select
the commits between them: the files and diffs then show their combined
change, from before the oldest to the newest, under a heading such as
"3 commits · abc1234..def5678". A plain click selects one commit again. An
uncommitted change to one file can be discarded. Viewers, and everyone while the computer is offline, can read
diffs but not change anything.

The first few files open by themselves. Lockfiles, minified files and very
large changes start closed, so opening the page stays fast. A file with a
long diff shows its first 400 lines, with a button for the rest.

### Comments on lines

Point at a line of a diff and press the **+** at its start (or reach it with
Tab) to comment on that line. The comment hangs under the line, as
"Alex Kim on line 43", and everyone with access to the workspace sees it as it
is written; `@name` tells someone. Under it:

- **Send to Claude Code** (or whichever agent the project has) posts the
  comment to the project's chat, quoting the file, the line as it read and
  what was said, and the agent works on it there. The thread then says
  "Sent to Claude Code 2m ago" (and who sent it, when it was someone else),
  and its button reads **Send again**. **Send N comments to …** above the
  files sends every open comment of the repository in one message, leaving
  out the ones already sent that nobody has written in since; the toolbar
  says how many those are.
- **Answer** adds to the thread.
- **Resolve** marks it done; **Reopen** brings it back. Answering a resolved
  thread opens it again.

The agent reads the comments with `yard comments list` (each with its id, the
line as it read and whether it is outdated) and resolves what it addressed
with `yard comments resolve <thread> --note "<what was done>"`. The thread
then shows **Resolved by Claude Code**, with the note as the agent's answer,
and the people in the thread are told. The agent can also answer without
resolving (`yard comments reply`). See the
[CLI reference](../reference/cli.md).

A file's head counts its open comments. When the line a comment is on no
longer reads as it did (the agent changed it, or the change was reverted),
the comment is listed under the file as **Outdated**, with the line as it
read. Comments belong to the project; viewers read them but cannot write.

### Revert this change

Each block of changes (a hunk, "Lines 41 to 47") has **Revert this change**.
After you confirm, Yard takes just that hunk back out of the project's
worktree. Nothing is committed. On **Uncommitted** the change is simply gone
(it was never committed, so it cannot be brought back). On a commit's diff,
or **Branch**, that part of the commit is undone in the worktree as an
uncommitted change: commit it, or discard it to bring the change back.
If the file no longer has the change as shown (the diff moved on since you
loaded it), nothing changes, Yard says so, and the diff is read again. It
needs Yard 0.52 or newer on the computer; an older computer says to update it.

The chevron before a repository's name collapses its card. A collapsed card
keeps its name, branch and number of changed files, and Yard reads nothing
from git for it until you expand it again. The browser remembers which cards
you collapsed, per workspace, project and repository.

## The Git panel

**Git** in the bottom bar opens a panel under the work with every project worktree in the
workspace (on a phone it is in the bar's **…** menu, and fills the screen). Each row has **View diff**, which opens that project's Changes tab,
or **Open PR** when a finished project's branch is pushed but has no pull
request yet.

A commit linked from a project's chat or work opens its diff over that pane, without leaving the page
(see [what opens in place](projects-and-specs.md#opens-in-place)).

For the full path from spec to merged pull request, see
[projects and specs](projects-and-specs.md).
