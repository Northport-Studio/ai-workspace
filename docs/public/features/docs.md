---
title: Docs
slug: features/docs
description: Write a project doc, discuss it in comments, review what an agent changed, and read it on a phone.
section: How-to
group: Plan in docs
order: 30
updated: 2027-01-01
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/docs/**
  - apps/web/src/lib/library/**
  - apps/web/src/lib/comments/**
  - apps/api/src/v1/docs.ts
---

## The Docs app {#docs-app}

Open **Docs** in the rail, at `/[org]/[scope]/docs`. The column on the left
has **New doc** (C), a search box, Recent, Starred, Open comments and Drafted by
agents, then the project's docs by folder ("Docs in Shed"), with Templates and
Trash at the foot. In the org-wide scope each project gets its own group. A doc
opens at `/[org]/[scope]/docs/[doc]` and is kept as a file under
`.yard/docs/`, so it also shows up in [Files](files.md). The **Research**
section of the column is the project's [research library](research.md).

**Start work** in a doc's header offers **Turn into a plan and items** (an agent
writes a plan to approve, then makes the items) and **Make a prototype** (an
agent makes a prototype from the doc). Both run as an item. The ⋯ menu has
**Rename**, **Share**, **Version history**, **Show in Files**, **View raw** (⌥R), Export (**Export as Markdown**,
**Export as PDF**) and **Move to Trash…**.

## Math {#math}

Write TeX between dollar signs and the doc draws it. `$e^{i\pi} + 1 = 0$`
sits in a line of text. A block goes on lines of its own: `$$`, the TeX, then
`$$`. You can also type `/math` and pick **Math** (a block) or **Inline math**,
or pick **Turn into → Math** in a block's menu. As you type, `$x^2$` followed by
a space becomes math, and `$$` plus a space on an empty line starts a block.

Click math to edit its TeX. The drawing updates below the field as you type.
**Esc** or a click elsewhere keeps the change; **Enter** does the same for
inline math and **⌘Enter** for a block. Empty inline math is removed. TeX with
a mistake is drawn as its source, with the error shown on hover. In read mode,
and on a phone, you see only the drawing.

A dollar sign that is money stays text. `$5 and $10`, `$5-$10` and
`costs $3` are not math: an opening `$` has no space after it, and a closing
`$` has no space before it and no digit after it. Write `\$` for a dollar sign
anywhere. The doc's Markdown keeps math as `$…$` and `$$…$$`, so agents read
and edit it as TeX. A price is written `\$5` in the file only when math later
in the same line could otherwise be read as closing it. Export as Markdown keeps the TeX, Export as PDF draws it,
and Export as Word writes it as Word equations you can edit in Word: inline math
in its line, a block as an equation of its own. Fractions, scripts, roots, sums
and integrals with their limits, brackets, matrices, cases, text, accents, bars
and braces come across. TeX Word equations cannot hold (such as `\cancel`), or
TeX with a mistake, is written as its source in a code font. A note exported as
PDF from Files draws its math the same way.

## Comments {#comments}

A doc's comments sit in the right column. Select text and pick **Comment** to
start a thread on that passage; passages under discussion are underlined. Use
**Open** and **Resolved** at the top of the column to switch between threads
you are still working on and the ones you have closed.

When you @-mention an agent in a thread, its reply shows the run it came from.
If the agent proposed a change to the passage, the reply shows the change with
**Apply** (editors only) and **See run**.

## Agent changes {#agent-changes}

When an agent edits a doc, the header shows a chip such as
"Claude changed 3 sections". Click it to open **Agent changes**: every edit,
grouped by the run that made it. For each edit you can **Accept** or **Reject**
a proposal, or **Undo** an edit that is already in the doc. **Accept all**
takes every proposal in a run at once, and **See run** opens the chat the run
belongs to.

## On a phone {#phone}

On a phone a doc opens in a reading view: tables are shown as one card per row
so nothing scrolls sideways. Tap **Edit** to change it, and **Read** to go back.
The ⋯ button opens the doc's sheet: Start work, Share, Version history, Show in
Files, Export, Doc settings and Delete. The comment button opens the comments
in a sheet.
