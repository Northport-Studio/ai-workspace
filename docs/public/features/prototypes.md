---
title: Prototypes
slug: features/prototypes
description: Have an agent mock a change on your product's own pages, look through its screens, comment on a point or an area, then refine it or build it in the code.
section: How-to
group: Plan in docs
order: 23
updated: 2027-01-02
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/prototypes/**
  - apps/web/src/lib/prototypes/**
  - apps/web/src/lib/library/make-prototype.svelte.ts
  - apps/api/src/v1/prototypes.ts
  - packages/shared/src/objects/proto.ts
  - docker/box/yard-canvas.ts
---

A **prototype** shows a change before anyone builds it. An agent captures a page of your product as it is today, rebuilds it as static pages with your product's own styles, and applies the change, one screen for each state worth looking at. You look through the screens, comment where something is off, and ask for the next round. When the screens say what you mean, an agent builds them in the code.

A prototype is static pages and pictures of them. It is not deployed and it does not use real data.

## Start one

- In a doc, open the **Start work** menu and pick **Make a prototype**. See [start work from a selection](start-from-a-selection.md#start-work-on-the-whole-doc).
- On the project's home, **Build prototype** on the **Prototypes** card.
- Ask in a [chat](chat.md): "prototype bulk select on the assets page".

Each makes an [item](items.md) the agent works on; the toast has **Open** to follow it.

## The Prototypes list

**Prototypes** (`/<org>/AL/prototypes`) shows a project's prototypes as cards, the last changed first. Each has its picture, its name, where it stands, its rounds and screens, and when it changed. **Search prototypes** narrows the list. Right-click a card to open it in a browser tab, copy its link, show it in [Files](files.md) or move it to the Trash.

The badge on a card says where it stands:

| Badge | Meaning |
| --- | --- |
| **No screens yet** | The agent has not made a screen yet. |
| **In review** | The newest round is in and has no open comments. |
| **N open comments** | Comments wait for **Refine** or an answer. |
| **Archived** | It was put away. Tick **Archived** to see these. |
| **Cannot be read** | A file of it is broken. Open it to see why. |

Each is kept in the project as its own bundle (`.yard/prototypes/<name>.yproto`). One of an older kind can be looked at, but takes no comments and cannot be refined.

## Look at a round

A prototype takes the whole width beside the rail. **All prototypes** at the top goes back to the list; `⌘\` shows the sidebar over the page.

Click a card to open the prototype (`/<org>/AL/prototypes/<name>`) on its newest round. With more than one round, pick another at the top: you stay on the same screen, at the same place, so the two are easy to compare.

The screens of the round are in the strip at the foot. Click one to see it, or press ← and →. A recording plays with its own controls.

- **Move**: drag the screen, or scroll with two fingers. In Comment mode, hold Space and drag.
- **Zoom**: turn the mouse wheel or pinch, and it zooms where you point. Or use the buttons in the bar, or `+` and `-`.
- **Fit** (`0`) shows the whole screen, **100%** (`1`) its real size. Double-click switches between the two.
- **Use the page itself** shows the screen's page in a sealed frame (its scripts do not run) instead of its picture. **Phone size** shows it at phone width.
- **Full screen** leaves only the viewer, for showing it to people.

The address follows the screen you look at, so a copied link opens it.

## Comment

Press **Comment** (or `C`) for Comment mode. Click the screen to put a comment on a point, or drag to mark an area, then write. `Esc` leaves the mode. The comment stays on its place at every zoom.

The **Comments** tab beside the viewer lists the round's comments with their numbers; click one to see its place. The box at its foot comments on the whole screen.

Each comment has **Reply** and **Resolve**, like [comments](comments.md) anywhere. **Make item** makes an [item](items.md) of one, which the comment then links to.

## Rounds and changes

The **Rounds** tab lists every round, newest first, with its screens and open comments. Click one to open it. Under the open round is what it changed, each with why, and what it left as in the app. A round that does not say shows its screens against the round before: added, changed, removed.

## Refine or implement

The foot of the panel asks for the agent's next move. What you write in its box goes with it.

- **Refine** sends the round's open comments to an agent, which writes the next round. With no open comments, say what to change.
- **Implement** asks an agent to build the open round in the project's code.

Each makes an item for the work; the panel links to it and says when the work could not start yet (the machine offline, the agent busy). The next round shows up here when the agent has written it, without taking you off the one you look at.

## From an agent

An agent writes a round into the bundle: `prototype.json` (the rounds, each with its screens) and the round's pages, pictures and recordings.
