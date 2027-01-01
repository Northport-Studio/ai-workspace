---
title: "YRD-MEM-001: Not enough memory for an agent"
slug: troubleshooting/memory
description: This computer has less memory than one agent needs to work comfortably.
section: Reference
order: 40
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - packages/shared/src/sizing.ts
  - apps/runner/src/deps/check.ts
  - apps/runner/src/env.ts
---

**Error `YRD-MEM-001`.** This is a warning, not a stop: the computer has less memory than Yard's minimum for one agent at a time. It still works, but builds and tests can be slow or stopped for lack of memory.

## What helps

- Close programs you do not need while agents work.
- Docker Desktop gives containers only part of the computer's memory: *Settings → Resources* can give it more.
- Let one agent work at a time: set `RUNNER_AGENT_CONCURRENCY=1` in the machine's environment and restart Yard on it (`yard runner service restart`). The default is 4.

The minimum and recommended sizes are on [Connect a computer](../install/runner.md).
