---
title: "YRD-PY-001: Python 3 is not installed"
slug: troubleshooting/python-missing
description: Running without containers on Windows needs Python 3 for terminals.
section: Reference
order: 38
updated: 2026-12-30
covers:
  - packages/shared/src/runner-errors.ts
  - apps/runner/src/windows/tools.ts
---

**Error `YRD-PY-001`.** A Windows computer **without containers** opens terminals with a small Python helper, and no Python 3 was found.

## Fix it

- **Yard for desktop:** press **Install** (it runs `winget install --id Python.Python.3.12 -e`).
- **By hand:** install Python 3 from [python.org](https://www.python.org/downloads/windows/).

The `python3` that opens the Microsoft Store does not count: it is only a shortcut to the Store. Yard skips it.

With containers (the default) Python is not needed on the computer.
