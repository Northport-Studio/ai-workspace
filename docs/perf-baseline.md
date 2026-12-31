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

| Metric | Baseline (before cleanup)<br>2026-12-08 `4a25e040e` | Before Phase 8, quiet box<br>2026-12-08 `860d2ef4b` | After Phase 8<br>2026-12-08 `88395ad96` | Lazy editor, PGlite image<br>2026-12-08 `0d5e422d4` |
| --- | ---: | ---: | ---: | ---: |
| Client JS, total (KB) | 21407 | 21318 | 21350 | 21353 |
| Workspace route, first JS (KB) | n/a | 3535 | 3112 | 3112 |
| API boot (ms) | 2553 | 2878 | 2696 | 762 |
| API idle RSS (MB) | 503.6 | 511.1 | 502.5 | 382.4 |
| Runner idle RSS (MB) | 127.8 | 126.2 | 125.9 |  |
| Runner idle CPU (% of one core) | 0.7 | 0.6 | 0.7 |  |
| `bun test` api (s) | 385.8 | 409.4 | 41.5 |  |
| `bun test` web (s) | 11.7 | 11.8 | 11.9 |  |
| `bun test` runner (s) | > 600 s | > 600 s | > 600 s |  |
| `bun test` shared (s) | 1.2 | 1 | 1 |  |
| `bun test` monitors (s) | 0.1 | 0.2 | 0.1 |  |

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
 },
 {
  "label": "Before Phase 8, quiet box",
  "date": "2026-12-08",
  "commit": "860d2ef4b",
  "metrics": {
   "web_js_total_kb": 21318,
   "web_workspace_first_kb": 3535,
   "api_boot_ms": 2878,
   "api_idle_rss_mb": 511.1,
   "runner_idle_rss_mb": 126.2,
   "runner_idle_cpu_pct": 0.6,
   "test_api_s": 409.4,
   "test_web_s": 11.8,
   "test_runner_s": null,
   "test_shared_s": 1,
   "test_monitors_s": 0.2
  }
 },
 {
  "label": "After Phase 8",
  "date": "2026-12-08",
  "commit": "88395ad96",
  "metrics": {
   "web_js_total_kb": 21350,
   "web_workspace_first_kb": 3112,
   "api_boot_ms": 2696,
   "api_idle_rss_mb": 502.5,
   "runner_idle_rss_mb": 125.9,
   "runner_idle_cpu_pct": 0.7,
   "test_api_s": 41.5,
   "test_web_s": 11.9,
   "test_runner_s": null,
   "test_shared_s": 1,
   "test_monitors_s": 0.1
  }
 },
 {
  "label": "Lazy editor, PGlite image",
  "date": "2026-12-08",
  "commit": "0d5e422d4",
  "metrics": {
   "web_js_total_kb": 21353,
   "web_workspace_first_kb": 3112,
   "api_boot_ms": 762,
   "api_idle_rss_mb": 382.4
  }
 }
]
-->

## Phase 8, item by item

Written by hand; `bun run perf --record` keeps this part. "Before" is `860d2ef4b` (the quiet run above), "after"
is `88395ad96`.

| Item | Measured by | Before | After |
| --- | --- | ---: | ---: |
| Windowed chat feed | Message nodes in the DOM for a chat of 2,000 messages, all pages loaded (measured by the old `chat-long` journey, since removed; before: the feed drew every loaded message) | 2000 | ≤ 100 |
| One shared clock, socket events instead of polling | Web timers under 10 s that run on an open, idle workspace (`setInterval`/poll audit of `apps/web/src`) | ≥ 1 (the socket-health clock, every 1 s; the resources meter's 5 s poll while it shows) | 0 |
| | Timer and poll sites in `apps/web/src` | 45 | 31 |
| Lazy editor (not done: Yjs is imported by core workspace state) | Workspace route, first JS (KB) | 3535 | 3112 |
| One leader-elected scheduler, batched queries | API boot (ms) / API idle RSS (MB) | 2878 / 511.1 | 2696 / 502.5 |
| Docker Engine API in the runner | `docker` processes per box command and per stats read | 1 | 0 (falls back to the CLI without a socket) |
| | Runner idle RSS (MB) / CPU (% of one core), process driver | 126.2 / 0.6 | 125.9 / 0.7 |
| Tests (Phase 6, for reference) | `bun run test` in `apps/api` (s) | 409.4 | 41.5 |

The Docker row was not measured: this box has the `docker` CLI but no daemon, so the runner idle numbers are for the
process driver, which the Engine API does not touch. The boot and memory changes are a few percent, less than
the gap between the first two runs (2553 and 2878 ms boot), whose API code barely differed; read them as "no worse",
not as a speed-up.

## After Phase 8: lazy editor and a migrated PGlite image

Written by hand. "Before" is `88395ad96`, "after" is `0d5e422d4` (the last column above).

| Item | Measured by | Before | After |
| --- | --- | ---: | ---: |
| Rich editor loaded on first use (`apps/web/src/lib/editor/load.svelte.ts`) | Static importers of the RichEditor chunk in a sourcemap build | 3 route nodes | 0 |
| | Workspace route, first JS (KB): unchanged, because the shared doc model (`packages/shared/src/doc/schema.ts`) builds its schema from Tiptap, which keeps `@tiptap/core` and `prosemirror-view` there | 3112 | 3112 |
| In-memory PGlite loads a migrated image, 16 MB shared buffers (`apps/api/src/db/pglite-image.ts`) | API boot (ms), `bun run perf --only api`, 4 runs | 2696 | 671 – 807 |
| | API idle RSS (MB), same runs | 502.5 | 361 – 382 |
| | `cd apps/api && bun test` (plain, serial) / `bun run test` (s) | 177 / 45 | 157 / 37 |
