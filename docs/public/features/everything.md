---
title: Everything is part of Files now
slug: features/everything
description: The Everything mod folded into Files. Browse a project's things in Files, and find anything with search and ⌘K.
section: How-to
group: Plan in docs
order: 2
updated: 2026-12-30
covers:
  - mods/everything/mod.json
  - packages/shared/src/mod/fold.ts
---

Everything used to be a mod with one page for all of a project's docs,
files, chats and charts. It is part of Yard now: its page opens
[Files](files.md).

## Where things went

- **Browse a project**: open **Files** from the rail, or go to
  `/<org>/<project>/files`. See [Files](files.md).
- **Find anything**: ⌘K looks through every kind of thing you may
  see. See [Search](search.md).
- **A mod's own view of things**: a mod's view for the old `everything.view`
  slot now shows in Files, as `files.view`. See
  [Views](../mods/views.md#slots).

## On the Mods page

Everything is listed under **Part of Yard now** on the
[Mods page](../mods/mods.md). It can't be turned on or off.
