---
title: Files
slug: features/files
description: Upload files, preview them on the board, browse the workspace's files in a panel beside the sidebar, open and edit one in the file dialog, read the files of its repositories, and download them.
section: How-to
group: Plan on the board
order: 3
updated: 2026-10-14
covers:
  - apps/web/src/lib/files/**
  - apps/web/src/lib/uploads.ts
  - apps/web/src/lib/chat/file-peek.svelte.ts
  - apps/web/src/lib/code/FileWorkbench.svelte
  - apps/web/src/lib/code/FileEditor.svelte
  - apps/web/src/lib/code/CodeEditor.svelte
  - apps/web/src/lib/code/workbench.svelte.ts
  - apps/web/src/lib/code/highlight.ts
  - apps/web/src/lib/canvas/blocks/File.svelte
  - apps/web/src/lib/canvas/blocks/FileExpanded.svelte
  - apps/web/src/routes/**/files/+page.svelte
  - packages/shared/ui/app/FileDialog.svelte
  - packages/shared/ui/app/FilePeek.svelte
  - packages/shared/ui/canvas/FilePreview.svelte
  - packages/shared/ui/canvas/FilePreviewBlock.svelte
  - packages/shared/ui/files/**
---

A workspace is a real directory on its runner. Everything you upload lands
there, and so does anything an agent writes. Yard shows those files on the
board, in the Files panel beside the sidebar and on the Files page.

## Uploading

Choose **Add**, then **Upload files…** in the board toolbar (or press `U`),
drop files on the board, or paste an image. Images become image blocks; anything else becomes a file block. A
file can be at most 200 MB. The block appears at once and fills in when the
upload finishes. Uploaded files go to the workspace's `uploads/` folder.

You can also drop files into a [note](notes.md), where they become
attachments.

## Previews on the board

A file block shows what is in the file, sized to the block:

- Markdown, rendered;
- plain text, and code with syntax highlighting and line numbers (HTML, SVG
  and similar files are shown as code, never rendered);
- images, video and audio;
- PDFs, in your browser's own viewer.

Other kinds show a plain card with the name, size and type. Long text shows
only its beginning. Double-click the block, or press `Enter`, to see the
whole preview; it has a **Download** button.

To keep a block small, choose **Hide preview** from its **…** menu. It then
shows only the file's name, path, size and type. **Show preview** brings it
back.

## The Files panel {#files-panel}

**Files**, under **Home** at the top of the sidebar, opens the workspace's
files in a panel between the sidebar and the page, which stays open beside it.
**Files** again, or the panel's **×**, closes it; whether it is open is kept
in this browser. On a narrow window or a phone it opens as a sheet from the
bottom instead.

- The head has **Files**, **+** (upload files into `uploads/`) and **×**;
  under it, **Filter files** narrows the tree to the names that match.
- The tree, in order: one folder per board, tagged **board**, with the
  board's docs, its `prototypes/` and its `research/` (one folder per
  investigation); `uploads`, with sizes where the board on screen knows them;
  `repos`, each repository tagged **read-only** and unfolding to its files;
  `monitors`, which leads to the Monitors page; and `sources`. The board on
  screen, uploads and the repositories start unfolded.
- The foot says that projects keep their own files, under each project.

Rest the pointer on a file for a preview: its name and where it is, its kind,
lines and size, who added or made it and when (where the board on screen
knows), its first lines highlighted (or the picture), the docs and projects
it is **Referenced in**, and "Click to open". Click it to open it in the
[file dialog](#the-file-dialog). Drag it onto the [Start work
composer](canvas.md#start-work) to add it as context.

The workspace's own address for files (`/files`) opens the panel, on Home.
On a project's page Files is the project's **Files** tab (`4`).

## The file dialog {#the-file-dialog}

A file opened from the Files panel opens in a dialog over the page, which
stays as it was beneath. On a phone it takes the whole screen.

- The head has the file's name, where it is and its kind, **Preview** and
  **Edit**, **Unsaved** while there are changes, **Save** (`⌘/Ctrl+S`),
  **Open beside** (the file on the Files page), **⋯** (**Load from disk**)
  and **×**. A repository's files have no Edit, and neither has a file for a
  viewer, while the runner is offline, or a file that is not text.
- The body is the file, in the same editor as the Files page.
- At the side: **Where** ("Launch board · doc “Rethinking the board”",
  "atlas repository · read-only"), **Edited**, **Referenced in** and **Open
  now** (the doc, the chat and the Start work composer that are open).
- The foot, **Use it:**, offers only what is open: **Attach to chat** (the
  chat shown, by name), **Attach to composer** (the Start work composer) and
  **Add to this doc** (places the file in the doc on screen; a repository's
  file is copied into `uploads/` first). Then **Copy path** and **Download**.

Closing with unsaved changes asks first. A file of a board opened from a doc
block, Uploads, a chat or a prototype's page opens in the same dialog, with
the same **Use it:** actions (see [the board](canvas.md#files)).

## The Files page

**Open beside** in the file dialog, **Open in Files** on a file or image
block, and a file name in a chat reply open the workspace's Files page, at
the file. The tree is on the left and the open file on the right. It follows
changes on the runner as they happen.

- Each row has **Add to board** (or `⌘`/`Ctrl+Enter` on the row), which
  puts the file on the workspace board, or into the project's context when it
belongs to a project; a
  dot marks files already there, and the toast's **Show on board** goes to
  the block.
- The row's **…** menu (or a right-click on the row) also copies or moves
  the file between a project and the workspace, and has **Copy path** and
  **Delete…**. Delete asks first; a folder goes with everything in it, and
  the file's tabs close. What Yard keeps for itself (a project's folder,
  `repos/`, `.yard/`) has no Delete.

On a workspace's Files page, **Upload** puts files into the workspace's
`uploads/` folder without making a block, and **Find a file** lists the
files whose name matches what you type, the workspace's own first and then
each repository's. Pick one to open it.

## Repository files

The workspace's Files page lists two things in its tree: **Workspace
files**, and under them **Repositories**, one row for each repository that
is on one of the workspace's boards, with the branch the workspace reads it
at. Unfold a repository to see its folders and files; they are listed the
first time you do.

A repository file opens on the right, in place of the editor. The line above
it says which repository and file it is, the branch, and **Read-only**:
nothing in a repository is uploaded, renamed, deleted or edited here.
Changes to a repository are made in a project, on its branch.

- **Open on GitHub** opens the file on GitHub, at that branch.
- **Add to canvas** (also the **+** on a file's row) puts a read-only block
  of the file on the board, linked to the repository, beside the
  repository's block. It is the same block **Extract this file** makes in a
  repository's explorer (see
  [Repositories and git](repositories-and-git.md)); nothing is copied. A
  picture is copied into `uploads/` and becomes an image block instead.
  Adding the same file twice shows the block that is already there.

Every row of a repository has a **…** menu too (or right-click): **Open on
GitHub**, **Copy path**, and **Add to canvas** for a file. The repository's
own row also has **Remove from workspace…**: after asking, it deletes the
workspace's copy of the repository (nothing on GitHub changes; its blocks
stay on the boards). It is refused while a project works in the repository.

A repository shows here once it has been added to a board, and stops showing
when its last block is removed or it is removed from the workspace.

## Editing and saving

Text files open in a code editor with syntax highlighting: on the Files page,
and in the file dialog under **Edit**. Edit, then press **Save** or
`⌘/Ctrl+S`. The path bar says whether the file is saved or has
unsaved changes. Leaving with unsaved changes asks first.

A Markdown file (`.md`, `.markdown`) opens rendered. **Preview** and
**Source** in the path bar switch between the page and the editor; Yard
remembers which you chose for each file until you close the tab. A link to
a line of the file opens it in **Source** on that line, and a file with
unsaved edits stays in **Source**, where you made them.

Pictures and links in a Markdown preview that use a relative path, such as
`uploads/x.png`, are read from the file's folder first, then from the task
directory (the workspace, or the project). For a file under `.yard/` (a
project's report) they are read from the task directory. A relative link
opens that file in Files.

If someone else, or an agent, changed the same file meanwhile, Yard merges
the two. When the changes clash, the file keeps its current version and the
clash waits for review; the footer shows a conflicts count.

Some files cannot be edited here:

- a repository's files are read-only on the workspace's Files page;
  changes are made in a project's worktree;
- a project's read-only checkout can be read but not changed; **Make
  writable** in the project's Git tab (or `yard worktree add <repo>` in its
  terminal) puts it on the project's branch;
- binary files and very large files are shown, not edited;
- viewers, and everyone while the runner is offline, see files read-only.

## Hidden files

Files and folders whose names start with a dot are left out of the trees.
Choose **Show hidden files** in the **…** menu of the Files page to show
them. The setting is remembered in this browser. A link to
a hidden file still opens it.

A project's tree always lists `.yard/report.md`, the agent's
[report](projects-and-specs.md); the rest of `.yard/` is Yard's own and is
never listed.

## Downloading

Use **Download** in a file block's expanded view, or **Download** on a file
attached to a note. While the runner is offline, images and files are served
from the workspace's stored copy when your organization has
[storage](storage.md) set up.
