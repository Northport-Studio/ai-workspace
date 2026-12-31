---
title: Hotkeys
slug: reference/hotkeys
description: Every keyboard shortcut in Yard, in the app's frame and its palette, on a canvas, in docs, in chat, in files and in terminals.
section: Reference
order: 3
updated: 2026-12-30
covers:
  - apps/web/src/lib/commands/defaults.ts
  - apps/web/src/lib/commands/shell-commands.ts
  - apps/web/src/lib/commands/keys.ts
  - apps/web/src/lib/commands/palette.svelte.ts
  - apps/web/src/lib/commands/CommandsRoot.svelte
  - apps/web/src/lib/commands/ShortcutsSheet.svelte
  - apps/web/src/lib/hotkeys.svelte.ts
  - apps/web/src/lib/hotkey-match.ts
  - apps/web/src/lib/canvas/gestures.ts
  - apps/web/src/lib/canvas/toolbar.svelte.ts
  - apps/web/src/lib/editor/RichEditor.svelte
  - packages/shared/src/doc/schema.ts
  - apps/web/src/lib/code/FileWorkbench.svelte
  - apps/web/src/lib/workspace/StartBox.svelte
  - packages/shared/ui/app/Composer.svelte
  - apps/web/src/lib/terminal/session.svelte.ts
  - packages/shared/ui/app/FileDialog.svelte
---

On a Mac, `⌘` stands in for `Ctrl` and `⌥` for `Alt` everywhere below unless
a row says otherwise. Press `?` anywhere (while you are not typing) to see the
keys that work on the page you are on: the sheet lists only the ones that do
something there.

## Everywhere {#everywhere}

These work in every app of an organization. A key marked "also while typing"
works from a text field too; the others leave a text field's own keys alone.
Inside a terminal, `Ctrl+K`, `Ctrl+P` and `Ctrl+O` stay the terminal's.

| Keys | What they do |
| --- | --- |
| `⌘K` | Search: projects, commands, and everything in the organization (items, docs, files, people, chats). Also while typing. |
| `⌘P` | Switch project: opens the project menu at the top of the sidebar, to pick the project the apps show or all projects (with the sidebar folded away, or on a phone, the palette's Projects mode). Also while typing. It takes the browser's Print while Yard has focus; Print is in the **File** menu. |
| `⇧⌘P` | Command palette: every command that can run here, with its keys. Also while typing. |
| `⌘O` | Go to a file of the project in view. Also while typing. |
| `⇧⌘F` | Search in the project's files. Also while typing. |
| `?` | The keyboard shortcuts of this page. |
| `⌘J` or `⇧⌘J` | **Ask**: open the right panel's chat about what is on screen; again closes it. Also while typing. |
| `⌘.` | Chat on the object you are looking at. |
| `⌥⌘N` | New project. |
| `C`, or `⌘N` in Yard for desktop | New in this app: a new item in Items, a new doc in Docs, a new automation in Automations; a new item in the other apps. A browser keeps `⌘N` for a new window. |
| `⌘\` | Show or hide the sidebar. |
| `Esc` | Close the item opened beside the list (in Items and the other apps that open one there). |
| `F2` | Rename what is open: an item, a doc. |
| `⌘L` | Link what is open to something else. |
| `⌥R` or `⇧⌘R` | View raw: the file behind what you are looking at. |
| `⌘Z`, `⇧⌘Z` | Undo and redo, while there is something to take back (a link made by dragging, a rename, a move, a delete). A text field keeps its own undo. |
| `⌥⌘B` or `⇧⌘B` | Show or hide the right panel. |
| `` Ctrl+` `` | Show or hide the bottom panel (terminal, output, problems). Also while typing. |
| `⌥I` | Inspect: which mod fills each part of the page. |
| `⌥⌘P` | Pin the tab on screen, or unpin it. |
| `⌘=` / `⌘-` / `⌘0` | Zoom the focused pane in, out, or back to 100 % (not the browser's zoom). |

## Go to {#go-to}

Two keys one after the other, within a second: `G`, then a letter. Not while
you are typing.

| Keys | Goes to |
| --- | --- |
| `G` `H` | Home |
| `G` `I` | Inbox |
| `G` `T` | Items |
| `G` `C` | Chat |
| `G` `D` | Docs |
| `G` `F` | Files |
| `G` `R` | Runs |
| `G` `A` | Automations |
| `G` `S`, or `⌘,` | Settings. `⌘,` also while typing. |

## In a project's home {#project-home}

| Keys | What they do |
| --- | --- |
| `⌘R` | **Run locally**: start or stop the project on this computer. On other pages `⌘R` stays the browser's reload. |
| `⌥⌘R` | **Run on box**: start the project on the organization's box. |

## In the palette {#palette}

| Keys | What they do |
| --- | --- |
| `↑` `↓`, then `Enter` | Choose a row, and open or run it. `Esc` closes the palette. |
| `⌘↵` | Open the chosen row in a new tab. |
| `>`, `@`, `#` | Typed first in Search: switch to commands, people (and agents), or items (by title or key, such as `SHED-41`). `Backspace` on an empty query goes back to Search. |
| `Tab` | Go through the palette's scopes: Commands, Projects, Files, People, Items. |

Commands that have no key, such as **Split right**, **Reopen closed tab**,
**Share**, **Notifications** or **Choose where runs go**, are in the command
palette (`⇧⌘P`) and the menus.

## In Yard for desktop {#desktop}

[Yard for desktop](../install/desktop.md) has a menu bar of its own (Yard,
File, Edit, View, Item, Agent, Window, Help) that runs the same commands.

| Keys | What they do |
| --- | --- |
| `⌘1` … `⌘9` | Open the first to ninth app of the rail, in the rail's order. A browser keeps these keys for its tabs. |
| `⌘N` | New in this app (**File**, **New in this app**). |
| `⇧⌘N` | New window. |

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
| `Enter` / `Esc` | In the picker over a conversation dropped on the box: add the messages chosen, or take the conversation back out. See [a conversation as context](../features/chat.md#attachments). |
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
