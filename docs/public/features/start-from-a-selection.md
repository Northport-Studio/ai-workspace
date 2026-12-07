---
title: Start work from a selection
slug: features/start-from-a-selection
description: Select a passage in a doc to comment on it, make a task of it, or start a project from it, with a card for it right under the passage.
section: How-to
group: Plan in docs
order: 17
updated: 2026-12-07
covers:
  - apps/web/src/lib/editor/selection-actions.ts
  - apps/web/src/lib/library/StartProjectDialog.svelte
---

# Start work from a selection

Select some text in a doc. Next to Bold, Italic, Code and Link, the menu over the selection offers three more things:

- **Comment** starts a comment on the doc that quotes the passage.
- **Task** makes a task of it. The task is named after the passage's first words, and its text says which doc it came from and quotes the passage. A card for the task goes on its own line under the passage.
- **Start a project** opens a small dialog.

## The Start a project dialog

- **Title**: the first heading or the first few words of the selection. Change it if you like.
- **Instructions**: the selected text. The agent works from these.
- **Link the project below the selection** (on): a card for the project goes on its own line right under the passage. The card shows how the project is doing.
- **Give it this doc as context** (on): the agent gets the whole doc as well.
- **Add to <cycle> as a task**: also adds a task to the current cycle, named after the project. Without a cycle it is greyed out.
- **Repository** and **Checkout**: the repository the project works in, as a worktree, directly in the workspace's checkout, or read-only.

The project remembers where it started. Its **Linked** panel on the Context tab says *Started from* the doc and shows the passage. The doc's Linked panel lists the project as *Started here*.

## Undo

The card is added in one step. Press Undo once and the card goes, but the project or task stays. Open it from the Projects list or the Plan, or from the doc's Linked panel.
