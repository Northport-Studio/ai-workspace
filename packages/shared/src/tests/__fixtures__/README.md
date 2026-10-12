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
| `vitest-junit.txt` | `vitest run --reporter=junit` (Vitest 3.2.7): nested describes, a title with ` > ` and entities, a skipped test | 1 |
| `vitest-junit-pass.txt` | the same, `-t adds` (one passing, the rest skipped) | 0 |
| `vitest-junit-load-error.txt` | a spec file with a missing import beside a failing one | 1 |

## Live progress (`progress/`)

What `../progress.ts` reads while a run is going. Each was captured from the real tool over the same small suite (two
files, eight to ten tests, two failing, one skipped) with `CI=1 NO_COLOR=1` and stdout not a terminal, as a run through
`yard run` sees it. Paths of the machine they were made on read `/home/dev/app`. A `.cut.txt` file is the same output
cut off part way, as a run in progress looks.

| File | Command |
| --- | --- |
| `bun-test.txt`, `bun-test.cut.txt` | `bun test` (1.4.3) |
| `bun-test-quiet.txt` | the same with `CLAUDECODE=1`: bun prints only failures for an agent CLI |
| `playwright-list.txt`, `playwright-list.cut.txt` | `playwright test --reporter=list` (1.63), two workers |
| `playwright-line.txt`, `playwright-dot.txt` | the same with `--reporter=line` and `--reporter=dot` (the default under `CI`) |
| `vitest-default.txt`, `vitest-default.cut.txt` | `vitest run` (5.0.3) |
| `vitest-verbose.txt` | `vitest run --reporter=verbose` |
| `vitest-agent.txt` | `vitest run` with `CLAUDECODE=1`: only failing files are listed |
| `jest-default.txt` | `jest` (30.5.2) |
| `jest-verbose.txt`, `jest-verbose.cut.txt` | `jest --verbose` |
| `jest-agent.txt` | `jest` with `CLAUDECODE=1`: passing files are left out |
| `pytest-default.txt`, `pytest-default.cut.txt` | `pytest` (9.1.1); the cut one ends inside a line of marks |
| `pytest-verbose.txt`, `pytest-verbose.cut.txt` | `pytest -v` |
| `pytest-quiet.txt` | `pytest -q` |
| `go-default.txt` | `go test ./...` (go 1.23.4), two packages |
| `go-verbose.txt`, `go-verbose.cut.txt` | `go test -count=1 -v ./...` |
| `go-json.txt` | `go test -count=1 -json ./...` |
| `cypress-default.txt`, `cypress-default.cut.txt` | `cypress run` (16.1.1, Electron) |
| `tap-node.txt`, `tap-node.cut.txt` | `node --test --test-reporter=tap` (Node 22) |
