# Agents, chat and projects

How an AI agent gets to work on a workspace, and what keeps that safe.

## The rule

An agent is a command-line program (Claude Code, Codex, Cursor) that runs
**inside a box on a runner**: the workspace's box for the workspace chat, a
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
   returns them. The API seals the bundle (AES-256-GCM, master key) in the
   `secret` table. The sandbox is deleted.

The timings of the Claude driver (`apps/runner/src/agent/login/claude.ts`)
were tuned against the real CLI and should not be changed casually: 600 ms
output polling, 12 s to decide "already signed in", 15 s to find the URL,
blind Enter at 15 s and 18 s after the code, `/exit` at 23 s, kill at 90 s.

For each turn the sealed bundle is sent to the runner, unpacked into the
box's run directory (`/run/yard/creds/<turn>`), and removed when the turn
ends. If the CLI refreshed its tokens during the turn, the new files come
back and replace the stored bundle. Transcripts, caches and logs that CLIs
keep next to their credentials are never part of the bundle.

If the provider rejects the account, the account is marked expired and the
chat shows a "sign in again" prompt.

## A turn

```
browser ──POST /v1/chats/{id}/messages──▶ API ──agent.turn stream──▶ runner ──exec──▶ CLI in the box
        ◀── chat.delta / chat.message ───     ◀──── AgentEvent ─────        ◀─ stdout ─
```

- Every message is **queued**. A chat runs one turn at a time; what is sent
  meanwhile waits and can be taken back. A runner runs at most
  `RUNNER_AGENT_CONCURRENCY` turns at once and reports the queue position.
- The runner turns each CLI's own output format into the same `AgentEvent`s
  (`packages/shared/src/contract/agent-events.ts`): text, tool steps, the
  to-do list, errors. Adapters live in `apps/runner/src/agent/adapters/`,
  with captured output in `__fixtures__/`.
- The API relays text and tool steps to everyone on the workspace channel as
  they arrive, and stores the finished reply. Anything that looks like a
  credential is removed before it is stored (`apps/api/src/lib/redact.ts`).
- **Stop** sends SIGTERM to the CLI and SIGKILL two seconds later.
- Each turn is self-contained: the prompt carries the recent conversation.
  A chat can therefore continue with another person's account, another
  agent, or on another runner.

### What the prompt contains

Built in `apps/api/src/lib/chat/prompt.ts`:

- where the agent is (the layout of `~` or of `~/<container>`), which
  repositories are there and which of them it may change;
- rules: never touch `~/repos`, no attribution trailers, do not push or
  open pull requests, never print secrets;
- how to take screenshots of its own work (`yard-shot`);
- the selected blocks (with note text inlined) or, with nothing selected,
  a listing of the whole canvas; repository highlights as "pay particular
  attention to";
- the question contract below;
- the recent conversation, quoted, and the new message.

### Questions

When an agent cannot continue without a person, it ends its reply with:

````
```json chat-questions
[{ "id": "q1", "question": "Which table?", "type": "choice", "options": ["users", "accounts"] }]
```
````

The chat renders this as a form. The chat (and the project) becomes
"awaiting input", and the person who started the work is notified. The
answer is an ordinary message.

## Projects

A project is one task: a directory `~/<slug>` in the workspace home, its
own box, and a worktree per chosen repository on the branch `ctr/<slug>`.
Code, routes and the API call it a `container`.

| Status | Shown as | What is happening |
| --- | --- | --- |
| `creating` | Writing spec | The runner builds the project; the agent drafts `spec.md` |
| `draft` | Draft | People and the agent refine the spec |
| `ready` | Working | The agent implements the spec |
| `done` | Done | Review, push, pull requests |

`agent_state` (`idle`, `running`, `awaiting_input`, `error`) says what the
agent is doing within a status. The only status changes that exist are
`creating → draft`, `draft → ready`, `ready → draft` (Stop), `ready → done`
and `done → ready | draft`; anything else is refused
(`apps/api/src/lib/containers.ts`).

- **Create spec** copies the selected blocks into the project's own canvas
  (each remembers the workspace block it came from), adds worktrees
  (`new worktree` or `read-only` per repository), places a project block
  on the workspace canvas, and starts a `spec-draft` turn. The bar is on a
  project's own canvas too: blocks linked from the workspace go by their
  workspace id, blocks made in that project are copied to the workspace
  canvas first (`sync-back`, same id), and the new project links them.
- The conversation goes on the canvas when someone asks for it: **Add chat
  log to canvas** in the chat's header, the project's menu or its sidebar
  row (`POST /v1/containers/{id}/chat-log-block`, once per project).
- Edits on a project's canvas stay local until **Sync to workspace**.
- **Start working** runs an `implement` turn. The agent's to-do list is its
  plan; ticked checklist items in `spec.md` are the acceptance criteria
  progress. Commits are authored as the person who pressed Start.
- **Done**: the bar under the spec always names the next step
  (`apps/web/src/lib/container/done-bar.ts`). With commits: Push, Open PRs
  and Merge, which act with the GitHub token of the person who presses
  them; a step that cannot be taken yet says why. Without a repository, or
  with nothing committed, it says so and offers **Take files into the
  workspace…** (`fs/transfer` into `~/uploads/<project>`).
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

Listed with commands in [todo.md](todo.md): signing in to real Claude,
Codex and Cursor accounts, and one real turn with each.
