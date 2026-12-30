---
title: Link blocks
slug: features/link-blocks
description: Put web pages on a canvas as preview cards, or show the live page inside the block.
section: How-to
group: Plan in docs
order: 4
updated: 2026-12-30
covers:
  - apps/web/src/lib/canvas/LinkDialog.svelte
  - apps/web/src/lib/canvas/blocks/Link.svelte
  - apps/web/src/lib/canvas/frame.ts
  - packages/shared/ui/canvas/LinkBlock.svelte
  - packages/shared/ui/canvas/WebFrame.svelte
  - apps/runner/src/preview.ts
  - apps/web/src/lib/canvas/canvas-menus.svelte.ts
  - apps/web/src/lib/canvas/toolbar.svelte.ts
---

A link block keeps a web page on a [canvas](canvas.md): a design file, an
issue, an article, documentation. It shows as a card with the page's title,
or as the live page itself.

## Adding a link

- Choose **Add** in the canvas toolbar, then **Note, upload or link** and
  **Link**. Enter the **Address** (Yard
  adds `https://` when you leave it out) and, if you like, a **Title** to
  show on the block, then **Add link**.
- Paste a web address onto the canvas.
- Drag a link from another browser tab onto the canvas.

## Previews

When a link is added, Yard reads the page and fills in its title,
description, site name and image. The page is fetched from the project's
machine, not from your browser. If you gave the link a title yourself, it
stays.

To read the page again, choose **Refresh preview** from the block's **…**
menu. Some pages have nothing to show; the card then keeps the address.

## Opening the page

On a card, **Open** opens the page in a new browser tab. Double-clicking
the card does the same.

## Show page and Show card

Choose **Show page** from the block's **…** menu to show the page itself,
live, inside the block. The block grows to a useful size and you can resize
it like any other. Where the larger block would lie over its neighbours, it
moves to the nearest free place instead. A slim bar above the page shows the site, its address and
**Open**. **Show card** turns it back into a card.

Which one a block shows is saved with the block, so everyone in the
project sees the same.

While a page is shown, the canvas still comes first: you can drag, select
and pan over it as usual. To scroll or click inside the page, select the
block on its own in Select mode. Select something else and the page goes
back to being part of the canvas.

## Sites that refuse frames

Many sites do not allow being shown inside other pages. Yard checks this when
it reads the preview. For such a site the block says "This site does not
allow being shown inside other pages." with an **Open** button instead of the
page.

A page is also not shown when:

- it is a plain `http://` page and Yard is served over `https://`;
- the address is not a web address;
- it is a page of Yard itself.

Some sites refuse only certain browsers, or only after a redirect. Yard
cannot detect that ahead of time, so your browser may show its own "refused
to connect" message in the block. Use **Open** for those.

Pages in a block cannot navigate Yard itself and are sent no referrer.

## Expand

Choose **Expand**, or double-click a block that shows its page, to see the
page larger, in a panel over the canvas. The address is in a bar above it, with
**Reload** to load it again and **Open** to open it in a tab. On a card,
Expand shows the title, description and address, with **Open link**.

## Using links with agents

Like any block, a link can be selected as context for work or a question.
**Ask the agent** in its menu asks the project's agent about it. See
[start from a selection](start-from-a-selection.md) and [chat](chat.md).
