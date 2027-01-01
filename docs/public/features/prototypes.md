---
title: Prototypes
slug: features/prototypes
description: Have an agent mock a change on your product's own pages, play the round like a video, comment at a moment or with a pin, present it, then refine it or build it in the code.
section: How-to
group: Plan in docs
order: 23
updated: 2026-12-30
covers:
  - apps/web/src/routes/(app)/\[org\]/\[scope\]/prototypes/**
  - apps/web/src/lib/prototypes/**
  - apps/web/src/lib/library/make-prototype.svelte.ts
  - apps/api/src/v1/prototypes.ts
  - packages/shared/src/objects/proto.ts
  - docker/box/yard-canvas.ts
---

A **prototype** shows a change before anyone builds it. An agent captures a page of your product as it is today, rebuilds it as static pages with your product's own styles, and applies the change, one screen for each state worth looking at. You play the screens, comment where something is off, and ask for the next round. When the screens say what you mean, an agent builds them in the code.

A prototype is static pages and pictures of them. It is not deployed and it does not use real data.

## Start one

- In a doc, open the **Start work** menu and pick **Make a prototype**. See [start work from a selection](start-from-a-selection.md#start-work-on-the-whole-doc).
- On the project's home, **Build prototype** on the **Prototypes** card.
- Ask in a [chat](chat.md): "prototype bulk select on the assets page".

Each makes an [item](items.md) the agent works on; the toast has **Open** to follow it.

## The Prototypes list

**Prototypes** (`/<org>/AL/prototypes`) shows a project's prototypes as tiles, each with its picture, title, rounds and screens. **Search prototypes** narrows the list, and **Archived** shows the archived ones too.

Most prototypes are kept as their own bundle in the project (`.yard/prototypes/<name>.yproto`). A project that was not moved to the new layout yet still keeps them as blocks of its canvas: they show with **Canvas** on their tile, and **Kept as** switches between **All**, **Bundles** and **On the canvas**. A prototype kept on the canvas can be played but takes no comments, and cannot be refined, until its project is moved.

## Play a round

Click a tile to open the prototype (`/<org>/AL/prototypes/<name>`). Its head shows where it stands, the **Round** switch when there is more than one, **Files** (the round's folder in [Files](files.md)) and **Present**.

The player shows the screen at the playhead. A round plays like a video: each screen stays a few seconds, and a round can carry a video, a voice-over or music too. Under the player:

- The bar: play or pause (Space or `K`), back and on a screen (← → or `J` `L`), the time and a scrubber with a tick per screen and a marker per comment. `Home` and `End` jump to the start and the end.
- **Live page** shows the screen's page itself, running in a sealed frame, instead of its picture. **Phone size** shows it at phone width.
- The timeline has a lane for each track (Screens, Video, Voice, Music). Click a clip to jump to it; the card beside says its file, when it plays and whether it is the capture of the page as it is today.

## Comment

The **Comments** tab beside the player lists the round's comments in time order.

- Pause where something is off and write in **Comment at 0:12**: the comment is at that moment. Its time chip moves the playhead back there.
- **Pin** (or `P`), then click the screen, to pin a numbered comment to that spot.

Each comment has **Reply** and **Resolve**, like [comments](comments.md) anywhere. To turn comments into work, tick them (or **Pick every comment**) and press **Make item** (**Make N items**): each becomes an [item](items.md) that links back to its moment.

## Present

**Present** shows the round full screen, for showing it to people and reviewing it together. The screen fills the stage with its pins on it, and the comments sit at the side. Space plays, ← → step, `P` drops a pin and asks what it is about, `Esc` leaves.

## Rounds and changes

The **Rounds** tab lists every round, newest first: its screens, length, comments and what it changed. Click one to open it. **Changes** says what the open round **Changed on purpose**, each with why, and what it **Left as in the app**. A round that does not say shows its screens against the round before: added, changed, removed.

## Refine or implement

The **Next step** card asks for the agent's next move. **Anything to add** goes with it.

- **Refine** sends the round's open comments to an agent, which writes the next round. With no open comments, say what to change.
- **Implement** asks an agent to build the open round in the project's code.

Each makes an item for the work; the card links to it and says when the work could not start yet (the machine offline, the agent busy).

## Where it stands

The badge next to the prototype's name:

| Badge | Meaning |
| --- | --- |
| **Making round N** | The agent is making the first round, or the next one after **Refine**. |
| **Needs you** | The agent asked a question in its chat and waits for the answer. |
| **Stopped** | The agent's turn ended before the round was in. Open its log to see why. |
| **In review** | The round is in; hover to see how many comments wait for **Refine**. |
| **Spec written** | A spec was made from it, but no work yet. |
| **In a project**, **In N projects** | Work was made from it. |
| **Done** | Every piece of work made from it is closed or merged. |

## From an agent

An agent writes a round into the bundle: `prototype.json` (the rounds, each a timeline of tracks and clips) and the round's pages, pictures and media. For a prototype still kept on a canvas, it hands the round to its block with:

```sh
yard-canvas prototype prototypes/<name> [--link <block>]... [--block <id>] [--sheet <id>]
```
