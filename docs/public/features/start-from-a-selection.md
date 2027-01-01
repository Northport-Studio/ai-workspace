---
title: Start work from a selection
slug: features/start-from-a-selection
description: Select a passage in a doc to comment on it or make an item of it, and turn a whole doc into a plan or a prototype.
section: How-to
group: Plan in docs
order: 17
updated: 2026-12-30
covers:
  - apps/web/src/lib/editor/selection-actions.ts
  - apps/web/src/lib/editor/SelectionBubble.svelte
  - apps/web/src/lib/library/start-from-selection.svelte.ts
  - apps/web/src/lib/library/make-prototype.svelte.ts
  - apps/api/src/v1/doc-work.ts
---

# Start work from a selection

Select some text in a doc in **Docs** (`/<org>/AL/docs/<doc>`). Next to **Bold**, **Italic**, **Code** and **Link**, the menu over the selection offers:

- **Comment** starts a thread on the passage in the doc's comments column. See [Docs › Comments](docs.md#comments).
- **Create issue** makes an item in the project. Its title is the passage's first words; its text quotes the passage and says which doc it came from. A toast names the new item (`Created AL-13 from the selection`) with **Undo**, which moves the item to the trash. Nothing is added to the doc.

**Create issue** shows only to people who can edit the doc. The item waits in [Items](items.md) like any other.

## Start work on the whole doc

The **Start work** button at the top of a doc hands the whole doc to an agent. Its menu has two choices:

- **Turn into a plan and items**: the agent writes a plan for you to approve, then makes the items. This is what **Start work** does when you click it.
- **Make a prototype**: the agent makes a [prototype](prototypes.md) from the doc.

Either way an item is made for the work, and the toast has **Open** to go to it.
