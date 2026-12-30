---
title: "YRD-UPDATE-002: Yard on this computer is out of date"
slug: troubleshooting/runner-outdated
description: The Yard that runs workspaces on this computer is older than the app or the server accepts, so it stops right after it starts.
section: Reference
order: 47
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/desktop/backend.ts
  - apps/runner/src/desktop/host.ts
  - apps/runner/src/update.ts
  - apps/web/src/lib/settings/sections/machines/**
---

**Error `YRD-UPDATE-002`.** The Yard that runs workspaces on this computer (the `yard` program its background service starts) is older than Yard for desktop. The server only accepts computers from a certain version on, and refuses older ones: the runner stops right after it starts, with a line such as *Runner v0.51.0 is older than 0.60.0, the oldest supported*.

This happens most often when `yard` was installed from a terminal some time ago and Yard for desktop was installed later: the app manages the runner the terminal set up, which still runs the old program.

## Fix it

Press **Update Yard here** on the error. The app puts its own `yard` in place of the old one (the same file the terminal uses, so `yard` in a terminal is updated too) and starts Yard again. Your workspaces, organizations and settings stay as they are.

## If the update fails

The error then says why. Most often the old program sits in a folder this account may not change, such as `/usr/local/bin` after an install as administrator. Then:

- Run `yard update` in a terminal (with `sudo` when it was installed as administrator).
- If `yard update` says the downloaded build *does not run on this machine*, it now also says what happened (an exit code, an illegal instruction, what the build printed). Run the install command from **Settings**, **Machines**, **Add a machine** in Yard again (**On a server without Yard yet**): it replaces the program and keeps your settings.
