---
title: Prototypes
slug: features/prototypes
description: Have the agent mock a change on your product's own pages, review the screens on its page, comment and refine, then make a spec or a project from them.
section: How-to
group: Plan in docs
order: 23
updated: 2026-10-22
covers:
  - apps/web/src/lib/prototypes/stage.ts
  - apps/web/src/lib/prototypes/projects.ts
  - apps/web/src/lib/prototypes/PrototypePage.svelte
  - apps/web/src/lib/library/work-place.ts
  - packages/shared/ui/canvas/PrototypeHeader.svelte
  - packages/shared/ui/canvas/ScreenComments.svelte
  - apps/web/src/lib/prototypes/prototype-page.svelte.ts
  - packages/shared/ui/canvas/PrototypeProgress.svelte
  - apps/web/src/lib/canvas/prototype-blocks.svelte.ts
  - apps/web/src/lib/canvas/BoardPrototypes.svelte
  - apps/web/src/lib/canvas/PrototypeReviewHost.svelte
  - apps/web/src/lib/canvas/ProjectPrototypes.svelte
  - apps/web/src/lib/canvas/blocks/Prototype.svelte
  - packages/shared/ui/canvas/PrototypeBlock.svelte
  - packages/shared/ui/canvas/PrototypeReview.svelte
  - packages/shared/ui/canvas/PrototypePreview.svelte
  - packages/shared/ui/canvas/PrototypeRoundRail.svelte
  - packages/shared/ui/canvas/PrototypeForm.svelte
  - packages/shared/ui/canvas/PrototypeScreenView.svelte
  - packages/shared/src/canvas/prototype.ts
  - docker/box/yard-canvas.ts
---

A **prototype** shows a change before anyone specifies it. It is a page of
its own, listed under **Prototypes** in the sidebar: a gallery of screens the workspace agent mocked on your product's
own pages. You look at the screens, comment on the ones that are not right,
and press **Refine** for the next round. When the screens say what you
mean, you make a spec or a project from them.

A prototype is static pages and pictures of them. It is not deployed and it
does not use real data.

## Start one

There are four ways.

- In the [work composer](canvas.md#work-composer), on Home or with **Start
  work** (`⌘J`) on any page: say what to mock, choose **Prototype** and
  press **Build prototype**. It belongs to the workspace: nothing is
  picked. On a doc it is placed in that doc with the chips (docs, ticked
  things, attached files) as its context, and opens as a tab of the chat
  column. From anywhere else, a canvas too, it is made on the **Prototypes**
  page, joined to the blocks among the chips (a note, a support thread, a
  repository); files attached there do not go along yet. There is no form.
- On a canvas, press **Add**, then **Prototype**.
- Ask in the chat: "prototype bulk select on the assets page".
- From a finished [investigation](investigations.md): **Build prototype**.

**Add**, then **Prototype** opens a small form:

| Field | What to write |
| --- | --- |
| What to mock | The change, in plain words. |
| The page it starts from | Optional. An address of a running app, or a path in a repository. |
| Also at phone size | Every screen is also rendered at 390 by 844. |

Press **Make the prototype**. The block appears at once and says
**Working**, with what the agent is doing right now. Thin lines join it to
the blocks you selected: they are its context.

## What the agent does

The agent works in a chat of the block's own. **Open its log** on the block
shows that chat in the chat panel, with every step, and you can write to the
agent there.

For the first round it:

1. Captures the page as it is today. That capture is the first screen.
2. Reads the page's source in the repository.
3. Rebuilds the page as static HTML with your product's own styles.
4. Applies the change, one screen for each state worth reviewing.
5. Renders every screen at 1440 by 900, and at phone size when asked.

### When the agent asks a question

The agent may need something from you before it can go on, for example which
of two pages you mean. It asks in the block's chat, and the block says so:
it shows **Needs you** and the question, and its primary button is
**Answer**. Press it and the chat opens in the chat panel with the question
as a form. Send your answer and the block is back to **Working**. The
opened review shows the same question with **Answer**, and its row under
**Prototypes** in the sidebar says **Needs input**. The prototype's page says
**Needs you** next to its name and lists the questions over the screens (in
their place before the first round), with **Answer**, which brings up its
chat beside the page (full screen on a phone).

### When there is nothing to go on

With context (linked blocks, a page to start from or attachments) the agent
builds at once. A request with none of these, or one too vague to build
from, makes the agent ask first, with questions in the chat. Each one
names the prototype, so it is clear they are about the page to mock up, not
about Yard: what the page in the prototype is for and who uses it, which
platform the prototype is for, and **References for the prototype**, which
you must answer:

- **Research similar products and designs**;
- **Find reference images for me to approve**: the agent saves candidate
  pictures to `uploads/refs/` and asks you to approve them, each picture an
  option, before it builds;
- **No references, just start**.

Meanwhile the block shows **Needs your answers** with **Answer**, which opens
its chat.

The files are in the workspace, where [Files](files.md) shows them:

```
prototypes/<name>/
  prototype.json          the manifest: title, rounds, screens, sources
  round-1/
    <screen>.html         one static page per screen
    assets/               the styles the pages use
    shots/<screen>.png    the picture of each page
```

## The gallery

The block reads as a storyboard. Under its title, a row of rounds shows each
round made (with how many screens it has and what it was made from) and, dashed,
the next round the open comments would make; press a round to review it. The
capture of the page as it is today stands apart on the left, locked: it is the
reference every screen is compared with, not a screen, so it takes no comments.
Then each screen of the round as a picture with its name, the number of open
comments on it, the start of the newest one and a tag: **Changed**, **New**, or
**Unchanged** against the round before.

Under the screens, a line says what the round changed on purpose (from its
change log), with **What changed** to see it side by side. Then the folder of
the round (press it to open the folder in Files) and the block's actions. The
footer counts the open comments on screens and on the whole round, with
**Comment on the whole round**. The block has no floating bar: its actions are
in its footer.

There is one primary button:

- **Answer** while the agent waits for an answer to a question.
- **Refine with N comments** while a comment is open.
- **Create spec** otherwise.

**Start work** is always beside it.

## Review and comment

Press the block's open button, or double-click a screen, to open the
review over the page. Its header has the row of rounds. On the left, **The
whole round** comes first, then **Reference** (the page today, locked), then
the screens of the round, each with its tag and the number of open comments.
The open screen is shown with the path of its page; **Open the page** shows the
page's file in Files, in a new tab. Beside it, **What round N changed here**
lists what the change log says about this screen.

Above the picture, **Fit width** shows it at most at its own width (a tall
phone page scrolls inside the preview, with a **Whole screen** strip beside it
that marks the visible part and the pins; press the strip to go there), **Whole
screen** fits all of it and **100%** shows it at its own size, next to its size
in pixels. The switch in the header shows, in the same spot, the round, the
round before (**Round N−1**), **Today** or **Side by side**. Press **T** for
today and hold **Space** to flash the round before.

**Side by side** puts the screen next to today's page, or next to the round
before (**Against today**, **Against round N−1**). Dashed numbered outlines
mark what the round changed, where the change log says where; beside it, the
full log: **Changed on purpose** with why, and **Drawn simpler, unchanged in
the app**.

Click the picture to pin the comment you write to that spot; the pins are
numbered on the picture and in the list, and pressing a comment shows its pin.
Write in **Add a comment on this screen** (or on this spot) and press
**Comment**. A screen
can have several comments, from several people; everyone in the workspace sees
them at once. You can edit or delete your own while it is open. There is no
approve and no reject: a screen is right when nobody has a comment left.

On the prototype's own page, a screen shown large says **Click anywhere on
the screen to pin a comment to that spot**, and a **Click to comment** label
follows the pointer over the picture. Click a spot (without dragging) to pin
a numbered comment there. To comment on the whole screen instead, write in
**Comment on this screen** under the picture and press **Comment** (or
Ctrl/⌘+Enter).

A comment or a reply in a screen's comments can carry attachments: press the
paperclip beside the field for **This device** or a search over the docs and
blocks, paste or drop a file on it, or drag a doc, a block, a prototype or a
file from the sidebar or Files onto it. Up to ten per comment; an uploaded file
is saved with the comment once its upload is in. They show as chips under the
comment, and **Refine** gives them to the agent with it: files to read, docs
and blocks as context.

A screen shown large behaves like a small canvas: it fits whole, the mouse
wheel zooms at the pointer (a trackpad's two-finger scroll moves it), a pinch,
the **+**, **−** and **0** keys or the controls under it zoom too, and you
drag it to move it, far in or out. Drag the frame's corner to resize it. Pins
stay on their spot at any zoom.

Comments that are not about one screen go on the whole round: write in the
field of the bar at the bottom (**Comment on the whole round, not one screen**,
Ctrl/⌘+Enter) or open **The whole round**, which lists them and what **Refine**
will send. **Refine** counts them with the screen comments and sends them
first.

On a phone the review is one column: each screen with its comments under
it.

A prototype asked for from the work composer can say what it is for that run
(**Specify**):
the kind of thing (web app, mobile app, dashboard, landing page, email,
slides…), how many directions, how finished it looks (wireframe, product
styles or polished), and which states to show too (empty states, errors,
loading, dialogs). The agent is told them as one line with the request.

## Refine

**Refine with N comments** sends every open comment to the agent in one
message, each with the screen and the page it is about. The agent makes the
next round in `round-<n+1>/`:

- A screen with a comment is reworked.
- A screen without a comment is copied unchanged, except where a comment on
  another screen changes something it shows too (the brand name, the
  navigation, a shared header): that change is made on it as well.
- A new screen is added when a comment asks for one.
- A screen marked **Not kept** is dropped from the next round.

The block says **Working** meanwhile (the prototype's row in the sidebar shows its spinner on every page), and the round you were looking at
stays until the new one is in. A comment you write while the agent works is
kept for the round after.

On the prototype's own page, the **Refine or start work** button in the
header (or `⌘J`) opens the work composer on **Refine** while a round is open,
with a chip such as "Round 24 · 6 comments": what you write goes with the
comments as an overall comment, and the composer can send without words.

Under a round's screens, a **Change log, round N** says what the agent
deliberately changed, each with why, and what it **left untouched** (it stays
as in the app). The project made from the prototype is given the same list.

When the round is in, the comments it used are history. They are no longer
counted and are not sent again. In the review they are folded under **Used
for round N** on their screen. The round switch at the top shows earlier
rounds, read-only, each with the comments it was made from.

## Make a spec or a project from it

**Create spec** (**Write spec** on the prototype's page) makes a project that
writes its spec first: the new-project dialog opens with the prototype as
context, and the agent writes the spec in that project. The workspace keeps
prototypes and docs; specs live in projects. To keep going without a
project, refine the prototype instead.

**Start work** makes a project straight from the prototype and asks only
for one line.

Either way the project gets the pages, not only the pictures: the current
round's folder is copied into the project's directory at the same path, and
the prototype is listed in the project's context. Comments that are still
open go with it: the project's first instructions list them per screen, as
changes still to make. Comments a round already used are not sent.

## Where it stands

A prototype's page says where it stands next to its name, so you do not
have to work it out from the round number:

- **Making round N**: the agent is making the first round, or the next one
  after **Refine**. A panel over the screens says what it is doing now.
- **Needs you**: the agent asked a question and makes nothing until it is
  answered. The panel lists the questions, with **Answer**.
- **Stopped**: the agent's turn ended with an error before the round was in.
  The panel has **Open its log**, to see why.
- **In review**: the round is in. Beside it, how many comments wait for
  **Refine**.
- **Spec written**: a spec block is joined to it, but no project was made
  from it yet.
- **In a project**: a project was made from it (or from its spec), or links
  it. Several open ones say **In N projects**.
- **Done**: every project made from it is closed or has its pull requests
  merged or closed.

A project decides over everything else: once there is one, more comments
or a new round do not change the stage.

On a computer, a strip over the prototype's head says which project it is
in, and replaces the stage beside its name while there is one: **Project**,
the project's name, its status and the step its agent is at ("step 3 of 5"),
with **Open project**. In two or more open projects the button reads
**2 projects** and opens a list of them with their status, the done ones
under **Done**. Once every project is done, the strip names the project in
green with its done status (**Merged**). Without a project the strip stays,
quiet: **Not in a project yet**, with **Link to a project** (a list of the
open projects to put it in) and **Start work**.

The breadcrumb then goes through the project, `<workspace> / Work /
<project> / <prototype>`, Work and the project as links. In the sidebar,
a prototype in an open project has the project icon on its row, and while
it is on screen its project's row under **Work** is outlined with a screen
icon. Under **Used in**, a project is tinted in its status colour, so it
reads apart from a doc.

## As chat context

Select a prototype and the agent gets its pictures, the paths of its
pages, the open comments and what it was made from. Press single screens
in the gallery to pass only those. Pinning works as for any block.

## In a project

Ask a project's agent for a prototype and it writes one into the project's
directory. The project page shows it under **Made by this project**, with
the same gallery and review. **Refine** there writes to the project's chat.
It stays in the project: it is not copied into the workspace's **Prototypes**.

## From an agent

An agent hands a round to its block with one command:

```sh
yard-canvas prototype prototypes/<name> [--link <block>]... [--block <id>] [--sheet <id>]
```

It reads `prototype.json`, checks that every page and picture it names
exists, and makes the prototype block or updates the one that shows the
folder. `--link` joins it to a block it was made from. `--block` fills a
block that is already there, and `--sheet` names its tab when that
is not the first.

A round that only made it into `prototype.json` (an agent that forgot the
command, or a person who edited the folder) still reaches its block: Yard
reads the manifest of every prototype block when an agent's turn ends and
whenever the folder changes, and brings a newer round onto the block. The
comments sent for that round become its history, so **Refine** no longer
offers them.
