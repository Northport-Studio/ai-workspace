---
title: yard.toml
slug: reference/yard-toml
description: The [runs] table in a repo's yard.toml, which says where yard run sends commands and tests.
section: Reference
order: 4
updated: 2026-12-30
covers:
  - apps/runner/src/config/yard-toml.ts
  - apps/runner/src/cli/run.ts
  - packages/shared/src/contract/run-config.ts
---

A `yard.toml` at the top of a repo tells [`yard run`](cli.md#run) where to run
commands when you do not give `--on`. Yard reads only the `[runs]` table; other
tables are left for other tools.

```toml
[runs]
default = "box-eu"     # a machine's name, or local, remote_box, own_machine
fallback = "local"     # when the machine cannot be reached: local, or none to fail
max_minutes = 30       # stop a run after this long (at most 120)

[runs.tests]
on = "remote_box"      # where `yard run --tests` goes
```

| Key | What it means |
| --- | --- |
| `default` | Where `yard run` sends a command. `local` runs it here. `remote_box` picks an online box of the organization. `own_machine` runs it on your own computer. Any other value is a machine's name. |
| `fallback` | What happens when the machine is offline, or a box does not wake within 5 minutes. `local` (the default) runs it here; `none` fails. |
| `max_minutes` | How long a run may take before it is stopped with `Over run-minutes`. |
| `tests.on` | Where `yard run --tests` goes, in place of `default`. |

A key Yard does not know, or a value of the wrong type, is an error: `yard run`
says which key and stops, rather than running somewhere you did not mean.
`--on`, `--fallback` and `--max-minutes` override the file.
