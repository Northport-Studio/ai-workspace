# Agents, chat and projects

How an AI agent gets to work on a workspace, and what keeps that safe.

## The rule

An agent is a command-line program (Claude Code, Codex, Cursor) that runs
**inside a box on a runner**: the workspace's box for a chat beside a doc, sheet or goal, a
project's box for that task. It never runs on the API and never on
the runner host. The API builds a prompt, the runner starts the CLI in the
box, and its output is streamed back.

## Agent accounts

Each person signs in to their own agent accounts (Account → Agents). A turn
always runs with the account of the person who sent the message.

Signing in runs the CLI's own login in a throwaway sandbox on a runner:

1. The browser asks the API to start (`POST /v1/agent-accounts/{id}/login`).
   The API picks an online runner the person can reach and opens an
   `agent.login` stream to it.
2. The runner starts the CLI's login under a pseudo-terminal, answers its
   setup prompts, and extracts the authorisation URL from the output. The
   browser shows the URL.
3. The person opens it, authorises, and pastes the code they are shown. The
   API relays the code; the runner types it in. (Codex uses a device code
   instead: there is nothing to paste.)
4. When the CLI writes its credential files, the runner packs them and
   seals them to the vault of each of the person's organizations (decision 22)
   and returns only the envelopes, which the API keeps in `sealed_secret` and
   cannot open. The sandbox is deleted.

During a sign-in, `POST /v1/agent-accounts/{id}/login/terminal` (the
caller's own running attempt only) gives a terminal on the login's PTY,
registered as `login-<loginId>` in `PtyRegistry`. The first keystroke from
the person switches the driver to manual: wizard answers and blind Enters
stop, while URL detection and the credentials check go on, so a successful
sign-in is saved as before.

The timings of the Claude driver (`apps/runner/src/agent/login/claude.ts`)
were tuned against the real CLI and should not be changed casually: 600 ms
output polling, 12 s to decide "already signed in", 15 s to find the URL,
blind Enter at 15 s and 18 s after the code, `/exit` at 23 s, kill at 90 s.

A sign-in survives a dropped link (the laptop slept, the network blinked,
the runner reconnected). The runner keeps the CLI waiting for its code for
5 minutes after the stream went away (`LoginManager.detach`); the API waits
up to 4 minutes for the runner to come back and opens a new stream with
`resume: true` on the same `loginId`. The runner repeats the URL and
whatever happened while nobody listened (a finished sign-in hands over its
credentials then). A code pasted while the runner is away, or sent just
before the link dropped, is typed in after the reattach; the runner ignores
a code it already has. A runner that restarted says so ("Start again").

For each turn the sealed bundle is sent to the runner, unpacked into the
box's run directory (`/run/yard/creds/<turn>`), and removed when the turn
ends. Transcripts, caches and logs that CLIs keep next to their credentials
are never part of the bundle. Nothing about an agent account is kept on the
runner between turns, so two runner processes cannot hold different keys.

Refreshed tokens must never be lost: many providers' refresh tokens work
once, so a bundle that does not come back leaves the API with a spent token
and the next turn finds the account signed out. Therefore:

- While a turn runs the runner looks at the credential directory every 2 s
  (`lstat` only) and, when it changed, packs it and hands it to the API with
  the acknowledged call `agent.credentials { accountId, turnId, from, bundle }`
  — at once, not only when the turn ends, and always before the turn reports
  `done`. If the link is down it waits in memory (`CredentialReturns`, up to
  an hour) and goes out when the link is back; the turn's stream carries it
  too (`credentials` event), for APIs without the call.
- The API stores a returned bundle only if it still holds the bundle the
  turn started from (`from` is its SHA-256): an older turn cannot overwrite
  a newer refresh. Writes per account are serialised.
- A turn that starts while another turn of the same account is in its first
  8 s waits for that one's refresh (or the 8 s), then takes the latest
  bundle, so two CLIs do not spend the same refresh token.

An account is marked expired only when the provider refused it: the CLI's
own sign-in error (not an empty balance or a usage limit), and only if the
stored bundle is still the one that turn ran with — otherwise another turn
refreshed the tokens meanwhile and the account is fine. A link drop, a
runner going offline or a sealed bundle this server cannot read (its master
key changed) never marks it; the last one is refused with a message that
says so, and works again once the right key is back. The account in use for
an agent that is signed out gives way to one of the same agent that is
signed in, and a fresh sign-in becomes the one in use unless another
signed-in account already is. The chat then shows a "sign in again" prompt.

### Pinning an account to a workspace

Accounts belong to a person, never to an organization; the organization and
the workspace only choose a default model. A person can pin one of their
accounts to a workspace ("Your account here" in workspace settings, stored in
`agent_account_workspace`, at most one per agent per workspace). A pinned
account runs only in the workspaces it is pinned to and is never the one in
use elsewhere. In its workspace it is what that agent's turns run with; when
it is signed out the turn is refused with a "sign in again" message instead
of falling back to another account, so usage never lands on the wrong one.
Everywhere else the unpinned account in use runs, as before.

## A turn

```
browser ──POST /v1/chats/{id}/messages──▶ API ──agent.turn stream──▶ runner ──exec──▶ CLI in the box
        ◀── chat.delta / chat.message ───     ◀──── AgentEvent ─────        ◀─ stdout ─
```

- Every message is **queued**. A chat runs one turn at a time; what is sent
  meanwhile waits and can be taken back. A runner runs a limited number of
  turns at once and reports the queue position ("Queued · position 1 on the
  runner" in the chat). The limit is **Agents at once** in the runner's
  settings (Runners → Settings; Admin → Runners for official ones), saved in
  `runner.agent_concurrency` and sent to the runner (`runner.setConcurrency`,
  and with every turn); unset, it is the machine's
  `RUNNER_AGENT_CONCURRENCY` (4). Next to the queued line, **Start now**
  (`POST /v1/chats/{id}/start-now`) runs the waiting turn over the limit, and
  **Change limit** opens the setting for whoever may change it. On an
  official runner, shared by every organization, both are for instance
  admins only.
- The runner also holds new turns while its **machine is overloaded** (the
  load gate, see [runner.md](runner.md#load-gate)). A turn queued for load
  says so in the chat: a system line ("The runner is under heavy load (CPU
  94%). Your message is queued (position 3) and will start automatically.")
  that the API rewrites in place as the turn moves up (`ChatEngine.update`
  publishes `chat.message` again with the same id) and once more when it
  starts. The queued line and the composer show a **Runner busy** badge.
  Start now still works, but only after a warning that it adds to the load
  (`?confirmLoad=true`; without it the API answers 409 `runner_overloaded`).
- Queue order on the runner: chat turns first, then project spec and
  implement turns; within each, the workspace with the fewest turns running
  (the one that started least recently on a tie), then arrival. Turns start
  one at a time with a short settle delay, and a waiting turn has no box:
  its box starts when it leaves the queue. Hundreds of projects can be
  started at once; they run a few at a time.
- **Out of AI usage.** Adapters tell a usage limit apart from other errors
  (`isUsageLimit`: "usage limit reached", "You've hit your limit", an API
  key out of credit), with the reset time when the CLI gives one. The turn
  then does not end in an error: its message goes back into the chat's queue
  **held** for that agent account (`chat_queue.held_by`, `agent_usage_limit`),
  the chat says so, and the account's other turns wait too, including ones
  already waiting on a runner. Other accounts keep running. At the reset
  time they go back into the queue by themselves; without one, **Resume** in
  the chat (`POST /v1/chats/{id}/resume-usage`) does it.
- **Retry.** A chat whose last turn failed has **Retry**
  (`POST /v1/chats/{id}/retry`): the same message goes again, through the
  queue, and the agent carries on from the conversation so far. **Retry all
  failed** in a runner's queue view (or a workspace's, for its own) queues
  every failed chat and every project that failed while being created.
- The runner turns each CLI's own output format into the same `AgentEvent`s
  (`packages/shared/src/contract/agent-events.ts`): text, tool steps, the
  to-do list, errors. Adapters live in `apps/runner/src/agent/adapters/`,
  with captured output in `__fixtures__/`.
- The API relays text and tool steps to everyone on the workspace channel as
  they arrive, and stores the finished reply. Anything that looks like a
  credential is removed before it is stored (`apps/api/src/lib/redact.ts`).
- **Stop** sends SIGTERM to the CLI and SIGKILL two seconds later.
- Each turn's prompt carries the recent conversation, so a turn works even
  when its CLI session is gone (another runner, a wiped box, another agent).
  On top of that the chat resumes its CLI session (below).
- **Only the chat's owner writes in it.** A message from anyone else is
  refused with 409 `not_your_chat` (messages from another project's agent
  and Yard's own queued items are not). `POST /v1/chats/{id}/continue`
  summarizes the chat with `askOnce` on the caller's account
  (`COMPACT_PROMPT` in `@yard/shared`), makes a chat of the caller's own with
  `fork` (so `forkedFrom` links back) and posts the summary as its first
  message. Codex/Cursor-only callers get `agent_unsupported`; the web then
  offers the plain fork.

### CLI sessions kept per chat

The CLI's transcripts (Claude `projects/`, Codex `sessions/`) are not part
of the credential bundle and the credential directory is deleted after each
turn. For a chat turn the runner links those folders, inside the box as the
workspace user, to `~/.yard/agent-sessions/<chatId>/<provider>/`
(`TurnCredentials.linkSessions`), so they outlive the turn. The API keeps the
CLI's session id in `chat.cli_session` (`{ provider, accountId, sessionId }`)
and sends it as `resume` when the next turn runs on the same agent and
account; switching either starts a fresh session. When the CLI says the
session is not found, the runner retries once without `resume`
(`__fixtures__/claude-resume-missing.*`, `codex-resume-missing.*`). Runners
from 0.35.0 keep sessions; older ones are never sent `resume`.

### The agent in a terminal

**Turns run in the session.** On runners from 0.36.0, a queued message of
the chat's owner in their own chat (`mode: chat`, not a block's or an
investigation's chat, not Yard's resume or another project's or chat's
message) runs in the chat's terminal session (`ChatEngine.startTurn`) while
one lives (someone chose Open in terminal). On an agent
`CHAT_TERMINAL_AGENTS` names (none by default) the session is also started
for it when none lives (status `terminal`, `live.terminal.busy` from the
start). Without one, turns run headless. A terminal session's transcript
only has whole entries; for Claude Code the reply text streams from the
TUI's screen instead (below), Codex's arrives a block at a time.
In a live session the built prompt is typed in, without the
history, once its CLI has finished answering (`busy` false after
`turn_end`; `drain` waits for it). Another agent, account or model ends the
session and the message starts the next one; any other queued item ends the
session first and runs headless. `POST /v1/chats/{id}/cancel` on such a
session sends `interrupt` (Esc) and the session goes on (`ChatEngine.stop`);
`cancel` (workspace pause, close) still ends it. An idle session is not
"running" for `isRunning`/`busy` (merges, pushes, starting work), and
closing or clearing the chat ends it. The runner types messages only once
the CLI is up (output quiet for 700 ms), matches the prompt the transcript
records by whitespace-free text or, for a long one, its first 300
characters (Claude Code's `<pasted_content id="…">` wrapper around a paste
is taken off first, `unwrapPastes`, from 0.36.1), and on each attach changes the PTY's size by a row and back so
the TUI repaints for the viewer.

`POST /v1/chats/{id}/terminal` (owner only, refused for API keys) opens the
chat's agent as its interactive CLI (`adapter.interactiveArgv`: `claude
--resume <id>`, `codex resume <id>`; Cursor has none) on a `PtySession` in
the box, over the `agent.terminal` stream:

- `AgentTerminal` (`apps/runner/src/agent/terminal.ts`) shares a turn's
  setup: credentials and `linkSessions`, the 2 s credential watch, the env
  and process tags, and a slot in the runner's queue. It runs without
  `CI`/`NO_COLOR`; first-run screens are pre-answered in the CLI's settings.
- The PTY is registered in `PtyRegistry` under the terminal id, so the
  browser attaches through the usual `pty.open` (or a direct ticket); the
  API lists it as a `TerminalRecord` of kind `agent`, shared, where only the
  owner's input reaches it.
- The runner follows the session's transcript inside the box (a small
  follower started through `driver.exec`, which also follows the new file a
  Claude `/clear` starts) and turns entries into `AgentEvent`s with
  `adapter.transcript`: `terminal_input` for a typed prompt, text, tools,
  todos, subagents, and `turn_end`. Parsers are tested against transcripts of
  the real CLIs in `__fixtures__/`.
- The reply text before the transcript has it (`ScreenReply`,
  `apps/runner/src/agent/screen.ts`, from runners after 0.36.1): the PTY's
  output also goes through a headless terminal (`@xterm/headless`) of the
  session's size. From a prompt in the transcript (`terminal_input`) to
  `turn_end`, the screen is read at most every 150 ms and
  `adapter.screenReply` (Claude Code's and the scripted agent's,
  `claudeScreenReply`) finds the block being written: the last white `●`
  below the latest `❯` prompt and above the input box's rules, down to the
  spinner, a tool row or a `⎿` row (and the tool row above it, whose gray
  `●` blinks). Settled rows (all but the last, which may still grow) go out
  as `text.delta`, one row per line; when the `●` scrolled off, the visible
  rows continue the sent ones where they overlap. A sent row never changes:
  when the screen disagrees (another width), nothing more of that block is
  sent. The transcript's `message` closes the block; a block whose head row
  or text was closed is never streamed again (a repaint, a resumed
  session's history). The parser is tested against the real TUI's output
  (`__fixtures__/claude-tui-*.jsonl`, recorded against a stand-in for the
  Messages API with no account). In the API, a finished block that differs
  from what was streamed for it (the screen shows rendered, wrapped
  Markdown) replaces it: `turn.text` is rewritten and a `rewrite` chat
  delta carries the whole reply so far, so the kept text is the
  transcript's and nothing is doubled.
- The chat's status is `terminal` while it lives. `terminal_input` posts the
  owner's message with `meta.via: "terminal"`; `turn_end` posts the reply. A
  chat message is written into the PTY as a bracketed paste plus Enter
  (`user_message`), not queued. Steer, retry and model switches are off.
- The CLI exiting, `DELETE /v1/chats/{id}/terminal`, or 10 minutes with
  nobody attached and no new transcript entries ends it: credentials are
  returned, the chat says so and goes `idle`, and the next turn (or the next
  terminal) resumes the same session. A live session is reattached after an
  API restart.
- **Opened while a headless turn runs** (or is about to), nothing is
  stopped: the request is kept (`ChatEngine.terminalAfter`, with the owner,
  the resolved agent and the size; checked like any open first), the answer
  is `{ terminalId: null, pending: true }`, and the chat state and its
  `chat.status` events carry `terminalPending` until it opens. The turn runs
  to its end and posts its reply as any turn does; then `drain` opens the
  session (`openAfterTurn`) before the next queued message, resuming the CLI
  session the turn just recorded (`chat.cli_session`), so the terminal
  carries on the same conversation and its transcript follower starts after
  the turn's entries: nothing is posted twice. Messages sent meanwhile are
  typed into the session once it is up. Stop on the turn ends it early and
  the terminal opens at once; `DELETE /v1/chats/{id}/terminal` takes the
  request back. When it cannot open (the project closed, the account signed
  out), the chat says why and the queue runs headless. The request lives in
  the API's memory: after an API restart it is gone and the person opens the
  terminal again. Handing over mid-turn (interrupting the headless CLI and
  typing "continue" into a resumed TUI) was not chosen: an interrupted
  Claude Code or Codex turn can leave a tool call without its result, and
  the half-written reply would be posted twice or lost.

### What the prompt contains

Built in `apps/api/src/lib/chat/prompt.ts`:

- where the agent is (the layout of `~` or of `~/<container>`), which
  repositories are there and which of them it may change;
- in a workspace turn, only the repositories in scope in full under
  `repos/` (`repoScope()`: those `BuiltContext.repos` gives, from the
  repository blocks and code excerpts in the context, plus an
  investigation's and the "Draft monitors" dialog's), the other mounted ones
  by name only, and the `REPO_SCOPE` rule: work only with the ones in scope
  (and one the message names), never open or quote another, and ask with a
  `chat-questions` block before reading one. It is an instruction, not a
  file-system boundary;
- rules: never touch `~/repos`, no attribution trailers, do not push or
  open pull requests, never print secrets, and how to change files: the
  agent's edit tool for one or two edits, `yard edit`
  (`docker/box/yard-edit.ts`) for more in one call, its write tool for a
  new file or a full rewrite, `yard edit --all` or `ast-grep` for renames,
  and no throwaway scripts in any language. Every agent gets the rule and
  `yard edit`. Only Claude Code also has a guard: a `PreToolUse` hook on
  Bash (`docker/box/yard-edit-guard.ts`, merged into its `settings.json` by
  `CLAUDE_FIRST_RUN` before every turn and terminal session) denies a
  command that runs Python which rewrites files, and points to `yard edit`.
  Codex, Cursor and other agents get the prompt rule only;
- how to take screenshots of its own work (`yard-shot`);
- in a workspace and in a project, how to put a repository file on the
  canvas as a linked code block (`yard-canvas extract`) instead of copying it
  into a note, and how to lay out what it adds: `yard-canvas size`,
  `yard-canvas group` (one titled group per topic), `yard-canvas move`,
  `yard-canvas connect` (a connector with a label), `yard-canvas layout`
  (grid, column, radial or a tree from connectors or groups),
  `yard-canvas tree` (a tree block from a Markdown outline),
  `yard-canvas monitor` (a flow, cron monitor, insight board or environment
  as a live block), `yard-canvas spec` (a spec block from a Markdown file,
  joined to the blocks it is about), `yard-canvas prototype` (a prototype
  block from the manifest of a folder under `prototypes/`) and `yard-canvas list`;
- the selected blocks (with note text inlined) or, with nothing selected,
  none (every block, when the sender's account reads the whole workspace);
  repository highlights as "pay particular attention to".
  A workspace message takes its context from the sheet that was open
  (`sheetId` on `POST /v1/chats/{id}/messages`): its selected blocks, its notes'
  paths under `sheets/<id>/`, and the sheet named in the prompt. A mirror on
  it is listed as its source block, read from the source's sheet, and only
  when the sender may open that sheet; otherwise it is left out;
- the question contract below;
- the recent conversation, quoted, and the new message.

### Questions

When an agent cannot continue without a person, it ends its reply with:

````
```json chat-questions
[{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["users", "accounts"] }]
```
````

An option can be an object that carries a picture of itself, for choices
between things to look at: `{ "value": "Bold", "image": "uploads/bold.png" }`
(PNG, JPEG, GIF, WebP, SVG) or `{ "value": "Calm", "preview":
"prototypes/home/round-1/calm.html" }` (HTML). The path is a workspace path
in the chat's directory; anything else (a URL, an absolute path outside
`~/workspace/`, `..`) is dropped and the option stays text. The parser
(`packages/shared/src/chat/questions.ts`) keeps the values in `options`
and the pictures in `media` (`{ option, kind, path }`), so an answer is
still the value. The card draws pictures and SVGs as `<img>` from the
file route; an SVG drawn as an image runs no script and fetches nothing.
The API refuses to be framed and serves HTML as a download, so the web app
reads an HTML preview itself (`apps/web/src/lib/chat/option-pictures.svelte.ts`,
256 KB), inlines its relative stylesheets and images, strips scripts,
handlers and links, adds a Content-Security-Policy that loads nothing, and
shows it as the `srcdoc` of an iframe with an empty `sandbox` (no scripts,
no origin).

The chat renders this as a form. The chat (and the project) becomes
"awaiting input", and the person who started the work is notified. The
answer is an ordinary message.

## Projects

A project is one task: a directory `~/<slug>` in the workspace home, its
own box, and a worktree per chosen repository on the branch `ctr/<slug>`.
Code, routes and the API call it a `container`.

| Status | Shown as | What is happening |
| --- | --- | --- |
| `creating` | Writing spec (Setting up, without a spec) | The runner builds the project; the agent drafts `spec.md`, or nothing yet for a project that skips the spec |
| `draft` | Draft | People and the agent refine the spec |
| `ready` | Working | The agent implements the spec |
| `done` | Done | Review, push, pull requests |

`agent_state` (`idle`, `running`, `awaiting_input`, `error`) says what the
agent is doing within a status. The only status changes that exist are
`creating → draft | ready`, `draft → ready`, `ready → draft` (Stop), `ready → done`
and `done → ready | draft`; anything else is refused
(`apps/api/src/lib/containers.ts`).

- **Create spec** copies the selected blocks (mirrors as their source blocks) into the project's own canvas
  (each remembers the workspace block it came from), adds worktrees
  (`new worktree` or `read-only` per repository), places a project block
  on the workspace canvas, and starts a `spec-draft` turn. The bar is on a
  project's own canvas too: blocks linked from the workspace go by their
  workspace id, blocks made in that project are copied to the workspace
  canvas first (`sync-back`, same id), and the new project links them.
  A repository the selected blocks name (a repo or code block) is checked
  out as a worktree too, even when the request left it out or it is still
  cloning; only one whose clone failed is skipped.
- **Repositories later.** A project that exists gets more repositories, or
  a read-only checkout put on its branch in place (what is in it stays),
  from its Git tab (**+ repo**, **Make writable**) or
  `POST /v1/containers/{id}/repos` (`Containers.attachRepos`, runner
  `container.attachRepos`). The rows change only when the runner managed
  it, so the footer, the Git tab and the prompts never name a checkout that
  is not there. Agents do it with `yard worktree add <repo>` in the box
  ([runner.md](runner.md#the-yard-command-inside-a-box)). The project prompt
  tells them to, and never to use `git worktree add` themselves.
- **Checkouts made without Yard are adopted.** Every refresh of a project
  (a turn's end, opening it by id or by name, a git change, and every open
  project when its runner connects) asks the runner which checkouts
  git knows of directly in the project's directory (`container.worktrees`).
  A checkout of a workspace repository in a folder of another name is moved
  to `<slug>/<repo>` when that is free. One at `<slug>/<repo>` with no row
  becomes the project's: a worktree on the branch it is on, or read-only when
  detached. A read-only row whose checkout is now on a branch becomes a
  worktree on that branch. A runner too old to answer is logged once
  (`worktree_scan_unsupported`): update it.
- **Work →** (beside Create spec, or "Start right away" in its
  dialog) makes a project with `flow: "direct"`: it is set up the same way
  but skips the spec. When the worktrees are ready it goes `creating →
  ready` and runs an `implement` turn in the creator's chat, with the
  instructions as their first message; the implement prompt works from the
  instructions while `spec.md` is empty. Stop returns it to draft like any
  other, where a spec can still be written.
- The conversation goes on the canvas when someone asks for it: **Add chat
  log to canvas** in the chat's header, the project's menu or its sidebar
  row (`POST /v1/containers/{id}/chat-log-block`, once per project).
- Edits on a project's canvas stay local until **Sync to workspace**.
- **Work** runs an `implement` turn. Ticked checklist items in `spec.md`
  are the acceptance criteria progress; commits are authored as the person
  who pressed Start.
- **The progress file.** The agent keeps its steps in `.yard/progress.md`
  in the task directory (frontmatter `state`, `current_phase`, `updated`,
  `last_action`; steps `- [ ]`, `[~]`, `[x]`, `[!]` with indented `Note:`
  lines, optionally under `## Phase N: <title>`). The implement prompt tells
  it to read and reconcile the file against `git log` / `git status` first,
  to update it per step, to use phases for bigger work and to commit once
  per phase, staging only that phase's paths; follow-up turns on a working
  or done project add their steps to it. The runner's file poller
  (`pollFiles` in `apps/runner/src/doc/store.ts`) parses it with
  `parseProgressFile` (`packages/shared/src/progress.ts`) and emits
  `container.progress` when it changes; `container.status` returns it too,
  so `refresh()` restores it after a missed event. The API stores it in
  `container.progress` and publishes `container.progress` to the
  workspace. Start and Retry clear `plan` (the CLI's to-do list of one
  turn) but never `progress`. The web counts in one place, `projectPlan()`
  in `apps/web/src/lib/container/progress.ts`: the file's steps first,
  then `plan`, each as done, in progress (`[~]`, several at once) and
  total (`tallySteps`). A project's row, its Progress card, the plan under
  its spec and the working strip all read it; the row falls back to the
  criteria (`containerProgress()`). `current_phase` is parsed but nothing
  is drawn from it.
- **The report.** When the work is done the agent writes
  `.yard/report.md` in the task directory (the `REPORT` section of the
  implement prompt: summary, what changed per repository, screenshots it
  captured into `uploads/`, checks, notes for the reviewer); a follow-up
  turn that changes code updates it. It travels like the progress file:
  `pollFiles` reads it with `readReport` (`packages/shared/src/report.ts`,
  which cuts it at `REPORT_MAX`) and emits `container.report` when it
  changes, and `container.status` returns it for a missed event. The API
  keeps the text in `container.report` with `report_at`, publishes
  `container.report` (`{ containerId, reportAt }`) to the workspace, puts
  `reportAt` on the project and serves the text at
  `GET /v1/containers/{id}/report`. A closed project keeps its report: the
  API ignores what a runner says about a closed project's file. The web
  draws it in `ReportCard.svelte` with the chat's Markdown renderer, so
  nothing in it runs and pictures load only from the project's own
  directory (from `.archived/<slug>/` once it is closed).
- **Done**: the bar under the spec always names the next step
  (`apps/web/src/lib/container/done-bar.ts`). With commits: Push, Open PRs
  and Merge, which act with the GitHub token of the person who presses
  them; a step that cannot be taken yet says why. Without a repository, or
  with nothing committed, it says so and offers **Take files into the
  workspace…** (`fs/transfer` into `~/uploads/<project>`).
- **Merge queue** (`apps/api/src/lib/merge-queue.ts`, `merge_queue_item`):
  Done projects queued from the sidebar's selection, a row menu or the Done
  bar are merged one at a time per workspace, as the person who queued
  them, under `cluster.leader("merge-queue:<ws>")`. Per item: sync the PRs
  (merged by hand → done), push and open PRs, `pullMergeable`; a conflict
  is merged from the base on the runner (`git.updateFromBase`), and what
  git cannot merge is a `chat` turn in the project's first chat with
  `buildConflictPrompt` (two tries; its end is recognised by the queued
  message's id on `TurnEnd.itemId`). With the workspace's
  `mergeQueueWaitForChecks` it waits for `pullChecks` (60 minutes at
  most). Then `mergePrs` and, with `closeAfter`, `close`. A failed item
  stays listed and the queue goes on. It is woken by queuing, turn ends,
  the PR / check webhooks, a backoff timer, a runner coming back, start-up
  and a one-minute sweep. `pause` / `resume` set `workspace.mergeQueuePausedAt`
  (kept across restarts; `run` returns while it is set) and stop the queue's
  own resolving turn without counting the attempt. The runner going away is
  never an item's fault: `failed` waits for it instead of counting errors. A
  merge left half done in a worktree goes to the agent with
  `inProgress: true`. A resolving turn the engine carries on after a dropped
  link is followed by `TurnEnd.resumesTurnId`. After a restart, a chat left
  `awaiting_input` counts as the agent asking a question.
- **Close project** is the normal end: the project leaves the canvas and the
  sidebar, its worktrees go, and its directory moves to `~/.archived/`.
  Nothing is deleted; it is listed under "Closed" in the sidebar, its
  address shows a closed state, and **Reopen** brings it back. Closing
  refuses to drop worktree changes that are not on GitHub unless told to.
- Deleting a project is for good, and refuses to lose unpushed work unless
  told to; a chat log that was put on the canvas stays there.

## Testing without an agent account

`YARD_ENABLE_FAKE_AGENT=1` on the API and `RUNNER_ENABLE_FAKE_AGENT=1` on the
runner (the API refuses to start with it in production) offer a
scripted agent, `docker/box/fake-agent.ts`. It speaks Claude Code's output
format and follows directives in the message (`@@say`, `@@write`, `@@todo`,
`@@ask`, `@@sleep`, `@@fail`, …), or behaves sensibly for a spec draft or an
implementation. Its sign-in accepts the code `letmein`. The test suites and
the screenshot stack use it.

## Not verified against the real services yet

Listed with commands under "Needs a manual check" in the [roadmap](roadmap.md): signing in to real Claude,
Codex and Cursor accounts, and one real turn with each.

## Adding an ACP agent

An agent that speaks the Agent Client Protocol runs through `docker/box/yard-acp.ts` and needs no parser of its own.

1. Add its provider to `AgentProvider` (`packages/shared/src/contract/agent-events.ts`), the one list of them, and its entry to `AGENT_CATALOG` (`contract/agent.ts`): `experimental: true`, and a `keyHint`. An entry with `login: "none"` runs on a key only.
2. Add one `acpAdapter` line in `apps/runner/src/agent/adapters/index.ts`: its command, the variable holding the key, the variable that moves its config directory, and the folders of that directory holding its sessions.
3. Install it in `docker/box/Dockerfile` with a pinned version, and add its registry id and version `ARG` to `scripts/acp-registry.ts`.
4. Add its mark to `packages/shared/ui/resource/agent-logos.ts`, and run `bun run codegen`. Existing workspaces list it off (`Crew.ensureAgents`).
5. For a sign-in, add a driver under `apps/runner/src/agent/login/` with a fixture of the CLI's real output, dispatch to it in `LoginManager.start`, and add what the CLI writes beside its sign-in to `NOT_CREDENTIALS` in `creds.ts`.

Check it with the real CLI before taking `experimental` off:

- `initialize` and `session/new` with an empty home: what sign-in methods it offers, and that `keyMethod` in `yard-acp.ts` picks one a key answers.
- A real turn on a key or a sign-in, with nothing of it left in the workspace home, and no process left after it.
- A second turn resumes the session with the per-turn config directory.
- After a sign-in, the bundle holds the sign-in and nothing else.

`bun run acp:registry` lists what the [public registry](https://agentclientprotocol.com/get-started/registry) has beside what Yard pins. The product itself never reads the registry: an agent runs without approvals beside the workspace's files, and registry entries do not say which key or sign-in an agent needs, so each one is reviewed and added here.
