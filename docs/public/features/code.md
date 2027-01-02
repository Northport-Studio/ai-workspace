---
title: Code — read and edit a project's code
slug: features/code
description: The Code app opens a project's home, its worktrees and its reference clones in an editor, with an agent's suggestions, Problems, a terminal and the Git tab underneath.
section: How-to
group: Run a project
order: 28
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/*/*/code/**
  - apps/web/src/lib/project/start-requests.ts
  - apps/api/src/v1/items.ts
  - apps/web/src/lib/code/**
  - apps/web/src/lib/terminal/**
  - apps/web/src/lib/conflicts/**
  - apps/api/src/v1/code.ts
---

# Code

**Code** is where you read and change a project's code yourself, next to what its agents do. Open it from the rail, or go to `/<org>/<project>/code` (for example `/acme/AL/code`). Under `all` it asks you to pick a project first: **Code lives in projects**.

## The column

The column on the left lists where the project has code, in three groups:

- **Project home**: the project's own folder on its machine.
- **Worktrees**: one row per repository an agent is working on, named after the work (`Fix the login redirect · web`). Each is a branch of its own, so what an agent changes never touches the main checkout.
- **Reference clones**: the project's repositories as they are on their main branch. These are read only.

Pick a row and the tree below shows its files. A changed file carries git's letter (**A**, **M**, **D**, or **Conflict**), and a dot marks every folder that holds one. The address keeps what you picked (`?root=…&path=…`), so a link opens the same file. Folders you opened and files you had open are still there when you come back to Code.

Right-click a file for **Open to the side**, **Show in Files**, **Copy path** and **Copy link**.

A worktree's **⋯** menu has **Rename branch…** and **Remove worktree…**. A branch that was pushed keeps its name. Removing a worktree with uncommitted changes asks first: **Remove and lose them**. See [worktrees](repositories-and-git.md#worktrees-in-the-code-app) for what happens to the branch.

## Editing

Files open as tabs. Press `⌘P` (`Ctrl+P`) for **Go to file…** to open one by name, and `⌘S` (`Ctrl+S`) to save. Markdown files open as a preview; switch to the raw text with the toggle at the top.

Under **Changes** at the bottom of the column, once something changed, write a **Commit message** and press **Commit** to commit what changed in a worktree or the project home. A reference clone has no commit box.

## Suggestions

When an agent (or a person) suggests lines for the file on screen, a bar shows above the editor with the change:

- **Accept** writes it into the file.
- **Reject** drops it.
- **Ask about this** opens **Ask** in the right panel with the lines, so you can ask why.

`⌥]` and `⌥[` walk the file's suggestions; `⌥Enter` accepts and `⌥Backspace` rejects the one on screen.

## Problems, Terminal and Git

The panel under the editor has three tabs. Open it with the terminal button in the top bar, or press `` ⌃` `` (Control and backquote) to show or hide the terminal.

- **Problems** lists the errors and warnings in the open files and the failures of the project's last test runs. Press a row to open the file at that line, or `F8` to go to the next one. While an agent is fixing some of them, the row says so, with **Open run**.
- **Terminal** is a shell on the project's machine, started in the worktree on screen. Its title says where it is: the machine, the folder and the branch. Add more with **New terminal**. See [terminals](terminals.md).
- **Git** shows the worktree's branch and how far it is from its base, and every uncommitted change as a diff. **Compare with main** shows the whole branch instead. **Push** sends the commits (it waits until everything is committed), and **Open PR** opens a pull request, or the pull request once there is one. **Open in editor** on a file opens it in a tab.

### Make an item from a branch or pull request {#make-item}

**Make item** in the Git tab starts an item from the worktree's branch, or from its pull request once there is one. The new-item dialog opens with the title and description filled in: the pull request's title or the branch name, where it goes, and its latest commits. Change them if you need to, then make the item. Its **Linked** panel lists the pull request or branch under **Started from**.

## Conflicts

When a merge leaves files in conflict, they show with **Conflict** in the tree and in an item's **Changes** tab. Open one to decide each conflict: **Take ours**, **Take theirs**, **Take both**, or edit the result yourself, then **Mark resolved**. **Ask the agent** has the project's agent write a merged version in your chat, which shows up as a proposal: **Use the proposal**. Nothing is committed until you press **Commit merge**; **Abort merge** puts the worktree back.

## On a phone

On a phone Code reads only: you can browse the tree, open files, see Problems and read the Git tab, but not edit files, push or open a terminal. See [Yard on your phone](../install/phone.md).
