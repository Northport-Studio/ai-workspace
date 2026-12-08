# Performance baseline

Written by `bun run perf --record "<label>"` ([scripts/perf.ts](../scripts/perf.ts)); do not edit the table by hand.
Every speed-up compares against the first column. Numbers are from the box the run names; compare runs on the same
machine only.

- **Client JS**: everything under `_app` after `bun run build:web`; the workspace route's first JS is the
  `[org]` layout node with its static imports.
- **API boot**: `bootApi` with PGlite in memory, migrations included; RSS after 5 s idle.
- **Runner idle**: `yard start` in its own process (process driver, default timings), connected to an API and
  idle for the window: its RSS at the end and the CPU it used over the window.
- **Tests**: wall time of `bun run test` in each app; `> 600 s` means it was stopped there.

| Metric | Baseline (before cleanup)<br>2026-12-08 `4a25e040e` |
| --- | ---: |
| Client JS, total (KB) | 21407 |
| Workspace route, first JS (KB) | n/a |
| API boot (ms) | 2553 |
| API idle RSS (MB) | 503.6 |
| Runner idle RSS (MB) | 127.8 |
| Runner idle CPU (% of one core) | 0.7 |
| `bun test` api (s) | 385.8 |
| `bun test` web (s) | 11.7 |
| `bun test` runner (s) | > 600 s |
| `bun test` shared (s) | 1.2 |
| `bun test` monitors (s) | 0.1 |

<!-- perf-runs
[
 {
  "label": "Baseline (before cleanup)",
  "date": "2026-12-08",
  "commit": "4a25e040e",
  "metrics": {
   "web_js_total_kb": 21407,
   "web_workspace_first_kb": null,
   "api_boot_ms": 2553,
   "api_idle_rss_mb": 503.6,
   "runner_idle_rss_mb": 127.8,
   "runner_idle_cpu_pct": 0.7,
   "test_api_s": 385.8,
   "test_web_s": 11.7,
   "test_runner_s": null,
   "test_shared_s": 1.2,
   "test_monitors_s": 0.1
  }
 }
]
-->
