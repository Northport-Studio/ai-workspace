---
title: "YRD-MEM-001: Not enough memory for an agent"
slug: troubleshooting/memory
description: This computer has less memory than one agent needs to work comfortably.
section: Reference
order: 40
updated: 2026-12-06
covers:
  - packages/shared/src/runner-errors.ts
  - packages/shared/src/sizing.ts
  - apps/server/src/deps/check.ts
---

**Error `YRD-MEM-001`.** This is a warning, not a stop: the computer has less memory than Yard's minimum for one agent at a time. It still works, but builds and tests can be slow or stopped for lack of memory.

## What helps

- Close programs you do not need while agents work.
- Docker Desktop gives containers only part of the computer's memory: *Settings → Resources* can give it more.
- Let one agent work at a time: in Yard, the computer's **Settings → Agents at once**.

The minimum and recommended sizes are on [Connect a computer](/docs/install/runner).
