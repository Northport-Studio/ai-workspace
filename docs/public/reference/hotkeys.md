---
title: Hotkeys
slug: reference/hotkeys
description: Every keyboard shortcut in Yard, in a workspace, on a canvas, in notes and specs, in chat, in files and in terminals.
section: Reference
order: 3
updated: 2026-12-07
covers:
  - apps/web/src/lib/hotkeys.svelte.ts
  - apps/web/src/lib/hotkey-match.ts
  - apps/web/src/lib/palette/palette.svelte.ts
  - apps/web/src/lib/canvas/gestures.ts
  - apps/web/src/lib/editor/RichEditor.svelte
  - packages/shared/src/doc/schema.ts
  - apps/web/src/lib/code/FileWorkbench.svelte
  - apps/web/src/lib/workspace/StartBox.svelte
  - packages/shared/ui/app/Composer.svelte
  - apps/web/src/lib/terminal/session.svelte.ts
  - apps/web/src/lib/workspace/views.svelte.ts
  - apps/web/src/lib/library/DocShell.svelte
  - packages/shared/ui/app/FileDialog.svelte
---

On a Mac, `⌘` stands in for `Ctrl` everywhere below unless a row says
otherwise.

## Workspace

These work anywhere in a workspace: on a doc or a canvas, in a note, in the chat
and in Everything. Inside a terminal or the code editor,
`Ctrl+K` stays theirs.

| Keys | What they do |
| --- | --- |
| `⌘K` (Mac) or `Ctrl+K` | Search (the command palette): open it, or close it again. Type part of a project's title, a doc's, a file's name, a person, a mod, a settings page or an action (Go to projects, Go to Everything, Go to monitors, Go to the canvas, New note, Connect repository, Write spec, Create workspace, Share workspace, Open terminal, Sign out). |
| `↑` `↓`, then `Enter` | In the command palette: choose, and run what is chosen. `Esc` closes it. Matches from the whole workspace (the text of docs, comments, uploads) arrive under **Everywhere** a moment after the palette's own. |
| `⌘↵` (Mac) or `Ctrl+Enter` | In the command palette: open the chosen row in a new pane. |
| `⌘+` / `⌘−` / `⌘0` (Mac) or `Ctrl` | Zoom the focused pane in, out, or back to 100 % (not the browser's zoom). Each pane keeps its zoom in this browser. Not on a phone. |
| `⇥` | In the command palette: add the chosen row to the chat. |
| `⌥↵` (Mac) or `Alt+Enter` | In the command palette: show what can be done with the chosen row. |
| `/f`, `/docs`, `/people` … | In the command palette, before the words: only that kind (the chips' names). |
| `⌘J` (Mac) or `Ctrl+J` | **New project**: start a draft above the page. |
| `⇧⌘P` (Mac) or `Ctrl+Shift+P` | Pin the tab on screen, or unpin it. |
| `⇧⌘J` (Mac) or `Ctrl+Shift+J` | Minimise the chat to its button in the bottom bar, or open it again (on a canvas tab, a box floating at the bottom right; elsewhere a column beside the page on a window 1150px and wider, a panel over it below that). |
| `G`, then `S` | Open the **Settings** menu in the top bar: press the keys one after the other. Not on a phone. |
| `/` | In the workspace switcher or the Settings menu: go to its filter field. |
| `⌘.` (Mac) or `Ctrl+.` | On a doc: hide the chats column beside it, or show it again. The choice is kept in this browser. Not on a phone. |
| `←` `→`, `Home` | On the edge of the sidebar's list or of a doc's chats column: resize it by 16 pixels; `Home` goes back to the default width. |

The account menu (your avatar, top right) leads to **Account settings**,
**Appearance**, **Organisation settings** (for admins) and **Sign out**.
Account and organization settings open as a dialog over the page you are on.

## Views

Anywhere in a workspace, while you are not typing, the number keys switch
between the places of the workspace, or a project's page and the views its
header links to.

| Keys | What they do |
| --- | --- |
| `1` `2` `3` | Workspace: Home, Projects, Monitors. |
| `1` `2` `3` `4` | Project: Overview, Plan, Changes and Files. |
| `Esc` | In a project, with something [opened over a pane](../features/projects-and-specs.md#opens-in-place): back one step, in the pane last opened in. |

## On a canvas

A canvas takes these keys while focus is on it (or on nothing in
particular). They do nothing while you are typing in a note, a field or the
chat.

| Keys | What they do |
| --- | --- |
| `V` | Select mode: click blocks to select them, drag to box-select. |
| `H` | Hand mode: drag anywhere to move around. |
| `R` | Open the work composer with nothing selected. With blocks selected it is already open, with them as context. |
| `Shift+A` | Open the **Add** menu: note, files, link, repository, spec, monitor. |
| `N` | Add a note. |
| `Shift+R` | Add a repository. |
| `U` | Upload files. |
| `Shift+O` | Organize the canvas. |
| `Shift+S` | Open the canvas's settings. |
| `Shift+1` | Fit everything in view. |
| `Shift+2` | Go to the nearest block. |
| `?` | Show the list of keyboard shortcuts for the page you are on. |
| hold `Space` | Pan while held, in either mode. |
| `⌘/Ctrl+A` | Select every block. |
| `Esc` | Clear the selection, or close an expanded block. |
| `Enter` | Open the one selected block: a note to write in, a group, a picture, a repository; a link or a file expands in a panel over the canvas. |
| `Delete` or `Backspace` | Delete the selected blocks (Yard asks first). |
| arrow keys | Nudge the selection by 1 pixel. |
| `Shift` + arrow keys | Nudge by 10 pixels. |
| `⌘/Ctrl+G` | Group the selected blocks. |
| `⌘/Ctrl+Shift+G` | Ungroup the selected group. |
| `⌘/Ctrl+Z` | Undo. |
| `⌘/Ctrl+Shift+Z` or `Ctrl+Y` | Redo. |
| `Shift` + click | Add a block to the selection, or take it out. |
| `Shift+W` | Show who made what on a canvas several people made blocks on, or hide it. |
| hold `Alt` (`Option`) while dragging | Over a note, put the dragged image, file, link or note block into it when you let go. Without it a drag only moves the block. |
| `⌘/Ctrl` + wheel, or pinch | Zoom. |
| wheel | Pan; over a selected block that scrolls, scroll it. A sideways swipe on a trackpad pans too: on a canvas it never goes Back or Forward in the browser. |

On a touch screen:

| Gesture | What it does |
| --- | --- |
| one finger, drag | Pan the canvas; on a selected block, move it; up and down on text longer than its block, scroll it. |
| tap | Select a block, or clear the selection on empty canvas. |
| two fingers, pinch | Zoom. |
| long press on empty canvas, then drag | Select the blocks the box crosses. |
| long press on a block | Open its menu. |

Try the selection and group keys in the [canvas basics
tutorial](../tutorials/canvas-basics.md).

## In notes and specs

Notes and specs use the same editor. Besides the usual text keys:

| Keys | What they do |
| --- | --- |
| `/` | On an otherwise empty line, open the block menu: text, headings, lists, a checklist, a quote, code, a divider, an image or file; in a project's spec also a reference to a block and a mention of a repository. In a spec or a doc, after a space in a line of text ("See /repo"), it offers only **Mention a repository…**, put in the line. Inside a word (`a/b`) it opens nothing. |
| `@` | In a project's spec: mention a block, a file or a repository. |
| `↑` `↓`, then `Enter` or `Tab` | Choose in the `/` or `@` menu; `Esc` closes it. |
| `⌘/Ctrl+/` | Open the menu of the block the caret is in (turn it into another kind, move or delete it). |
| `⌘/Ctrl+Shift+↑` / `↓` | Move the block the caret is in up or down. |
| `⌘/Ctrl+B`, `⌘/Ctrl+I` | Bold, italic. |
| `⌘/Ctrl+Z`, `⌘/Ctrl+Shift+Z` | Undo and redo your own changes (other people's edits stay). |
| `Esc` | Close a note that is open in the panel over the canvas; while dragging a block of the note, cancel the drag. |

Markdown shortcuts work as you type: `# ` to `### ` for headings, `- ` or
`* ` for a list, `1. ` for a numbered list, `[ ] ` for a checklist, `> ` for
a quote and ` ``` ` for code.

## In chat and dialogs

| Keys | What they do |
| --- | --- |
| `Enter` | Send the message. While the agent is working it waits in the queue and goes next. |
| `⌘/Ctrl+Enter` | While the agent is working: steer the message into the running turn instead of queueing it (Claude Code). |
| `Shift+Enter` | A new line in the message. |
| `Enter` / `Esc` | In the picker over a conversation dropped on the box: add the messages chosen, or take the conversation back out. See [a conversation as context](../features/chat.md#conversation-context). |
| `←` `→` `↑` `↓` | On a resize handle of the chat window (its top edge, left edge or top-left corner): resize it by 20 pixels. |
| `⌘/Ctrl+Enter` | In a work composer (**Start work**, Home, a canvas): start the work. `Enter` is a new line there. |
| `⌘/Ctrl+Enter` | In the work composer (Home's, or a board's): start what it is set to, such as a project. `Enter` is a new line there. |
| `⌘/Ctrl+Enter` | In the note under the agent's questions: send the answers. `Enter` is a new line there. |

## In files

| Keys | What they do |
| --- | --- |
| `⌘/Ctrl+S` | Save the file you are editing, in Everything, on a project's Files tab or in a file's dialog. |

## In terminals

| Keys | What they do |
| --- | --- |
| `⌘C` (Mac) or `Ctrl+C` with text selected | Copy the selection. Without a selection `Ctrl+C` interrupts the running program, as in any terminal. |
| `Ctrl+Shift+C` | Copy the selection, always. |
| `⌘V` (Mac), `Ctrl+V` or `Ctrl+Shift+V` | Paste. |

## Attaching

| Keys | What it does |
| --- | --- |
| `Alt+A`, or the context menu, on a focused reference (a tab, a chip, a list row) | Attach it to a new draft or an open project, the same as dragging it there. |
