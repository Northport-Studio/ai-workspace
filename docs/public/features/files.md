---
title: Files
slug: features/files
description: Browse a project's files in the Files app, upload, rename and move them, edit text files, read its repositories, and get things back from History and Trash.
section: How-to
group: Plan in docs
order: 3
updated: 2027-01-02
covers:
  - apps/web/src/lib/files/**
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/files/**
  - apps/web/src/lib/uploads.ts
  - apps/web/src/lib/code/FilesEditor.svelte
  - apps/web/src/lib/code/files-edit.ts
  - apps/web/src/lib/code/files-edit.svelte.ts
  - apps/web/src/lib/code/FileEditor.svelte
  - apps/web/src/lib/canvas/blocks/File.svelte
  - packages/shared/ui/canvas/FilePreview.svelte
  - packages/shared/ui/files/**
---

A project is a real folder on a computer. Everything you upload lands there,
and so does anything an agent writes. The **Files** app shows that folder:
open it from the rail, or go to `/<org>/<project>/files`. Under **All
projects** (`/<org>/all/files`) it asks you to pick a project first, since
files live in projects.

## The page {#files-page}

The top of Files has your own files and folders. Nothing else is mixed in:
what an [item](items.md) works on is under **Items**, clones are under
**Repositories**, and the folders Yard keeps for itself are behind **System
folders** above the list. Nothing is moved on the computer for this; it is
only how the page shows the folder.

The sidebar has:

- **All files**, the top of the project;
- **Recent** (files you opened lately) and **Starred**;
- **Items**, each item's folder by its key and title, open items first and
  closed ones in a group of their own. Open one to browse its folder;
- **Repositories**, the project's clones with their branch;
- **Tray** (files you picked and kept for this browser tab) and **Conflicts**,
  while there are any;
- **History** and **Trash**;
- below those, the project's folders as a tree.

On a phone these are a sheet behind **Folders** next to the path.

The main area shows the open folder. Switch how with the view control in the
head: **List** (`⌘1`), **Grid** with thumbnails (`⌘2`) or **Columns**
(`⌘3`). Yard remembers the choice per project in this browser, so a photo
project can open on its grid and a code project on its list.

## Opening a file {#opening}

Click a row to select it. Click its name, double-click the row or press
`Enter` to open it over the whole page, at its own address
(`files/<path>?view`). Text, code, Markdown, tables (CSV), pictures, video,
sound, PDFs and 3D models show there. HTML and SVG files show as code: they
are never run. Any other kind shows its name, its size and **Download**.

In the head are the previous and next file of the folder (`←` and `→`),
**Open in new tab**, **Open in browser tab**, **Edit** for text and
**Download**. `Esc`, **Close** or your browser's Back returns to the folder
where you left it, with the file selected.

Right-click a file or folder for everything you can do with it: open it here,
in a new tab, to the side or in a browser tab, edit, rename, move, attach it
to an item, star, download, copy its path or link, and **Move to Trash**.
Right-click beside the rows for **New folder**, **Upload files…** and the rest
of the folder's own actions.

## Details {#details}

**Details** in the menu, or the **Inspector** button in the head, opens a
column beside the list. It follows the selection and stays open until you
close it. It shows a preview, the file's properties, **Copies** (which
machines have the file), its last **Versions** with **Restore**, and its
**Comments**. The same inspector is the **Inspector** tab of the right panel.

**Insert into a doc** in the inspector puts the file as a card at the end of one
of the project's docs, a picture as an image. It goes into the doc you opened
last in that project; if there is none, you pick the doc from a list. Folders
and Yard objects have no button.

When the project is on more than one computer, or something in it is kept on
one, a **Sync** column says where each entry is: **Synced**, **Catching
up**, **On demand** (downloaded when opened) or **Offline**. The toolbar's
**Sync: any** chip, or `sync:kept`, `sync:synced`, `sync:catching`,
`sync:ondemand` and `sync:offline` typed in the filter, shows only the entries
in that state.

### Keep on this Mac and Show in Finder {#keep}

In the desktop app's **Yard** window, the inspector's **⋯** menu has **Keep on
this Mac** (**Keep on this computer** on Windows and Linux): the file or folder
stays downloaded on this computer, even when it keeps the rest of the project
on demand, and its Sync reads **Kept**. Choose it again to let it go. **Copies**
marks the machines that keep it. A Keep belongs to one machine. In the web
app, which has no machine of its own, the **⋯** menu has **Keep downloaded
on** instead: pick one of the computers you manage (your own, or the
organization's if you are an admin) to keep the entry there, and pick it again
to let it go. A tick marks the computers that keep it.

**Show in Finder** (**Show in Explorer**, **Show in folder**) opens the
computer's file manager on the entry. It is only in the desktop app, and only
once this computer's Yard is 0.74.0 or later.

A Yard object (a doc, a prototype or an automation, saved as a bundle such as
`plan.ydoc`) opens in its own app.

## Making and uploading {#uploading}

**New** in the head makes a Yard object in the open folder (**Doc**,
**Prototype**, **Item**, **Automation**), a **Folder**
(`⇧⌘N`), or opens **Upload files…** (`⌘U`). You can also drop files on the
page. A file can be at most 200 MB. Uploads show their progress with
**Cancel** and **Retry**, and land in the folder that was open when they
started.

Rename a selected row with `F2` or **Rename**. Drag rows onto a folder, in the
list or in the sidebar, to move them, or use **Move to…**. Drop them on
**Items** in the sidebar to attach them to an item. Renaming and moving offer
**Undo** in the toast. The folders Yard keeps cannot be renamed, moved or
trashed here.

## Several files at once

Select rows with their boxes, `⌘`/`Ctrl`-click or `Shift`-click. The bar
that appears has **Download zip**, **Copy paths**, **Attach to item** (pick
an item of the project; the files are linked to it) and **Move to Trash**. A
right-click on the selection has the same.

## Finding a file

- `⌘O` opens a go-to-file list over the project's files and its
  repositories'. Pick one to open it.
- `⌘⇧F` searches inside files, in the project or one of its repositories.
  Results come grouped by file; a line opens the file in the editor at that
  line.

See also [search](search.md) for `⌘K` across everything.

## Editing text files {#editing-and-saving}

**Edit** on a text file opens it in the code editor, at
`files/<path>?edit`. Edit, then **Save** or `⌘S`/`Ctrl+S`. A link with
`?line=12` (or `#L12`) opens at that line, and `?ref=<branch>` reads the file
as it is on that branch, read-only, with **Switch to a branch**. For more
than one file, use the [Code app](code.md).

If someone else, or an agent, changed the same file meanwhile, Yard merges
the two. When the changes clash, Files opens the clash in a three-way view
(`files/…?conflict=<id>`) where you choose what to keep.

Some files are only read:

- a repository's reference copy: changes are made on a project's branch
  ([Repositories and git](repositories-and-git.md));
- binary files and very large files;
- on a phone, files are read in a highlighted view, not edited;
- viewers see everything read-only.

## Hidden files

Files and folders whose names start with a dot are left out. **Hidden files**
above the list (or `⇧⌘.`) shows them, muted, with a count of how many there
are. At the top of the project the same switch is called **System folders**
and shows Yard's own folders too, each with a word on what it is for. A link
to a hidden file still opens it.

What an agent makes under `.yard/` is worth knowing:

| Folder | What it holds |
| --- | --- |
| `.yard/report.md` | The agent's [report](projects-and-specs.md) |
| `.yard/screenshots/` | The pictures it takes |
| `.yard/sources/` | What it makes pictures and files from (a diagram's source, a chart script) |
| `.yard/scratch/` | Its throwaway files, not kept in the project's history |

## History and Trash

**History** lists every commit of the project, newest first, with the run
that made it. Open one to see the files it changed and their diff. **Revert**
undoes that commit with a new one; **Restore project to here** puts the whole
project back as it was then. Both ask first.

**Move to Trash** keeps a file for 30 days. **Trash** lists what is there,
where it was, who moved it and **Kept until**. **Restore** puts an entry back
where it was; **Delete forever** asks first, and **Empty Trash** clears it.

## The file dialog {#the-file-dialog}

A file opened from a chat, a doc block or a prototype's page opens in a
dialog over the page, which stays as it was beneath. It has **Preview** and
**Edit**, **Save**, and **Open in Files**, and at the foot what can be done
with the file while a chat, a composer or a doc is open: attach it, or add it
to the doc. Closing with unsaved changes asks first.

## Downloading

**Download** in the inspector, a row's menu or the file dialog saves a file
under its own name, pictures and PDFs included. **Download zip** on the bulk
bar saves several, zipped in your browser.

When an agent links a file it made for you in a reply or a report, a
**Download** button follows the link; see
[Chat](chat.md#replies).

## Exporting Markdown as .md or PDF {#export}

A doc, and a Markdown file opened in Files, have **Export** with **Markdown
(.md)** and **PDF**. **Markdown (.md)** saves the text. **PDF** opens your
browser's print dialog on the rendered page alone; choose **Save as PDF**
there. The PDF is made in your browser: nothing is sent anywhere. Both Markdown files and notes
draw their math (`$…$` and `$$…$$`) as a doc's PDF does; see
[Math](docs.md#math).
