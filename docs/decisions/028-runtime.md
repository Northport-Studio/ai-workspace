# 28. Stay on Bun and TypeScript; no rewrite in Go or Rust

**Decision.** The API, the runner and the web app stay TypeScript on Bun (Svelte for the web app). Nothing is
rewritten in Go or Rust now. One piece is named as the candidate if that changes: a small long-lived agent inside
each box, replacing what the runner still starts per call.

## What the numbers say

All from [perf-baseline.md](../perf-baseline.md), `bun run perf` on the same box, before Phase 8 (`860d2ef4b`) and
after it (`88395ad96`):

| | Before | After |
| --- | ---: | ---: |
| API boot, PGlite in memory, migrations included (ms) | 2878 | 2696 |
| API idle RSS (MB) | 511.1 | 502.5 |
| Runner idle RSS (MB) | 126.2 | 125.9 |
| Runner idle CPU (% of one core) | 0.6 | 0.7 |
| Workspace route, first JS (KB) | 3535 | 3112 |
| Web timers under 10 s on an idle workspace | ≥ 1 | 0 |
| Chat of 2,000 messages, message nodes in the DOM | 2000 | ≤ 100 |
| `docker` processes per box command or stats read | 1 | 0 |

- **The API** waits: on Postgres, on runners, on agents. Its boot and idle memory are dominated by PGlite running
  in process (tests and development only; production uses a real Postgres) and by migrations. A faster language
  would not shorten a wait on the database or a runner.
- **The runner** idles at about 126 MB and under 1% of one core. Its real cost was a `docker` process for every
  command in a box and every stats read; the Engine API over the unix socket (Phase 8) took those away without a
  new language.
- **The web app**'s cost was in the DOM and in timers: a feed that drew every message, clocks ticking every second.
  Windowing the feed and one shared clock fixed those. The next step there is loading the editor lazily (the
  roadmap), which is about how modules import each other, not about the language.

## When to look again

Rewrite one piece only if, after the Phase 8 work, `bun run perf` on a 2-CPU, 4 GB machine shows the runner's
process spawning or memory as what limits how many boxes it can serve. Then the piece is a small agent that lives in
each box and runs the commands the runner now asks for through `docker exec` or the Engine API: a static binary
(Go or Rust) with no runtime to install in every image. The rest stays as it is.

This was measured on the development box, not on a 2-CPU, 4 GB machine; that run is the first thing to do before
reopening the question.
