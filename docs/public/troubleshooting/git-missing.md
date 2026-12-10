---
title: "YRD-GIT-001: Git is not installed"
slug: troubleshooting/git-missing
description: Yard needs Git to work with your repositories on this computer.
section: Reference
order: 37
updated: 2026-12-10
covers:
  - packages/shared/src/runner-errors.ts
  - apps/server/src/windows/tools.ts
---

**Error `YRD-GIT-001`.** Git was not found on this computer.

## Fix it

- **Yard Desktop:** press **Install**. On Windows Yard runs `winget install --id Git.Git -e`; on a Mac it opens Apple's *Command Line Developer Tools* installer, which includes Git.
- **In a terminal:** `yard server install git`, or download it from [git-scm.com](https://git-scm.com/downloads).

On Windows keep the default install folder: Yard looks for Git there (`C:\Program Files\Git`) and uses the Unix tools that come with it.

In container mode the workspace image brings its own Git; this error only stops a computer **without containers**.
