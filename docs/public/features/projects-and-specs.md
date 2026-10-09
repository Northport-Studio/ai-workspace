---
title: Projects and specs
slug: features/projects-and-specs
description: Turn a selection on the board into a spec, let an agent build it in its own container, and finish with pull requests.
section: How-to
group: Run a project
order: 6
updated: 2026-10-09
covers:
  - apps/web/src/lib/container/**
  - apps/web/src/lib/workspace/ContainersSidebar.svelte
  - apps/web/src/routes/(app)/*/w/*/c/**
  - packages/shared/ui/container/**
  - apps/api/src/v1/containers.ts
  - apps/api/src/lib/containers.ts
  - packages/shared/src/progress.ts
  - apps/web/src/lib/workspace/project-selection.svelte.ts
  - apps/web/src/lib/workspace/QueueMergeDialog.svelte
  - apps/api/src/lib/merge-queue.ts
  - apps/api/src/v1/merge-queue.ts
---

A **project** is one piece of work handed to an agent. It starts from a
spec, runs in a container of its own, and ends with pull requests. Projects
are listed in the left sidebar, under its **Workspace** row, and in the
**Projects** menu in the top bar. Each row shows the project's progress, its
status, how far its task list is and `+N −N`, the lines its branch adds and
removes. The sidebar sits beside the page, in the same place on the board,
the Files view and every project page, so going from one to another moves
only what is right of it. It collapses to a rail: **Workspace**, then one
status icon per project (`⌘B`, or `Ctrl+B`). Open or collapsed is one setting
for every page, and it is kept across reloads. A project's views (**Spec**,
**Context**, **Progress**, **Files**, **Git**, **Apps**) are tabs at the top
left of the row under its header; on its board that is the board's toolbar row.
On a window narrower than 900px, a phone or a tablet, there is no sidebar:
the **Projects** button in the top bar (with the number of projects) opens
the organisation, the **Workspace** row and the projects as a drawer from
the left. Pick one to go to it;
tap outside, press `Esc` or swipe the drawer to the left to close it.

## Create a spec

Select the blocks that describe the task on the board and choose
**Write spec** in the selection bar. With nothing selected, only the
pinned blocks are used: the dialog lists them under **Always included
(pinned)**, and pinned blocks go into every new project anyway. You can also
start one with **New project** in the projects sidebar.

The **Write spec** dialog has:

- an instructions field for what the project should do: the chat's
  composer, where you can attach files, type `@` to attach a workspace file,
  use `/attach` and `/model`, and dictate with the microphone button. Its
  send button (or `Enter`) creates the project;
- the blocks it starts from, as chips you can remove, plus any
  [pinned blocks](chat.md#context), which are always included;
- a **Repositories** list: for each repository, choose **new worktree** (the
  agent may change it) or **read-only** (it may only read it). Repositories
  that a selected repo or code block points at come first, marked **from
  context**: they are always checked out, as a worktree unless you switch
  them to read-only. A repository of a pinned block is checked and locked,
  marked **pinned**: every new project gets it;
- the agent and model to use.

Choose **Create project**. You need a connected agent; see
[agents](agents.md).

The instructions may stay empty when the project has context: at least one
block or repository. Then tick **No instructions: the agent will work from
the context only**; **Create project** stays off until you do. The agent works
out the task from the context, and its first reply names the blocks and
repositories it used.

**Create without starting** sets the project up, with its worktrees and an
empty spec, but runs no agent. It starts when you send the first message in
its chat or write in spec.md (a few seconds after you stop typing).

A new project is first named after the instructions. A few seconds later an
agent's quick model suggests a short title and a branch name, and the project
takes them before the agent's first commit: the title, and a branch
`ctr/<type>-<slug>` such as `ctr/fix-login-redirect`, made unique in the
repository. If no suggestion comes, the first name stays. A title you typed
yourself is kept.

## Start without a spec

When the task is clear and you just want it done, choose
**Start work without a spec** in the selection bar instead. It opens the
same dialog set to **Start right away** (the switch under the instructions
changes it either way; the button then reads **Start work**). The project is set up
the same way, shows **Setting up** meanwhile, and the agent starts working
in the worktrees as soon as it is ready, from your instructions and the
blocks you picked. There is no spec to review; the Spec tab shows the
instructions instead, and you can still write a spec there to steer it.
Questions, **Stop** and **Done** work as for any project.

## What a project is

Each project gets its own directory, its own container on the runner and,
for every repository you chose as a worktree, a worktree on a branch of its
own (`ctr/<slug>`, or the suggested `ctr/<type>-<slug>`; a project started from
a pull request works on that pull request's branch); read-only ones are checked out without a branch. A repository
the context points at is always checked out, read-only if nobody chose it.
The project's **Context** tab says how that project has each repository. The
blocks you selected are copied into the project's context and stay on the
workspace board as well.

The project page has the tabs **Context**, **Spec**, **Progress**,
**Files**, **Git** and **Apps** (keys `1` to `4` for the first four;
[Apps](apps.md) runs the project's apps), under the project's title,
status, changed lines and **More** menu.
**Terminal** in the footer opens a shell in the project
([terminals](terminals.md)). To go back to the workspace board, choose a
board under **Boards** in the sidebar.

### Rename a project

Choose **Rename** in the project's menu (the `⋯` on its sidebar row, or
**More** beside the project's title), or click that title. Enter
saves, Escape leaves the title as it was. Everyone in the workspace sees the
new title at once: in the sidebar, the toolbar and the browser tab.

Only the title changes. The folder, the address of the page and the branch
keep the name the project was given when it was created, so open pull
requests still belong to it.

## The spec draft

First the agent reads the context and the repositories and writes
`spec.md`. While it does, the spec page shows what it is doing right now
(the file it reads, what it searches, the steps it just finished), and the
title changes from "Reading the repositories…" to "Writing spec.md…" once it
starts writing. The toolbar shows the same line, and the sidebar row reads
"writing spec.md", also for people who do not have the chat open. Then the
project is a **Draft**: everyone with edit access can change the spec
together in real time, and you can ask the project agent in the
[chat](chat.md) to refine it. In a draft the agent does not touch code.

The bar under the spec offers **Discard** (deletes the project) and
**Start work**.

## The project's context

The **Context** tab shows everything the agent works from:

- each repository, with its mode. Its name links to the repository on
  GitHub, the branch to its tree on GitHub once it is pushed (otherwise it
  says **not pushed**), and the changed lines to the **Git** tab;
- the blocks taken from the board, as cards: a note's title and first
  lines, a link's preview, a picture. Click a card to open the block (a
  note in its editor); its **×** removes it from the project;
- **Files**: **Upload files**, or drop files on the section, to put them in
  the project's `uploads/` folder, where the agent can read them. Each is
  listed with a link that opens it and a button that removes it.

Blocks in a project's context are copies. Editing one marks it **Local edit**
(**Edited here** on its card), and the Context tab says "N blocks edited
here" with **Send update** to write the changes back to the workspace. A
block made inside the project can be copied out with **Take into
workspace**, in its action bar.

To add more context later, choose **Add from workspace** on the Context
tab: it shows the workspace board, small and read-only, to pick blocks from
(ones already in the project are greyed out; **View full board** opens the
board itself), and **Add to project** links them. You can also use **Link
to project** on a workspace block, or drag the block onto the project's
row in the sidebar. Linked blocks carry an
**In N projects** badge. Pressing it lists the projects with their status;
choose one to open it. Editors also find **Unlink from …** there.

Once every project that links a block is done (closed, or all its pull
requests merged or closed), the badge turns green and reads
**Done in "<project>"** (or **Done in N projects**). Its menu links each pull
request on GitHub and offers **Archive note**, which puts the block away. See
[archived blocks](canvas.md#archived-blocks).

## Work

**Start work** hands the spec to the agent. While it works:

- the agent keeps its steps in a progress file, `.yard/progress.md` in the
  project: each step is pending, in progress, done or blocked, with notes
  for whoever goes on. Bigger work is split into **phases**, and each phase
  is committed on its own. The file is kept across turns, so Stop and Start
  (or Retry, or a follow-up in the chat) continue where the work stopped,
  and another agent can pick it up;
- the **Progress** tab shows those steps grouped by phase, with each
  phase's count ("3/5 done") and the commit that finished it (without a progress file,
  the **Agent plan** card shows the agent's own task list);
- a progress bar counts the acceptance criteria ticked in `spec.md`. The
  agent ticks a criterion only once it is met and verified; one it cannot
  meet or check stays unticked with an `Open:` note saying why, and the
  spec shows that reason beside its checkbox. A criterion that fails only
  because of the base branch shows **Blocked by base branch** instead, and
  is ticked by Yard once the base is fixed
  ([test baselines](test-baselines.md#blocked));
- the sidebar row shows how far it is: while the agent works, the steps
  done across all phases (`4/9 steps, 44%`), with **Phase 2/4: <the step
  it is on>** under it; without a progress file, the agent's task list
  (`4/6 tasks`). Once the project is done it counts the criteria
  (`9/10 criteria`). A blocked step turns the bar and caption amber. The
  row also says what the agent is doing: **Working**
  while the agent runs, **Stopped** if it stopped before finishing, and
  **Failed** in red if it stopped with an error (for example when the runner
  went offline). Hover the label to read the reason. A project that could
  not be set up reads **Setup failed**. The row names the step, not the
  commands the agent runs: those are in the chat and on the spec page.
  Without a progress file or task list it says what the agent is doing
  now, without the `cd <folder> &&` in front of a command.

When every criterion is ticked and the work is committed, the agent marks the
project done itself with `yard spec status done`, from a Draft too (a project
worked on through chat only). The stage changes when its turn ends without an
error, a stop or a question, the chat says "The agent marked the project
done", and no worktree is removed. With criteria still open it cannot: it
ticks them, or leaves them open with a reason for a person to accept as is.

Commits are made as the person who pressed Start. **Stop** halts the agent
and returns the project to draft. If the agent stops before finishing, choose
**Back to draft**, **Mark done** or **Resume**.

## When the agent needs input

When the agent cannot go on without a decision, it asks in the chat. The
bar says **Needs input**, the sidebar row turns amber and the person
who started the work is notified. Answer the questions in the chat and the
agent carries on. The field under the questions takes anything else the agent
should know, a correction or a constraint, and goes with your answers in the
same message.

To hear about it by email too, turn on **Agent needs my input** (and **Agent
finished or failed**, for a finished spec or an error) under **Account
settings**, **Email**.
Both are off until you do.

## Done: push, pull requests, merge

When the work is done, the bar under the spec always names the next step:

1. **Push branch** sends the branches to GitHub.
2. **Open PRs** opens a pull request per repository.
3. **Merge PRs & close project** merges them once they are approved, then
   archives the project. To merge and keep the project open, choose
   **Merge PRs only** from the menu beside it.
4. **Close project** archives it.

Or let Yard do steps 1 to 3 for you: **Queue for merge**, in the menu
beside the main button, puts the project in the workspace's
[merge queue](#merge-queue).

These act with the GitHub account of the person who presses them
(under **Account settings**, **GitHub**). A button that cannot be used yet says why. With no
repository or nothing committed, the bar offers **Take files into the
workspace…** instead.

Anything in the way comes first, whatever the state of the pull requests:

- **Finish or abort…** when a merge was left half done in a worktree.
- **Review changes** when a worktree has uncommitted files. The bar
  names the repository and the number of files and opens its Git tab. This
  comes before **Merge PRs** even when a pull request is open: files that
  are not committed are not part of it.
- **Push branch** when there are commits GitHub does not have yet.
- **Resolve conflicts** when a pull request conflicts with its base. A card
  above the bar lists the files, and **Resolve with the agent** has the
  agent merge the base in, settle each file and commit. You push; GitHub
  checks the pull request again and **Merge PRs** becomes available.
- **Checking merge status…** while GitHub has not yet said whether a pull
  request can be merged. It checks again by itself.

**Merge PRs** merges all of a project's pull requests or none: if one
conflicts, nothing is merged and the message names it.

### Done with criteria still open

When the agent finished its work but left acceptance criteria unticked, the
project never reads plain **Done**: it reads **K criteria open** in amber
(for example **1 criterion open**) in the sidebar, the toolbar, on the board
and in the **Projects** tab of the workspace settings, and the bar under the
spec is headed the same way. The notification says it "finished" rather than "is
done", and a line in the chat names the open criteria with the agent's
reasons. A card above the bar lists each open criterion and offers two ways
on:

- **Continue working** sets the agent to work on the open criteria.
- **Accept as is** keeps them unticked and lets the project go on to merge.
  A later change to the criteria takes the acceptance back.

Until one of them is chosen, **Merge PRs** and **Queue for merge** wait and
say why. **Push branch** and **Open PRs** stay available, but pull requests
opened while criteria are open are **drafts**, and their description starts
with an **Open criteria** checklist. **Open PRs** asks you to confirm first.
Push and pull request lines in the chat end by naming the open criteria. Once
the last criterion is ticked, or the project is accepted as is, Yard takes
the section out and marks the drafts ready for review.

Criteria left open only because the base branch fails too (**blocked by base
branch**) do not hold the merge queue back. Through the API, queueing a
project with other open criteria is refused (`409 criteria_open`) unless the
request sets `force`.

Agents tick each criterion as soon as it is verified, with `yard criteria
tick`, and run their checks with `yard check`. Yard keeps each tick and the
last check with the commit it was verified on (hover the criteria count to
see them), so ticks survive the runner losing its copy of spec.md.

When this card and a merge conflict card show together, both start
collapsed: each keeps its headline and its buttons, and **Show criteria** or
**Show files** opens the full list. The area below the spec never takes more
than half the pane and scrolls on its own, so the spec stays readable.

If you send the agent a message in a finished project, the project reads
**Working** (in the sidebar, the toolbar and on the board) with what the
agent is doing right now, and the bar under the spec offers **Stop** instead
of merge and close. When the turn ends it reads **Done** again.

A pull request opened from Yard says which project it comes from, carries
the agent's own summary of the change, the commits and the spec, and, when
a project changes several repositories, lists the project's other pull
requests under **Related pull requests** so a reviewer finds the rest of
the change.

From a finished project you can also choose **Continue working** or
**Start a new project…**, which opens Write spec with the same blocks.

A message in the chat of a finished project sets the agent to work again.
While that turn runs the project reads **Working** (the sidebar adds "was
done"), the bar shows what the agent is doing with a **Stop** button, and
merging and closing wait. When the turn ends the project is **Done** again,
and the bar names the next step for whatever the agent left behind.

The workspace setting **Delete project worktrees when done** removes
worktrees once the pull requests are merged, never unpushed work.

## Automation

A workspace owner can let Yard take these steps by itself, in the workspace
settings under **General**, **Automation**. All three are off at first.

- **Approve specs automatically.** When the agent has written a project's
  spec and has no questions, work starts at once, as if the project's author
  had pressed **Start work**. A spec that ended with a question or an error waits
  as usual.
- **Push automatically.** Each time the agent finishes a turn that changed
  code, in any stage but setup (a Draft project worked on through chat
  too), its branches are pushed. Code changes are always
  committed first: anything the agent left uncommitted is committed as it
  is, in the name of the person whose turn it was.
- **Open pull requests automatically.** After the push, every repository
  that has no pull request yet gets one. This needs **Push automatically**,
  so turning it on turns that on too.

Each step runs as the person whose agent turn just ended, with their GitHub
account, and the chat says what was done. Nothing is pushed while the agent
is waiting for an answer, after an error or a stop, or when that person has
no GitHub connection. When there is work to push but Yard cannot push it
now, the chat says why: the runner is offline, another chat of the project
is still working (its turn pushes when it ends), or the project is still
being set up. Merging stays with people, or
with the [merge queue](#merge-queue) when someone queues a project.

## Merge queue

The merge queue merges finished projects one at a time, in the order they
were queued, on the server: it carries on with every page closed.

- **Queue several at once.** In the sidebar, **⌘-click** (Ctrl-click on
  Windows and Linux) rows to pick them, or **Shift-click** to pick every row
  between the last one and this one. A plain click still opens a project. A
  bar under the projects says how many are selected and offers **Queue for
  merge**. Only **Done** projects are queued; the bar says how many of the
  selection are not.
- **Queue one.** **Queue for merge** in a Done project's row menu (⋯), or
  in the menu beside the main button of the bar under its spec.

The confirm lists the projects in order and lets you pick the merge method
(squash by default) and whether each project is **closed after merging**
(on by default; off leaves it open as Done with merged pull requests). It
also says whether the queue waits for CI.

For each project, in turn, the queue:

1. looks the pull requests up again. Merged already (by hand, here or on
   GitHub): the project counts as merged and the queue moves on.
2. pushes what is not on GitHub yet and opens the missing pull requests,
   as the person who queued it.
3. asks GitHub whether every pull request can be merged, and waits while
   GitHub is still working it out.
4. when one conflicts with its base, merges the base into the branch. A
   clean merge is pushed and the project goes on without an agent. When git
   cannot merge it, the project's agent gets a turn to resolve the
   conflicts in the project's chat; once it has committed the merge, the
   queue pushes it. The agent gets two tries. The item fails with "asked a
   question" only when that turn's own reply asks one; a turn that stops
   with the merge still half done fails as "stopped without resolving the
   conflicts", with **Retry**.
5. with **wait for CI checks** on, waits until every check of every pull
   request has passed.
6. merges the pull requests, then closes the project if that was asked.

Each step is a line in the project's chat (a conflict is said once per
pull request and head commit, not again by the queue), and each row in the sidebar
shows where its project is (**Queued #2**, **Resolving conflicts**,
**Waiting for CI**, **Merge failed**) for everyone in the
workspace. The bar under the spec says the same, with **Remove from
queue**.

A project the queue cannot merge (conflicts still there after two tries,
a failing CI check, GitHub refusing the merge) is marked **Merge failed**
with the reason, and the queue goes on with the next one. **Retry** puts it
back at the end of the queue; **Remove from queue** takes it out.

While the queue runs you can still merge any project by hand, queue more
(they go to the end) or take one out. Starting work on a queued project
again, stopping its agent, closing or deleting it takes it out of the
queue.

### Pause the queue

While projects are in the queue, a line above the projects in the sidebar
says **Merge queue (3)** with **Pause**. Pausing stops the whole queue for
the workspace until someone presses **Resume** (there, in a queued
project's row menu, or in the bar under its spec, which says **Merge queue
paused**). A step already under way finishes (a merge already sent to
GitHub stands). If the agent is resolving conflicts for the queue, its turn
is stopped and that try does not count. You can still merge by hand and
queue more projects while the queue is paused; they wait. Editors can pause
and resume.

### Restarts

The queue is kept in Yard's database, so it survives a restart of Yard
and of the runner. Pausing does too: a paused queue stays paused. When the
runner goes away (an update, a reboot), the queue waits for it however long
it takes and carries on where it was. An agent turn the restart cut off is
carried on by itself. A merge the restart left half done in a worktree is
finished by the agent, not refused.

### Wait for CI checks

**Merge queue: wait for CI checks before merging**, in the workspace
settings under **General**, is off at first: the queue merges as soon as GitHub allows it (branch
protection still applies). Turned on, every check run and commit status on
a pull request's latest commit must pass first. A failing check marks the
project **Merge failed** with the names of the failing checks; checks still
running after 60 minutes do the same. Either way the queue goes on with the
next project. Reading checks needs the GitHub App's **Checks** and **Commit
statuses** read permissions.

### GitHub's API limit

The queue calls GitHub as the person who queued the project, so it shares
their GitHub API limit (5,000 requests an hour) with everything else Yard
does for them. When GitHub says that limit is reached, the project is not
marked failed: the queue waits until GitHub's reset time, says once in the
project's chat when it carries on (**Merge queue: GitHub's API limit is
reached; it carries on at 14:05 UTC.**), and makes no GitHub calls with that
token meanwhile. It also pauses when fewer than 100 requests are left in
the hour, so opening projects and merging by hand keep working. After
GitHub's shorter "secondary" limit five times in a row, the project is
marked **Merge failed**; **Retry** a few minutes later.

The queue only looks again when GitHub reports something about the queued
pull request (a push to its branch, its own CI finishing). Pushes to the
base branch and CI for other branches do not wake it.

## Close, reopen or delete

**Close project** is the normal end. The project leaves the sidebar and its
worktrees are removed, but nothing is deleted: it is listed under
**Closed** in the sidebar and **Reopen project** brings it back. Closing
warns you when the agent is still working or when work is not on GitHub yet.

The sidebar's sections (**Projects**, **Closed**) work like the
panes of an editor: every header stays on screen, a click on one folds or
unfolds its section, the open ones share the height and scroll their own
rows, and dragging the line between two open sections resizes them. The
sizes are remembered on this browser.

**Delete project…** (in the project's menu) removes it for good, and asks
again before losing unpushed work. A closed project can be removed with
**Delete forever…**. Files of deleted projects stay in storage for the
organization's [retention period](storage.md#retention).

## Chat log on the board

To keep the conversation with the work, choose **Add chat log to board**
in the project's **More** menu or its sidebar row. It becomes a
block on the workspace board and stays there even if the project is
deleted. After that, the same item reads **Show chat log on board**.
