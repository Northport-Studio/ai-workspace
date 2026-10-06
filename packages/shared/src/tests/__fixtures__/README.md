# Test output fixtures

Real output, captured with bun 1.4.2, Playwright 1.63.0 and TypeScript 5.9.3 on small scratch projects (stdout and
stderr together, as `2>&1`). The scratch home path was replaced with `/work/repo`. `parsers.test.ts` passes each one
with the exit code it ended with.

| File | Command | Exit |
| --- | --- | --- |
| `bun-pass.txt` | `bun test src/ok.test.ts` | 0 |
| `bun-fail.txt` | `bun test src/math.test.ts src/ok.test.ts` (nested describes, a title containing ` > `) | 1 |
| `bun-load-error.txt` | `bun test ./src` with a missing import and a file that throws at load | 1 |
| `bun-timeout.txt` | `bun test ./e2e --timeout 1000`, the form the e2e uses | 1 |
| `bun-filter.txt` | `bun --filter '*' test` over two packages | 1 |
| `bun-truncated.txt` | `bun test` stopped with SIGTERM mid-run | 143 |
| `bun-oom.txt` | `bun test` killed with SIGKILL mid-run, which is how the kernel ends a process at its memory limit | 137 |
| `pw-json.json` | `playwright test --reporter=json`, `retries: 1`: a passing, a failing and a flaky test | 1 |
| `pw-list.txt` | the same with `--reporter=list` | 1 |
| `pw-json-load-error.json`, `pw-list-load-error.txt` | a spec file with a missing import (Playwright runs nothing) | 1 |
| `tsc-plain.txt` | `tsc --noEmit -p .` | 2 |
| `tsc-pretty.txt` | `tsc --noEmit -p . --pretty` (colours kept) | 2 |
| `tsc-filter.txt` | `bun --filter '*' typecheck` over two projects | 2 |
