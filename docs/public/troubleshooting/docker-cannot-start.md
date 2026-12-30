---
title: "YRD-DOCKER-004: The docker program cannot be started"
slug: troubleshooting/docker-cannot-start
description: A docker program was found, but this account cannot run it.
section: Reference
order: 33
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/docker-install.ts
---

**Error `YRD-DOCKER-004`.** A `docker` program is on this computer, but it could not be run: its file is not executable for this account, or it is for another kind of processor.

## Fix it

- Reinstall Docker Desktop (Mac, Windows), or Docker Engine on Linux, for this computer's processor (Apple silicon or Intel on a Mac).
- On Linux, when Yard runs from a directory the account cannot enter (after `su` from root's home), start it from your own home: `cd ~` or `su - <user>`.
- The error shown with this code names the file Yard tried to run: check its permissions with `ls -l <that file>`.
