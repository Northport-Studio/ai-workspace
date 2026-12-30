---
title: Run locally and playtest
slug: features/run-locally
description: Run a project's app on your own computer from its home page or Yard for desktop, run it on the org's box instead, and send testers a playtest link.
section: How-to
group: Run a project
order: 17
updated: 2026-12-30
covers:
  - apps/web/src/lib/project-home/**
  - apps/api/src/v1/project-home.ts
  - apps/runner/src/desktop/local-runs.ts
  - apps/runner/src/desktop/backend.ts
  - apps/runner/src/desktop/server.ts
  - apps/desktop/src/lib/screens/Run.svelte
---

# Run locally and playtest

A project runs as its app: the web front end, game or API you deployed from its **Apps** page (see [Apps](apps.md)).
The **Run locally** button at the top right of the project's home runs that app on a computer you choose. Yard itself
never runs it: the computer's runner does, in its sandbox, as it hosts every app.

## Run it on your computer

1. Connect your computer with Yard for desktop, and turn on hosting for it in **Settings → Machines** (see [Machines](../computers/machines.md)).
2. Open the project's home (`/<org>/<KEY>`) and press **Run locally**, or ⌘R (Ctrl+R on Windows and Linux).

The app moves to your computer with its saved data and starts there. When it is already on your computer, it just
starts. While it runs, the button reads **Stop**.

In Yard for desktop, the **Run** page lists what runs on this computer. Its **Run locally** and **Playtest** menus in the
tray start a project the same way.

## The run menu

The arrow next to **Run locally** opens the run menu:

| Row | What it does |
| --- | --- |
| **Run locally** (⌘R) | Runs the app on your own computer. |
| **Run on &lt;box&gt;** | Runs it on the org's box with hosting on. It keeps running while your computer sleeps. |
| **Build for playtest** | Deploys the app again from the project's files, for a fresh link. |
| **Deploy demo…** | Opens the Apps page's deploy form. |

A row that cannot run now stays in the menu, greyed out, with the reason next to it. For example, "alex-mac is offline",
"Turn on hosting for studio-box in its settings", or "Deploy a demo first".

## Playtest

**Playtest** in the project's head opens the playtest sheet:

- When the app is live, it shows the link. **Copy link** copies it for testers. Testers need no Yard account and
  nothing to install.
- When the app is stopped, **Run on &lt;box&gt;** starts it on the org's box. The link then works while your computer
  sleeps.
- With no app yet, **Build for playtest** deploys one.

Who can open the link follows the app's access setting on its Apps page.

## Who can run a project

Editors and owners of the project can run, stop and playtest it. Viewers see the menu with every row disabled.
