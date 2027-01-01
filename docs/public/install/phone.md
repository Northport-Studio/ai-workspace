---
title: Yard on your phone
slug: install/phone
description: Add Yard to your phone's home screen, find your way with the tab bar, what works on a small screen, and what happens with no connection.
section: Install
order: 3
updated: 2026-12-30
covers:
  - apps/web/static/manifest.webmanifest
  - apps/web/src/service-worker/**
  - apps/web/src/lib/shell/phone/**
  - apps/web/src/lib/shell/places.ts
---

# Yard on your phone

Yard has no app to download for phones. Open your Yard address in the phone's browser, sign in, and it lays itself out for the small screen. Add it to your home screen and it opens full screen, like an app.

## Add it to your home screen

The first time you open Yard on a phone, a card under the top bar says **Add Yard to your home screen**.

- **Android (Chrome, Edge, Samsung Internet)**: press **Install**, then confirm in the browser's dialog.
- **iPhone and iPad (Safari)**: the card shows how. Tap **Share**, then **Add to Home Screen**. Press **Got it** to put the card away.

**Not now** hides the card for 30 days. Once Yard runs from the home screen, the card does not show again.

## Finding your way

The bar at the bottom has five tabs: **Home**, **Inbox**, **Items**, **Chat** and **More**. **More** opens a sheet with the other places (**Docs**, **Files**, **Runs**, **Automations**, **Apps**, **Photos**, **People**, **Agents**), any mods that work on a phone, and **Projects and views**, which opens the sidebar with your projects, saved views and pins.

The top bar shows the page's title and a search button. Below an app's own page (an item, a doc) it has **Back**, which goes up to the app. Both bars slide away while you scroll down and come back when you scroll up. While the keyboard is open the tab bar stays hidden, so the field you type in keeps the room.

## What works on a phone

- **Chat**, **Inbox** and **Items**: read, reply, triage and start work. See [chat](../features/chat.md), [inbox](../features/inbox.md) and [items](../features/items.md).
- **Runs**: follow what agents and tests are doing. See [runs](../features/runs.md).
- **Automations**: run, test, pause and resume, and follow a run. The details open in a sheet. See [automations](../features/automations.md#on-a-phone).
- **Photos**: browse, open and comment on photos. See [photos](../features/photos.md).
- **Code**: read only. You can browse files, see Problems and read the Git tab, but not edit or open a terminal. See [Code](../features/code.md#on-a-phone).

On a phone the top bar is the page's only header:

- **Items**: one bar under it has **Filter**, the view and **New**. **Filter** opens a sheet with the filter, **Group by** and **Show** with the count.
- **An item's page**: the title shows two lines; tap it to read all of it. The status, agent and worktree are one row you swipe sideways, **Start** is one full-width button, and the other actions are in **⋯**. A long criteria note folds to two lines with **Show all**.
- **Settings**: **Back** in the top bar goes to the list of sections. Each section's groups stack, and its tables become lists.

Anything that needs a keyboard and a wide screen, such as a terminal or editing code, waits for a computer.

## With no connection

An installed Yard keeps only its own screens on the phone, never your data. With no connection it still opens and says it is offline, instead of the browser's error page. What you were looking at is not kept: reconnect to read it again.

When it is a computer, not your phone, that cannot reach Yard, see [YRD-ONLINE-001](../troubleshooting/offline.md).
