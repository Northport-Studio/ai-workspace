# Roadmap

What is left to build and to prove, in one place. Finished work is not
listed: it is in the git history and in the docs. When a change finishes
something here, take it out in the same change; when it finds something
new, add it.

## Open work

### Get started (onboarding), the rest

- Storage is no longer a step: the bucket and how long deleted things are kept are set later under Settings, Storage
  & git. Bring it back as an optional step if teams miss it.
- The workspace is made at the Computer step (it needs a computer to live on), not when it is named: leaving before
  then keeps the organization and the picks (in this browser), not a workspace.
- Tools Yard has no mod for yet (Linear, GitLab, Slack, Figma, Stripe, Postgres, Sentry) are treated as custom tools:
  an agent checks each one. Write By Yard mods for them and they move to Set up mods.
- "Download as zip" builds the zip in the browser (stored, up to 2,000 files and 200 MB). A server-side zip route
  would lift the limits and stream.
- Yard's cloud computer is not offered in the Computer step yet; it lists your own computers and the official ones.
- Measure by hand: Yard Desktop on a fresh laptop connects as a computer in under two minutes.

### Connecting machines through the browser (yard connect)

- No browser journey covers `/connect` and the setup wizard's runner step yet (API and CLI are tested in
  `apps/api/src/v1/runner-connect.test.ts` and `apps/runner/src/runner-connect.test.ts`): add one to `e2e/` that starts a
  connection through the API, confirms it in the page and sees the runner online.
- The Register runner dialog still leads with copying a setup token for servers; lead with `yard connect` there too.
- One-time connect keys for headless machines: a machine where nobody can open the link (a CI host, a fleet of
  servers) still needs a runner token from Register runner. Let a person make a short-lived key in Yard that
  `yard connect --key …` (or `YARD_CONNECT_KEY`) exchanges for the same answer the browser gives, once.
- Yard for desktop still runs `yard runner connect --json` (an alias of `yard connect` now): switch it to
  `yard connect --json` and show the `cliKey` field of the `connected` event (docs/runner.md → JSON events).
- `yard runner config show` labels the server "environment" only for `RUNNER_API_URL`; `YARD_SERVER` (which wins) is
  not named there yet (`apps/runner/src/config-command.ts`).
- `RUNNER_API_URL` is the last older name for `YARD_SERVER` the runner still reads (`serverFromEnv` in
  `apps/runner/src/config.ts`): runner-compose.yml and its `.env` set it, and those containers install the newest runner
  on each start. Move the compose file to `YARD_SERVER` (with a new `RUNNER_COMPOSE_VERSION`, falling back to
  `RUNNER_API_URL` in the file) and drop the name once deployments have taken the new file.
- Yard for desktop's organizations can be removed but not paused one by one; the runner has no per-org pause yet.
- A runner connected before `connections.json` existed shows no list of who it runs for in the desktop app.

### Self-hosting (yard server)

- `yard server` runs in the foreground: give it a service (`yard server service install`, launchd/systemd like
  the runner's `apps/runner/src/service.ts`) so a self-hosted instance survives a reboot without the desktop app.
- The desktop app's "server on this computer" is started by the app (detached), not by a service: after a reboot it
  comes back only when the app starts (it starts at login).
- A runner already set up by the desktop app stays enrolled with its first server when the person switches server;
  offer "connect this computer to the new server" in the desktop app instead of setting it up by hand.
- Migration `0126` drops the billing tables (`plan`, `plan_version`, `license`) and the billing columns of `org` on
  the hosted instance: export them first if the Stripe history is still needed.
- Windows and macOS builds of `yard server` are untested (PGlite and the embedded web app were checked on linux-x64).

### Release notes for the rebuild

**Before this deploys, tell workspace owners:** restrictions on individual sheets and docs are
removed, so **previously restricted content opens to every member of its workspace when it
deploys**. Say this in the release notes too.

Still open from the rebuild:

- Goals were removed: the `goal`, `goal_change`, `goal_iteration` and `goal_stage` tables and the `container.goal*` columns are dropped by a later migration a person approves.
- Journeys still written for the old frame: `redesign-criteria`, parts of `home`, `investigations`, `doc-code-picker` (setup), `spec-flow` (selection count in the work composer), `settings` (the `data-sidebar-foot='settings'` and `header` steps).
- Capture the migrated `Picker` and `Card` sites at 1440×900 and 390×844 and compare them with the design reference.
- `AppTopBar` stays on organisation and admin pages until those are redesigned.
- Redesigning pages under More, the Repositories page, account, admin, status pages and the docs site.
- Moving Claude, Codex or Cursor to ACP; ACP agents other than Grok, an ACP registry and `grok login`.
- Box isolation, runners and permissions, since agents still run without approvals.

### Agents that stop early: what is still open

- Warn while a turn runs when `.yard/progress.md` has gone stale or many commits came with no criterion ticked. Today an agent is only caught when its turn ends (`stoppedEarly` in `apps/api/src/lib/containers.ts`).

### The component table: kept apart on purpose

- `BranchChoicePopover` (`apps/web/src/lib/container`): a host, not a list. It reads the draft's `BranchChoices` and the workspace's sources and shows the kind of branch as radios (`ProjectBranchChoice`) over the list, which is `Picker`. Its three sites would otherwise each repeat that reading.
- `ActionCard`, `IntegrationRow`, `ConnectionStatus`, `ReferenceNode`, `ConflictNotice`, `OpenCriteria`, `DiffFile`, `PlanSteps` (`apps/web/src/lib`): domain compositions drawn by `Card`, replacing `ChatActionCard`, `IntegrationCard`, `ConnectionCard`, `ReferenceCard`, `ConflictCard`, `OpenCriteriaCard`, `DiffFileCard` and `PlanCard`, which are gone from `packages/shared/ui` with `PageCard` (now `Card page`). They hold the wording and states of one thing (a form behind an offer, a key being replaced, a picture that fails to load).
- `PlanPicker` and `LinkedCard` in the spec's table do not exist in the code: nothing to merge.

- `SidebarContainerRow`: a project's live row (status from its agent, progress bar, quick actions, rename, multi-select, hover card); `ResourceRow` draws one reference, this drives a project.
- `ViewRow`: a view's toolbar row, not a row of a list.
- `SheetTabs` and `CanvasTabs`: a tab of the old canvas strip is renamed in place and has a menu; they go with `?canvas=1`, not worth a `Tabs` setting first.
- `ComposerChips`: the composer's context row (group popover, "+", drop hint); each chip in it is a `ResourceChip`.
- `githubPillHtml`: chat replies are HTML strings, which cannot mount `ResourceChip`.
- `mentionChipHtml` and `MentionChip`: a mention inside a chat message, the same markup from a string (replies) and from a component (a person's message); `ResourceChip` is a block-level chip with drag and remove, too heavy inside a line of text.

### Built, with a manual check still open

Each has its check, with the command to run, under "Needs a manual check"
below (the number in brackets is how those checks refer to it).

- **Resources, what Phase 2 leaves open.** A repository file tab reads only; editing stays in a project's Files tab. Rows outside the sidebar drag through `resourceDrag` and `DragHandle` on their own markup, not yet through `ResourceRow`.
- **One sidebar, what it leaves open.** Pinned cards reorder by a drop of the card, with no keyboard way to move one; "Open all" on a group of references opens each in turn, so only the last stays on screen; the e2e stack's stand-in GitHub has no pull requests or issues, so dragging those rows is covered only through branches and pushes. Resources' folders: "Show all" in a long folder lasts until the page reloads, the folders have no arrow-key tree navigation (Tab and Enter only), and a row cannot be dragged from one folder into another (there are no sub-folders yet).
- **One release pipeline (`bun run release`).** Not yet run where it needs a Mac, Windows, Docker or GitHub: `build desktop` (Tauri, Apple signing in `scripts/release/apple-certificate.ts`), `build images` (the API and web images now copy `dist/runner` and `dist/web`, so a compose host that builds from a bare checkout, such as Coolify, must run `bun run release build runner` first or use prebuilt images), `publish --to github|s3`, and the release workflow end to end. Verified instead: every runner target built and signed with a throwaway key, `publish --to dir`, and the API serving runner downloads and the desktop update check from `RELEASE_STORE=dir:<path>`.
- **Box driver abstraction, Docker driver and the box image** (29)
- **Object storage: presigning, org bucket config, uploads and runner sync** (33)
- **Package the runner for servers and desktops** (34)
- **Read-only mode when the runner is offline** (46)
- **GitHub App (config, install, webhook, installation tokens)** (47)
- **Per-user GitHub connections** (48)
- **Agent credential vault and the CLI login flow** (54)
- **GPU passthrough and the desktop runner profile** (66)
- **Compiled runner for macOS, Linux and Windows, served by the API with a one-line installer** (74)
- **Install modes: Docker (default, one container per workspace, home at `/home/yws-…` inside it) or direct on the machine (confirmed, not containerized; one POSIX user per workspace as root on Linux)** (79)
- **The runner as a compose file (`/runner-compose.yml`, generated by `runnerCompose()`), connected with `docker compose run --rm yard-runner connect`** (80)
- **Email delivery through SMTP or Resend (`EMAIL_TRANSPORT`), never failing the request that caused the mail** (94)
- **Agent accounts by API key: a key instead of a CLI sign-in, sealed like one, handed to the CLI for the turn only** (95)
- **Limits and usage: CPU and memory ceilings per workspace (`--cpus`, `--memory` with swap capped, applied at a container's next start), live usage from `docker stats`, disk per part of the home,…** (101)
- **Block action bar with icons and a menu** (116)
- **Copy and paste blocks** (117)
- **A smaller toolbar: "Add ▾" opens a menu (Note, Link, Repository, Group; `data-tool='add'`, the repository picker hangs from it) and Upload sits beside it, then Organize, Undo and Redo; the…** (119)
- **Select and Hand in the top controls have their own icons (`pointer`, `hand` in `packages/shared/ui/icons.ts`) before their labels; V and H stay, and are in the tooltips** (120)
- **Docs at `/docs` in the web app, rendered at build time from Markdown in `docs/public/` (format in `docs/public/README.md`): `apps/web/src/lib/docs/docs.ts` reads every page (`import.meta.glob` as…** (131)
- **Storage buckets** (132)
- **Email through Postmark** (133)
- **API keys** (134)
- **Runner device pinning** (135)
- **Direct runner domains: terminals and file downloads** (136)
- **Admin panel** (137)
- **A Feedback button: an icon in the workspace's top bar, and on a phone a "Send feedback" row in its Menu panel…** (138)
- **The `yard` CLI beyond runners (`apps/runner/src/cli/`; `cli.ts` stays the entry point and dispatches to it): `yard login [--server] [--scopes] [--no-browser]` (the device code from step 134: prints…** (139)
- **Hosting on runners: domains by TXT, TLS (manual, http-01, dns-01), apps, the public edge with tunnels and proxy mode (hosting.md)** (140)
- **Comments** (141)
- **Scale-out API, first part** (142)
- **Legal pages from Markdown** (143)
- **A chat's agent in an attachable terminal, CLI sessions kept per chat, owner-only chats with summarize and continue, sign-in in a terminal** (187)

### Smaller, cleaner, faster: the rest

Phases 0–4 (line counts, untracked codegen, knip, the 0.60.0 runner floor, one copy of each helper, stateless components) are done. Each phase below has a spec draft ready as a sub-project:

- **Phase 5, files over ~1,000 lines.** Split the largest files along their systems; hand-written source is not yet 15% below the 310k-line baseline (the catalog shrank 31%, not 40%).
- **Phase 6, tests.** Drop tests that compare wording, constants or grep source; tests and e2e 25% smaller; `apps/api` tests under 60 s; one overlay spec, one file walk for the stateless and tokens checks.
- **Phase 7, one release pipeline.** `bun run release` builds runner, web, desktop and images once, publishes to GitHub, S3 or a directory; one version file, one compose file with profiles, generated `.env.example`, thin workflows.
- **Phase 8, performance.** Virtualised chat feed, one shared clock, socket events instead of polling, lazy editor, a leader-elected scheduler, the Docker Engine API in the runner, and a decision record on Rust or Go citing `bun run perf`. Take a fresh "before" run first: `docs/perf-baseline.md` was measured on a busy box.
- **Phase 9, ready to publish.** `CONTRIBUTING.md`, a one-screen README, generated third-party licences, a gitleaks review of the history with the person. The licence itself is decided later.
- **Component pairs kept apart.** Of the eight pairs that looked duplicated, only the discard-changes dialog was one; the others differ in what they do (settings tabs, member vs public-link sharing, environment save models, sheet tabs, single vs multi agent pickers, action cards vs hover toolbar, insight cards vs SQL results).

### Planned

### Mods, the rest

Mods step 1 (local and By Yard mods, drafts, views, `yard mod`) and step 2 (secrets, outside calls, signed webhooks, schedules, Report broken, mods from GitHub with `.yard/mods.lock`, publishing, project events, the Jira mod) are built: docs/public/mods/mods.md. Still open:

- **`script` and `ai` steps, OAuth, per-project mods (built).** `script` runs as a fresh job in the project's box; `ai` asks the agent as the person who ran it, with a checked schema; `needs: oauth:` signs in with PKCE and keeps refreshed tokens as sealed secrets; a project turns mods on and off under "Mods for this project" in its menu, and each view a mod adds to a project is a tab of its own, under the name the mod gives it; its own `.yard/mods` folder is read, by the chat too. The Pulse mod (docs/public/mods/examples/pulse) is the worked example. A run that writes or reaches an `ask` step now needs a server-issued approval (5 minutes, single use, bound to the action, its inputs, the place and the person, only for someone who may run it); `approved: true` alone is refused, and the web confirm, ⌘K and `yard mod run --yes` get one. Still open: an approval proves a fresh yes from the person's session or API key, not that a human clicked (a script with their key can mint one); `yard mod connect` opens a browser rather than a device flow; the web confirm change has no `bun run capture` screenshot yet. The Jira mod now also syncs every 5 minutes (`jira.poll`, a `script` step that pages Jira's `search/jql` from a cursor kept per workspace, plus **Sync Jira now**); its interval is fixed in `mod.json`, and a mod that is on by default runs no schedule until someone flips its switch.
- **Jira's own webhook signature (`jira-jwt`).** The Jira mod checks the HMAC `X-Hub-Signature` that Jira's admin webhooks send; Connect apps' JWT is not checked.
- **The Jira site has no setup field.** `setup.yaml` has no plain-text step, so the site and the transition are set with the **Set the Jira site** action from ⌘K. A `text input` setup step would put them on the setup page.
- **Schedules for a person's own install.** Only org and workspace installs run on a schedule.
- **Webhooks Yard sends out** (to a service, on a thing's change) are not built.
- **Report broken** copies the report for an agent; it does not open an agent chat with it, and the report is not kept.
- **Outside calls.** `http` steps and `script` steps share one allowlist on the computer (runner 0.66.0, `apps/runner/src/egress-proxy.ts`): only the mod's hosts (ports 443/80 unless written), names resolved and pinned by the runner, private/loopback/link-local refused unless listed as themselves (or on a self-hosted computer; metadata never), 403 and an `egress_blocked` log line otherwise. A script with hosts gets `HTTP(S)_PROXY`/`ALL_PROXY` and, with Docker, runs on an `--internal` network `yard-egress-<ws>` whose only way out is the proxy on its gateway. Still open: the Docker network part is untested here (no Docker in CI boxes), including a host firewall that drops the gateway's INPUT; Docker Desktop (Mac, Windows) cannot bind the gateway, so network scripts fail closed there; the process driver only sets the variables, so a script there can ignore them; `needs: oauth:` token swaps still use their own host check.
- **`.yard/mods.lock`** is written again from what is installed each time; a lock edited by hand to pin a version is not read back to install that version.
- **Yard's features as mods (plan 05), the rest.** Actions, Insights, Health checks, Feedback, Prototypes, App hosting, Plan, Messages, Canvas and Docs are By Yard mods (`"feature"` in `mod.json`): turning one off takes away its sidebar and ⌘K rows, its pages, its box commands and its agent rules. Each declares a page view now, and its REST routes answer 404 `feature_off` while it is off. Still open: status-email links and `/hosted/auth/ticket` stay open with the feature off; the page views host Yard's own Svelte pages inside the slot; their tables are not moved into mod entities; a copy's rules are not yet read into the prompt in place of Yard's; and the other services' mods (Linear, Stripe and the rest) are not built.
- **Manual check: Jira for real.** With an Atlassian site: set up the Jira mod (email, token, **Test the key**), make the webhook and add it to Jira for issue events, change an issue (it arrives, and a second change updates it), start a project from it, and check the issue moves on in Jira once the project starts. Then expire the token and check **Report broken** opens the token's setup step. Polling: run **Set the Jira site** with a project key, set the email and token and **Test the key**, turn Jira's **Workspace** switch off and on (so the sync has someone to run as), then run **Sync Jira now** from ⌘K or wait 5 minutes; the issues changed in the last 30 days arrive, and the run's log shows the JQL and how many it made. Change an issue in Jira without the webhook and check the next sync updates it, once; change it again with the webhook on and check one thing stays, with the newest title. Then put a wrong token in and check the sync fails and **Report broken** opens setup step 4.

### Runner drops during heavy work, the rest

- Turns were cut off ("the runner lost its connection") while agents ran `svelte-check`, `bun run build:web` and Playwright journeys in their box. Since 0.37.2 each drop says why (`runner_link_closed` on the API, `runner_previous_exit` and `event_loop_stalled` on the runner, a chat line that names the cause), pongs no longer wait on stats or on reading a check's log, a `yard run` is no longer declared dead on one unreadable heartbeat, and the runner is the kernel's last pick when the machine runs out of memory. Still open: confirm the cause on a production runner from those logs once it happens again, and fix what they name; boxes made before 0.37.2 get `--oom-score-adj 500` only when they are made again.
- Long checks ended with exit 137 and no `yard:` line (feedback fbe_r1xvv3gfv6h): since 0.48.1 every kill says its cause (memory, the box's task limit, a stop by Yard with the reason from the kill ledger `/run/yard/kills`, or a signal from inside the box), a box container that ends by itself is reported (`box.exited`), `yard run` checks outlive the shell that started them and are never stopped as leftovers, and the idle sweeper and load pausing skip a box with a live check. Still open: read the new `yard:` lines and `box_exited` logs on production runners to learn which cause hit the reported project. 

### Handling blocks on the canvas

- **(118)** Where a dropped file lives. A file block shows its path (under the name, and in the action bar's tooltip). A file dragged from a repository's clone or a project's worktree becomes an extracted-file block linked to that repository, branch and path (as "Extract these lines" makes, with the whole file), not a plain workspace file. Part done: file and image blocks carry their path (the caption's tooltip, and a line under the name when the preview is off); the drag from a clone is still to do
- **Tree blocks, the rest.** Trees are made by agents (`yard-canvas tree`) and folded and followed in the app; editing nodes in the app (rename, add, drag a branch) is still open, as is a tree as a context group's alternative view.
- **Placement, the rest.** The web app and the runner place new blocks with the same search now (`placeNew` in `packages/shared/src/canvas/layout.ts`, by the canvas's layout). Still open: an agent's note that grows while the canvas is being written out at the same moment (the file is taken in by `mergeFromDisk`, not the poll) is not moved clear of the block below it; connectors drawn by people (only agents connect blocks today, with `yard-canvas connect`), a layout picker in the canvas settings, and connectors in the offline snapshot

- **Repo block, the rest.** New repository blocks are 360×320 and show head, open pull requests, project worktrees and files, with a Branches button; the Write spec dialog picks the start branch per repository and can only create the branch. Still open: blocks made before keep sizing themselves (no file list until resized); the open pull request count is read only once someone selects the block (each read costs GitHub calls per pull request and fails for people without access), so a cheap count from the API would let it show at once.

- Spec blocks (docs/public/features/canvas.md → Specs on the board), still open: a spec block cannot be copied and pasted (its connectors would have to travel with it); the opened spec on a board has no comments on passages and no `@` references to blocks, which the project's own spec pane has; a spec's pictures are copied into the project when it is made, so a picture added to the board's draft after "Write spec" was discarded is the block's own again; a project made from a spec block while the runner is offline at delete time keeps `containerId` on the block (the block then reads as a draft, and "Write spec" works again). The Add menu's tiles do not show their keys (`N`, `U`, `Shift+R` still work and are in the shortcut sheet).

### Other ways to look at a workspace

- **(121)** Closed for boards: a board opens on a doc, and its files are listed by kind in its Files panel (docs/public/features/canvas.md → The Files panel). The list view of a tab stays only on a board's old canvas (`?canvas=1`).
- Boards kept apart for the agent: done. A chat keeps its board and the doc it was started on (`chat.board_id`, `chat.doc_id`), and a board's chats are its tabs, listed by doc (docs/public/features/canvas.md → Chats belong to a doc).
- **(122)** Obsolete for boards: a board has no canvas, and a group became a heading with a Cards block. What follows only stands for a project's canvas. Groups as canvases of their own. A group on the workspace canvas shows its blocks as a small canvas (fit to its content) that can be panned and zoomed inside the frame; blocks can be dragged into and out of it from the main canvas. Opening it shows the group's canvas full size with a big centred header naming it ("Group · UI rules") and a way back; adding blocks happens there, not in the small view. The same for org contexts (step 130)
- **(123)** Obsolete for boards (no canvas); only a project's canvas could have it. A hub at the centre of the canvas. A fixed card at 0,0 that cannot be selected, moved or deleted: the workspace's name, its projects and their stages, hosted apps, the runner's health and quick actions (Create spec, Add, Invite) and short guides for a new workspace. Lists open as menus, popovers or dialogs, never as blocks on the canvas. Organize leaves room around it
- **(124)** Leaving a full-screen view. The Files, Git and file views, and the expanded block, get a back button in their own header ("← Canvas") that returns to the canvas of the workspace or project they belong to. The header's "← Workspace" in a project goes, or becomes explicit ("Leave project"), so going back to a canvas never closes a project by surprise
- **(126)** One health indicator and an action history in the footer. "API … ms · runner … ms" becomes one dot with a word (Healthy / Slow / Runner offline) that opens a popover: round trips to the API and the runner, the runner's name, version and last seen, the socket's state and reconnects, storage sync. Next to it, "History" opens the canvas's undo and redo steps as a list (who, what, when; your steps and others' marked), where a step can be undone, or the canvas taken back to it, as one new step. The history is kept per canvas for the session, and from the workspace history commits beyond that

### Agents that share a workspace

- **Agents (plan 10), the rest.** Agents have a spec (the old instructions field), tags, first tasks, notes, a computer and a lead; crew rules carry over to tags and first tasks when the agents are first read; `yard agent call|list` (runner 0.59.0) runs a task as a child chat under the agent's name, and an agent on another computer gets the project's remote computer set and works through `yard remote run`. A live remote session now runs on that computer in a folder of its own (`sessions/<chat id>`, runner 0.62.0). Still open: every session there shares one `ws_remotesessions` account; repositories are copied into the folder rather than checked out as worktrees; changes made in the session are not brought back to the project's branch; the Accounts and Running pages (who is signed in where, what each agent is doing now) are still the Agents settings tab and the chat's children; crew rules are kept beside the agents rather than removed, and `yard crew run` stays as an alias for one release.

- **(127)** Another account when one cannot go on. Already in step 110: an expired account in use falls back to another signed-in account of the same agent, and "Sign in again" signs the same account in again. Still to do: when the chat's own account is signed out or out of usage, the chat says so and offers (like writing into someone else's chat) "Continue with Claude 2": a new turn under the other account that re-reads the chat as text and loses the agent's own context; for usage limits also "Wait": the message is queued and sent when the limit resets (the reset time from the provider's error when it says one). Verify on the deployed API that an expired "Claude" with a signed-in "Claude 2" sends through "Claude 2"
- **(128)** Merge projects into a new one. Select two or more projects (sidebar or canvas) and "Merge into a new project…": a new project whose worktrees start from merges of their branches per repository (git merge in the box; clean merges done, conflicts left for the agent and the conflict review of step 115), whose canvas and files are the union of theirs (same-named files merged or both kept), with a chat seeded from their specs and chats as text, so its agent can finish the merge and write one spec
- **(129)** Agents that take turns instead of overwriting. Writes from agents in the same workspace go through a per-file queue on the runner: an agent's edit is a change against the version it read; changes that do not overlap are applied in order, an overlapping one is merged (step 115) or, when it cannot be, the agent is told and waits on that file (its turn pauses with "waiting for a conflict in X") until the conflict is settled, then re-reads and continues. Locks are per file and short; the canvas stays a CRDT. Sized for 2–3 agents on one file at a time, with a fair order and a timeout so none waits forever
- **Headless turns first, the terminal as a fallback, the rest.** Own chat turns run headless again by default (`CHAT_TERMINAL_AGENTS` is empty), so the reply streams in; a session someone opened takes the chat's turns until it ends. While a session lives, Claude Code's reply streams from the TUI's screen (`ScreenReply`, [agents.md](agents.md#the-agent-in-a-terminal)). Open in terminal during a headless turn lets the turn finish, then opens the terminal on the same CLI conversation. Still open: Codex's reply in a session still arrives per rollout entry (its TUI has not been recorded or parsed), the screen parser follows Claude Code's current layout and needs new fixtures when the TUI changes, and a terminal asked for during a turn is forgotten if the API restarts before the turn ends.
- **Follow-up projects, the rest.** `yard project create` lets a project's agent create a follow-up project (not started) on new `ctr/…` branches from the default branch. Still open: the workspace chat's agent is only told about the `spec` card, not the command; the `spec` card offered in a project chat does not carry the project's repositories and links over; and the follow-up link in the chat opens in a new tab instead of navigating in place
- **Messages between projects, the rest.** `yard project message` and `yard project note` let a project's agent write to another open project of the workspace. Still open: the workspace's own box cannot message a project; there is no view of a conversation between two projects, and no notification outside the chat when one arrives; a message to a project that is not started yet waits in its chat and is not carried into its spec draft.

### Contexts the whole organization shares

- **(130)** Org contexts. An org-wide context ("Branding") is a canvas of blocks and files stored with the organization (in the org's bucket, a copy on each runner that uses it). It can be added to any workspace's canvas, where it shows as a nested canvas (step 122). Dragging a block or file into it in one workspace adds it for every workspace that has it, also on other runners; removing works the same. Updates may lag by seconds (the API relays changes, each runner applies them to its copy), edits to the same file are merged as in step 115, and a workspace whose runner is offline catches up when it is back. Org settings list the contexts, who may edit them and where they are used

### Hosting, the rest

- **(144)** Hosting 2, the rest: the source of an app that runs on another runner than its workspace, when the org has no bucket (a streamed fallback over the two links); remove the `yard hoster` alias (`apps/runner/src/cli/hoster.ts`) one release after hosting shipped
- **(145)** Hosting 3: dev servers with file sync, raw TCP/UDP ports, and building Expo development builds (EAS) from Yard with their install link. Built: Metro as a `service` app with a `link` address, a migrate `release` step, links and dependencies across repositories, and device links shown as QR codes ([hosting.md](hosting.md#what-an-app-is)). A dev server running in a project's box already opens privately, without hosting, as a port preview ([previews.md](previews.md)); Hosting 3 is for one that runs on a hosting runner and stays up
- **Published ports, the rest** ([previews.md](previews.md#publishing-a-port)): publishing on another hosting runner of the org than the one that holds the box (needs a relay between runners, or runner → API → runner); `yard preview publish` for the agent; a run through a live Traefik and edge tunnel in CI (the tests cover the routes, the relay and the API, not a real proxy)
- **Port previews, the rest** ([previews.md](previews.md#limits-and-open-work)): forwarding a preview request to the API process that holds the runner's link (`CLUSTER=postgres` answers 503 from the others); previews of the workspace's own box; the e2e journey for the Ports view and the chat's Open button (the full-stack test `apps/runner/src/previews-stack.test.ts` covers the path)
- **(146)** Hosting 4: sleeping and waking, org caps, disk care
- **(147)** Hosting 5, the rest: `compose` apps, MongoDB and SQLite. Built: `database` apps (Postgres, MySQL, Redis) with a named volume, credentials sealed once (`hosted_db_credential`), bound by `databases`, reset with or without data, and a read-only data browser
- **App env, the rest** ([hosting.md](hosting.md#where-settings-live)): links between apps of different repositories (`{{app.<repo>/<name>.url}}`; today a link reaches apps of the same repository); rotating or generating again a secret that exists; an editor for the org's `app:NAME` secrets; the Environment section for an org default's app (it has no instance to resolve against)
- **(148)** Hosting 6: app settings drafted by an agent for several repositories at once, with prompt templates
- **(149)** Hosting 7, the rest ([hosting.md](hosting.md#environments)). Built: environments of a workspace, from a branch per repository, with addresses, network, data and env of their own, that follow their branch, on the Apps page. Open: a config layer of an environment's own; pinning one to a commit or tag and promoting a build between environments; copying data between them; environments from the `yard app` CLI and for agents; the data browser for an environment's database (as for the workspace's own); fetching a branch the workspace's copy has not seen yet when an environment starts (today it answers "branch gone" until the next fetch)
- **The public edge, the rest:** more than one edge (or edges by region); custom domains on the edge (a customer's domain CNAME'd to `yrd.sh`); DNS providers other than Cloudflare for `dns01`; raw TCP/UDP through the edge; the runner's direct address behind the same Traefik, so a direct address and hosting can share `:443` (today the doctors only report the clash)
- **Apps of the workspace, the rest** (the Apps page, [hosting.md](hosting.md#apps-of-the-workspace)): a domain of one customer runner used for apps hosted on another (only the edge proxies today, so the Apps page offers the hosting runner's domains and the edge's); a workspace app follows the base branch only when someone restarts it (no restart on merge); the data browser for a database of the workspace (the routes exist for projects only); live log lines for a workspace app (the page reads `…/logs?since=` every two seconds); a runner's "More domains" for an official runner; a domain a runner had before the list existed is served again until someone removes it there; the journey `e2e/apps-page.test.ts`.
- **Operations for `yrd.sh`** (not code; [hosting.md](hosting.md#operations-tasks-not-code)): submit `yrd.sh` to the Public Suffix List; DNS for `yrd.sh`, `*.yrd.sh` and `edge.yrd.sh`; the edge runner's dns-01 wildcard certificate, then **Public edge** on

### Remote runs, the rest

Projects run checks on another runner of the org (docs/runner.md → Remote runs). Still open:

- **Needs from the repository.** The agent declares a need (`yard needs set`); nothing reads it from the files yet (`*.xcodeproj`, a `.sln` with WinForms or WPF, Electron).
- **A live view of the remote screen.** Runs give screenshots and logs only: no stream of the desktop, no mouse or keyboard.
- **The probe's blank check.** A probe passes when a screenshot was taken; a black virtual display or a locked screen still counts.
- **Secrets on a run.** No app variables or secrets go with a remote run, so checks that need a service's key cannot run there.
- **The chat card on a phone** is checked in the design system only: the full stack with two runners is not in the browser journeys yet.

### Actions, the rest

Repeatable scripts, forms and workflows (`apps/api/src/lib/actions/`, `apps/runner/src/actions/`, `yard action`, docs/public/features/actions.md). Still open:

- A run is walked step by step by the API process that started it. After an API restart, a run still `running` goes on from its step on the next scheduler tick (`resumeOrphans`), which starts that step again from the top; a step's script is not told it was interrupted.
- Applying a proposal replaces the action's whole folder with the proposal's (what was reviewed lands): two proposals made from the same version, applied one after the other, keep only the second one's files. A three-way merge per folder, with a conflict shown on the Versions tab, would keep both.
- Pushing to and pulling from a remote repository needs the GitHub App installed on that repository (`installationWriteToken`); there is no push with a person's own token yet, and pulling happens when someone asks (`POST …/action-settings/pull`), not on GitHub's push webhook.
- Agent steps and the diagnosis of a failed run are turns in the action's own chat, run as the person who started the run; a run started by a schedule or a tag uses the action's creator. They need that person's agent account to work.
- A `files` trigger lists its folder once a minute; a folder with more than 2000 files compares only the first 2000.
- Toolbox programs are installed per runner when added; a workspace that moves to another runner installs them again only when someone adds them again (the install scripts stay in `actions/.toolbox/`).
- Windows ContentBuilder paths (`..\content\windows`) in an imported script are not rewritten: the agent's diagnosis says so, and the fix is the script's.

### Monitors, the rest

Flows, cron monitors, environments, insights and alerts ported from Internalize run on the workspace's runner (`packages/monitors`, `apps/api/src/lib/monitors/`, docs/public/features/monitors.md). Still open:

- Draft monitors and linked files (API, runner and `yard` done; docs/public/features/monitors.md → Drafts, Linked files): linked files are compared at the head of the workspace's copy, on the branch the workspace reads, and only when a fetch moves it or a file is linked; a copy nobody fetches is never checked. A draft made by hand through the API is not offered (the routes make live monitors). The merge queue's "merge and finish" does not close a project that still has unmerged monitors: it says so in the chat and leaves the choice to a person. Merged or turned-on monitors keep their block in the project's document. A monitor proposed in a chat while the runner is offline is drafted without a block.
- One-shot questions (insights "ask", incident drafts) need a Claude Code account: Codex and Cursor CLIs cannot run with every tool off yet, so `askOnce` refuses them with `agent_unsupported`. Capture a no-tools run of each (`__fixtures__/`) to add them.
- A workspace box started from an image older than runner 0.22.0 has no `/opt/yard/yard-check.js`: the runner then passes its own copy inline (`bun -e`, about 57 KB on the command line) until the box starts again from a current image.
- File bodies (`bodyType: file`) and multipart uploads in steps; Internalize stored them in R2.
- Runner-provided environments (values that live only on the runner, `runner_provided` in Internalize), multi-region runs, SLOs and burn rates, OpenAPI contract drift, escalation policies and on-call: out of scope for the first round.
- Insight sources other than PostgreSQL, time-range pickers on time-series cards, and a card refined by a follow-up question (Internalize's refinement prompt).
- Draft monitors in the web app (the Set up monitors dialog, draft blocks and "Needs you", the one Monitors list, linked files and their notice; `apps/web/src/lib/monitors/`): "Ask the agent to check" gives the monitor itself as context of the message (`monitorIds` on `SendChatBody`, a chip "Flow: Sign in"), at most 10 monitors a message; a fork of a chat (`/fork`) and a block's own chat do not take them. An opened draft is a dialog, not a panel beside the board. The Monitors list has no search by name. "Set up monitors" tells the agent what the workspace already has (at most 40 of a kind, by name, steps or schedule, variable names and linked files) and asks it to leave that out; nothing checks afterwards that a draft does not repeat one, and the dialog counts what a repository has only by linked files, so a monitor made by hand without one is not counted there. A flow that names variables but has no environment gets the workspace's first live environment (or a new "production") when its values are saved under "Needs you".
- A monitor of a workspace whose runner moved keeps its history; runs recorded while the runner was offline are inconclusive, never retried later.
- The rate limiter for pings and webhooks records each one in `auth_attempt`: fine for a few hundred pings a minute, a sliding window in memory (per process) would scale further.
- **Canvas connectors set a flow's environment from the browser:** a new connector from an environment block to a flow block is turned into `PATCH environmentId` by a browser that has the board open (`apps/web/src/lib/canvas/monitor-blocks.svelte.ts`). An agent's `yard-canvas connect` while nobody has the board open changes nothing until someone opens it and the connector is new to them; the runner cannot call the API. Applying it on the API side (the runner reporting edge changes over the link) would make it independent of browsers.
- Monitor blocks are not copied between workspaces (copy/paste leaves them out) and have no "Show on sheet" mirror view of their own; a project's document can hold them; they reach the workspace through "Merge into the workspace" on the project's page.
- No stats tab with real answers in the screenshots: a stat's query needs a reachable Postgres, which the capture and e2e stacks do not start (`e2e/stats.test.ts` runs its approve-and-run journey only with `MONITORS_PG_URL`). The catalogue shows every state of `StatBlock` on sample data.
- Stats: the Insights page lists the workspace's databases under Sources (rename, read tables again, remove). A database's address or TLS mode is not editable in the web app: remove it and connect it again. Removing a database removes its stats' queries and results; their blocks stay on the boards as "missing" until someone deletes them. The list is read when the page opens and after a change here, not on `monitor.changed`.
- Field access (docs/public/features/stats.md → What the AI may read): a result column is matched to its source column by name, and a column made from an "Only people" column is found by reading the query's text (`packages/monitors/src/sql-columns.ts`), not by parsing SQL: it errs towards holding a column back. A value can still shape what a model sees without being sent (a count filtered on an "Only people" column). A real parser, or asking the database for each result column's origin, would make this exact.
- Field access: a stat's own choice per column cannot be taken away in the web app (the API takes `null` in `PATCH /v1/insights/cards/{id}/columns`); a person sets it to what the table says instead. A stat's agent cannot yet ask for bars on their side (`mapping.horizontal`): `yard insight ask` has no flag for it, so only `PATCH /v1/insights/cards/{id}` and the one-shot "ask" set it.
- Field access: a turn that was given stats and is carried on after its runner dropped (`queueResume`) answers without the "Read: … Not read: …" line, since the continuation is not given the stats again. `yard insight list` in a box lists the stats of every tab of the workspace, also of tabs the person the box works for may not open (as before this change); their results are filtered like any other.
- Field access is not enforced inside SQL: a query that names an "Only people" column is not refused, since a person approves every query. The rule is on what a model receives (`forAgent` in `apps/api/src/lib/monitors/insights.ts`). Refusing such a query when an agent proposes it, or asking for a second confirmation, is open.
- Monitors page: a flow read from a file chosen in the browser ("Written from an OpenAPI file") has no linked source, since the file is not in a repository, so its row reads "Written by hand". Keeping the file's name with the flow would let the row name it. The "Run with" results are kept in the page only: a reload shows the checks in their own environment again.
- An old `insight` block on a board is not turned into stat blocks when its board moves to the board "Stats": a card belongs to one tab (its holder board's) and a stat block reads its card from its own tab. The block says "This board moved to Stats" with "Open tab" (`apps/web/src/lib/canvas/blocks/Insight.svelte`). Turning it into stat blocks in place would need a card to be shown from another tab (a mirror of the stat block), or the board's tab to be the one the insight block is on.
- Stats: a stat block that grows (a query to approve under the last answer) can end up under the bottom bar; it is not brought into view. "Open its log" is not kept open across a reload (the log itself is).

### Status pages, the rest

Public status pages, incidents, maintenance, subscribers and AI drafts (`apps/api/src/lib/status/`, docs/public/features/status-pages.md). Still open:

- **Schema:** `incident.startedAt` and `incident.createdAt` both map to the column `created_at` (migration 0049 has no `started_at`), so a drizzle insert names the column twice and fails. `lib/status/service.ts` inserts incidents with explicit SQL (`insertIncident`) until `startedAt` gets its own `started_at` column in a migration.
- `yard incident list|show|update|postmortem` in the CLI is not built yet. The Monitors view's Status pages and Incidents sections reload on finished monitor runs and poll pending drafts: the status and incident routes publish no live events of their own yet.
- An AI draft runs in the background: the client polls `GET /v1/incident-drafts/{id}`; a ws event when it is ready would save the polling. A full-stack test with the scripted agent (`apps/runner/src/status-stack.test.ts`) is not written yet; validation, evidence and masking are unit-tested.
- Public answers are read from the database on every request (rate limited per address, `Cache-Control: max-age=30`); a short in-process cache would help a page that is linked from somewhere busy. `summary.json` and the badge send no CORS header, so a third-party site's browser code cannot fetch `summary.json`.
- Subscriber emails are sent from the API in one leader process, up to 500 a tick; a page with many thousands of subscribers takes several ticks. A subscriber cannot choose components; every update goes to everyone confirmed.
- Unsubscribing by GET (the link in the email) is immediate, so a mail scanner that opens links could unsubscribe someone; the `List-Unsubscribe-Post` one-click POST is the header's target.

### Server sizes, the rest

Runner sizes (`packages/shared/src/sizing.ts`) are built. Still open:

- **Server setup:** connect a DigitalOcean, Hetzner or Vultr API key, create a server of the right size and install Yard on it. Its default size comes from `sizing.ts` (`SIZES`); the register dialog only mentions it as coming.
- **Measure the sizes before release:** run 1, 2 and 4 agent turns on a test repository on 2/4/8-CPU machines, read peak usage from the runner's usage samples (`apps/runner/src/usage.ts`) and adjust `sizing.ts`, then `bun run scripts/sizing-docs.ts`. The Vultr and DigitalOcean examples for the larger sizes are the nearest the providers list, not exact matches.

- The register dialog shows the minimum and recommended sizes as a step; the concept's "how many agents at once" slider with the size it needs is not built.


### Test baselines, the rest

- Baselines run in the workspace's own box, which shares its memory limit with everything else there; a box of their own, with more memory, would keep a large suite from being killed (and from slowing the workspace's terminals).
- Flaky tests: a test that fails on one run and not the next shows as new or fixed. Retrying failures to tell flaky from broken.
- More output formats (JUnit XML, vitest, jest), and suggesting a test config from `package.json`.
- A baseline for a project's base when it is not the workspace's branch: `compare` and `yard tests base` use the workspace's branch.
- `yard tests base`: its result is not written into the project's report or pull request by Yard: the agent writes it there. While a check on the base runs, the repository block does not show it (its runs report as `base`, not as a baseline's): the run's row in the chat says it is checking, and the `yard` command prints how far it is.
- "Check on main" in the chat: it names the project's base branch, while the check runs on the workspace's branch (the same unless a project was started from another one); it cannot pass a setup, so a repository without a test config setup gets `no_setup`; and it is only on a run's row while the chat lists it (until the agent's next reply), not on the project page.
- Setting up a repository's tests in the web app (today: `yard tests config set` and the API).

### Test progress, the rest

- Runs still going are held in the API's memory: after an API restart a run shows again with its next report, and a runner restart loses the runs it followed (their `yard run` goes on, unread) until a turn or terminal next runs in that box.
- A run is tied to its background process by the turn and the command; two runs of the same command started in one turn share a row.
- More readers (JUnit XML written as it goes, RSpec, PHPUnit, `cargo test`, `dotnet test`, Mocha's spec reporter outside Cypress), and Jest and `go test` counting tests without `--verbose` / `-v`.
- `yard run` in a person's terminal keeps the tool's own display and is not followed (its output is a terminal's); following it would need a pty of its own.
- Under `yard run` an agent sees every passing test of bun, Jest and Vitest again (the agent markers are cleared so there is something to count): a quiet copy of the output for the agent would save tokens on large suites.
- The status line's time moves on with the run's reports, not every second, in the sidebar row.
- Estimated time remaining, and rerunning or filtering tests from the progress view, are out of scope so far.

### Review digest, the rest

- The three-pane "Change map" layout (symbol tree, diff, reach) of the prototype's direction C is not built; the ledger and its detail panel take its place.
- Reach is counted by text (`git grep -w`) with one hop through a TypeScript wrapper; type-checked call graphs (LSP, rust-analyzer) would make it exact.
- Readers by meaning beyond Drizzle snapshots and journals, lockfiles and generated headers: Prisma migrations, OpenAPI documents, protobuf, Terraform plan output.
- More grammars through `apps/runner/src/review/languages.ts`, and recording each grammar's version next to its checksum (`grammars/README.md`).
- Inside a changed symbol the diff is by lines; a node-level edit script (GumTree-style) would show moves inside a body.
- The explanation request is a visible message in the project's chat, sent as the project's creator; a system turn of its own would keep the chat cleaner.
- Ticks are personal; sharing them between reviewers, or showing who read what, is out of scope so far.

### Diff review, the rest

Comments on diff lines and "Revert this change" on a hunk are on a project's Changes tab ([repositories-and-git.md](public/features/repositories-and-git.md#comments-on-lines)). Still open:

- A comment is on one line; a range (Shift-click a second line) is not built.
- The project prompt tells every project's agent about `yard comments` (runner 0.53.0 and later); on an older runner the command is missing and the agent gets "unknown command". The prompt does not yet leave it out by runner version, as it does for `yard crew`.
- `yard comments list` says a thread is outdated against the branch's whole diff (Changes → Branch); the Changes tab places threads against the scope on screen (Uncommitted, Last commit), so the two can differ while that scope is picked.
- Threads on lines past the first 400 rows of a long diff show only once "Show the remaining" is pressed (the file's count includes them).
- The workspace's Git panel, the commit overlay and the review digest's plain diff show no comments and no Revert.
- A reverted uncommitted hunk cannot be undone from Yard; an Undo toast that re-applies the same hunk would make it safe without the confirm dialog.
- A hunk that adds a whole executable file is reverted with a patch that says mode 100644 (git warns and deletes it anyway); a mode-only change has no hunk to revert.

### Who reviews and Ask before, the rest

The workspace's reviewer and its Ask before list are on the Agents tab ([agents.md](public/features/agents.md#review)). Still open:

- The reviewer runs on the account of the person whose turn changed the diff; without an account of theirs for that agent the review fails (shown on Changes). A workspace or team account to fall back on is not built.
- A change made while a review runs is reviewed only after the next turn that changes the diff; a newer diff does not stop or restart the running review.
- The review reads the diff against the base (Branch), all repositories at once; it is not told the spec or the turn's summary, and the comments it left on earlier diffs are not given to it, so it may repeat itself.
- "Merging to main" is enforced where Yard merges by itself (the merge queue asked by no person); an agent with its own GitHub credentials in a box is told not to merge, nothing more. Other Ask before items are told to agents, not enforced.
- The reviewer's comments notify nobody; the project's chat line is the only signal outside the Changes tab.

### Merge conflicts, the rest

- Renumbering clashing migrations knows drizzle only (`apps/runner/src/git/migrations.ts`); Prisma, Rails and Alembic number theirs differently.
- `drizzle-kit generate` makes the moved migration again only when exactly one of ours moved and drizzle-kit is installed in the worktree; otherwise the journal is rewritten and our snapshot is chained after the base's, which leaves it without the base's tables until the next `db:generate`.
- Check on a real GitHub App that "has conflicts" is said once per base commit: GitHub's `base.sha` on `/pulls/{n}` is what the notice is keyed on.

### Redesign, the rest

- `capture --audit` does not reach these targets in at least one viewport or theme, so the "every capture target" criteria of the redesign (one accent per view, both themes, zero axe violations, captures without console errors) are proven only on the others: admin-overview, admin-usage, admin-users, container-chat-fork, container-done, container-git-done, container-local-edit, container-screenshot, container-spec-reference-picker, container-spec-references, project-closed, project-closed-mobile, verify, workspace-canvas-expand, workspace-chat-file-link, workspace-chat-questions, workspace-closed-section, workspace-closed-section-mobile, workspace-confirm-delete, workspace-expand-file, workspace-files-hidden-shown, workspace-files-hidden-shown-mobile, workspace-git-panel, workspace-group-nest-warning, workspace-group-tool, workspace-link-page, workspace-link-page-expanded, workspace-link-page-refused, workspace-merge-queue, workspace-merge-queue-confirm, workspace-merge-queue-paused, workspace-merge-queue-selection, workspace-nav-orgs, workspace-note-block-menu, workspace-note-expand-turn-into, workspace-repo-menu, workspace-repo-menu-create, workspace-settings-closed, workspace-sidebar-row-actions, workspace-terminal, workspace-terminal-menu. Most click a control that moved (block actions now in "More") or find the demo stack in a state an earlier target left. Fix their steps in `apps/web/src/lib/catalog/targets.ts`, then run `capture --stack --audit`.
- A terminal asks for a ticket straight to its runner on every attach (`POST /v1/workspaces/{ws}/direct`) and is told 409 where the runner has no address of its own, which the browser logs as a failed request; `capture` lets that one refusal pass. Tell the browser on the workspace whether its runner has an address, so it does not ask.
- The bottom panel (terminal, git) is saved with the person, so `capture` closes it before every shot (`apps/web/scripts/capture.ts`); the other state targets leave behind is still shared, see the next item.
- Capture targets whose steps run in one shared demo stack depend on what the targets before them left (blocks piling up on the board, a chat already busy, a setup step already passed): give each target a fresh workspace, or reset the board between targets, so `capture --audit` reaches every one. The admin targets (`admin-overview`, `admin-users`, `admin-usage`) need an admin in the demo seed, which `admin-claim` must not have: a second seeded instance, or a step that claims admin first.
- `capture --audit` takes about 70 s per process to boot its stack; on a box with 8 GB the run has to be split into batches of about six targets (`--target a,b,…`), because one process for all of them runs out of memory. A lighter stack, or one browser context per theme, would let it run as one command.
- PDF blocks show the first page and the file size, not the page count: the count needs the file parsed.
- `code.test.ts`'s "same keys everywhere" journey failed once in five runs (flaky: a Monaco tab not yet selected).
- A file attached to a running project (`POST /v1/containers/{id}/attachments`, "Attach" on the Context card) is told to the agent with the prompt of its next turn; a turn that is already running is not interrupted for it. A project holds at most 50 attached files.

### One top bar everywhere, the rest

- The bar's phone and narrow-window layout was not redesigned with it: a phone keeps one organisation / workspace switcher, no runner pill (a strip only while the runner is in trouble) and no Settings menu (the organisation's links stay in its account panel), and a narrow window keeps every control at full width. Design how the breadcrumb, the runner pill and Settings fold there.
- The runner card has no "Organisation runner: Default" line: organisations have no default runner yet.

### Entities, drag in context, components: the rest

- **Entities (ECS step 2).** Docs, chats and monitors are entities (read-only adapters), and `yard entity list|get|set|delete` works. Search is one entity system: every writer reports `entityChanged`/`entityRemoved`, `core.search` indexes, `core.realtime` sends `entity.changed` (a project's rename and a scheduler's status included), `GET /entities/search` serves ⌘K, Everything and `yard search` (`/search` is a deprecated alias), and hrefs come from the kind registry (`entityHref`); `resultHref`, `SearchKind` and the per-kind Everything rows are gone. Still open: `reindexVisibility` (a conversation's members) updates `search_document` directly; `monitor.changed` and `container.status` stay for their own pages; `comment` and `cycle-goal` have no kind descriptor (a comment opens through its Preview, a goal through its cycle).
- **Drag in context.** Dropping on a project row, chip sizes and the budget bar are built. Nine e2e files still use the removed Pinned sidebar section (`pinnedSection`) and need the same repair `e2e/drag.test.ts` had.
- **Views and components.** Grid, card, section, tabs, stat, sanitized SVG, canvas, a sandboxed frame and a mod's own components render in mods and in chat (```view blocks). The frame was checked in Chromium only. `/design-system?c=Composer` (the chat composer, 16 states) and `?c=Picker` (11 states) cover their real states; the other Composer stories (Home, new project, over a doc) and the canvas's `Picker: …` lists are titled apart but still not reachable: the viewer opens one story per component, so give each its own entry or merge them.
- **Stateless components.** `check:stateless` runs with no baseline for fetches, sockets, storage, copied props and module-level instances. 26 lines are left in `scripts/stateless-baseline.txt`, each for a reason:
  - *Made per mount under a parent that is itself a component*, so moving the state up would keep it alive across remounts (an open lightbox, a "Connect a database" dialog, a block's setup) or merge separate instances: `StatDialogs`, `canvas/blocks/Setup`, `canvas/blocks/Repo` (branch and refs, per block or open menu), `ChatFeed`, `MarkdownPictures`, `ReportCard`, `ScreenshotsCard` (a lightbox each), `ChatPanel` (two of its three parents are components), `FileWorkbench` (two of three).
  - *Needs the component's own DOM*: `WorkspaceCanvas` (the repo menu and toolbar states use `root` and `fileInput`).
  - *Kept in the component's `$state`*, so the `own-state-class` and `unmarked-state` lines go together: `ArchivedWorkspace` (its canvas), `DocShell` (linked state made in an effect, sharing made on click), `ContextBlocksPane` (a canvas made in an effect), `ProjectOutputs` (a socket per mount, in ProjectWork and ProjectContext; moving it up would merge the two and change when it subscribes), `canvas/blocks/Repo` (refs).
  - *Larger than a move*: `IntegrationsTab` (its account dialog is drawn by three layouts), `RepoExplorer` (keyed by the expanded block and branch inside `ExpandOverlay`; needs a keyed derived over linked items), `ProjectScreens` (its state reads and writes the component's `shown`).
  - *Unmarked state with its own lifecycle*: `CanvasEmbedView` (the editor's), `Terminal` (the session's), `ResultLinked` (belongs in the files-list state), `ReviewSection` (`plain`: the owner is unclear).
- **CLI and desktop.** `yard agent run` does not wait for the reply; the desktop app has no screens for mods, entities or agents (its Overview links to the web pages).
- **Cleanup, the rest.** Shared helpers replaced local copies and dead code was removed. Status tones now come from one map (`packages/shared/ui/tone.ts`: `statusTone`, `toneNamed`, `TONE_BG`/`TONE_TEXT`/`TONE_CHIP`) and status dots are the shared `Dot`. Still open: dots that are not status tones are still inline: the accent "new/live" dots (`bg-accent-text`, `bg-accent`), the 7px dirty dot in `Tabs`, the unread dot on the current sidebar row (`bg-accent-contrast`), the "left"/"skipped"/"open" dots in `PlanBar` and `PlanTab`, and the legend squares on the status page.

### A simpler workspace, the rest

The sidebar of places, Home with the work composer, the context picker, investigations, the spec and project pages with their chat, Monitors with the environment editor, Insights with field access, and the Apps page are built (docs/design/screens.md, docs/public/features/). Still open:

- The board's work composer lies over the bottom of the board while blocks are selected: a selected block that sits low has its own buttons under the field until the board is panned or the selection is cleared. Bringing the selection up by itself must not move the board under a drag.
- The project state card (sidebar hover, phone sheet) has no time estimate ("about 6 min left"): `Container` carries none. Add one to the contract first, then show it in `ProjectStateCard.svelte`.
- The spec page lists nothing the project made while in review (prototypes, monitors); closing still asks about its unmerged monitors.
- Investigations: an investigation whose turn was cut off by an API restart stays "running" (the bar reads "Investigating") until the resumed turn ends; nothing marks it as interrupted meanwhile. A turn that ends with a question to the person also leaves it "running", with no word of its own in the bar. For an investigation from before docs (a tab of its own), `blocksPosted` counts every block on the tab, the repository blocks included. New ones answer in a doc; existing investigation tabs are not moved into docs.
- Canvases in docs: the row says when a canvas last changed only when its stored copy (`GET …/snapshot?sheet=`) reached storage; without storage it counts the blocks from the live document and says nothing of when. The doc's chat column draws only an investigation's "Suggested next step" cards, not the other cards an agent's reply can carry (spec, configure, feedback). A canvas embed in a project's spec.md keeps "Open it from the sidebar". When an agent edits a doc's file and Yard places something in the same doc a moment later, the runner merges the two; edits of the same lines still let the file win.
- The work composer, "Build prototype": the prototype block is made by the browser on the open tab (the first tab of the first board from Home), so only context blocks of that tab are joined to it; blocks picked from other tabs, files attached to the request and the model chosen in the composer do not reach it. Making it through the API, as an investigation's "Build prototype" does (`POST /v1/investigations/{id}/continue`), would carry them.
- The work composer asks for text: there is no "work from the context only" as the Write spec dialog has.
- Item menus: a right-click opens the ⋯ menu of sidebar rows, overview cards, projects, apps, stats and feedback entries (`contextMenuAt` in `packages/shared/ui/controls/context-menu.ts`). Still open: a prototype and an investigation cannot be archived, only deleted or left as they are, while a doc can; the page-level ⋯ menus (a monitor's, a project's) and the file tree still open beside their button or row, not at the pointer.
- `CreateSpecDialog` is gone: a project from a pull request or branch, the agent's spec card in a chat and "Write spec" on a spec block all fill the work composer, which carries the pull request, the branch and the spec block (`WorkDraft.origin`).
- Comments on a canvas block or a spec live in the database, not in the block's metadata file, so an agent given the block does not read its threads or what they attach (a prototype's screen comments it does). Write the open threads, with their attachments, into the block's context as a file Yard generates, as it does for a stat.

### Unread and subscriptions, the rest

What a person follows is listed by `GET /v1/workspaces/{ws}/unread` (`apps/api/src/lib/subscriptions.ts`). That covers:

- docs, tasks and cycles they made, were mentioned in or subscribed to;
- projects they own or contributed to (wrote in the project's chat, or have an approval rule on).

Such rows are bold with a dot while unread, with an `@` count for mentions. They are muted once read, in the sidebar and on tabs. An Unread section under Messages lists unread tasks, cycles and docs that no other row shows. Opening a thing marks it read for that person. Subscribe and Unsubscribe are in its Linked panel. Still open:

- **Folded folders.** A doc inside the folded Docs folder counts as shown, so it is bold only once the folder is unfolded. The folder itself carries no dot or count.
- **No catch-up view.** Nothing besides the sidebar and tabs says what changed: there is no "since you last looked" diff, and Inbox, email and push do not list followed things.
- **Project activity.** For a project, only its chat and its state settling (asks, ready, done, failed) count as news; commits and spec edits do not.
- **Old activity.** Activity before this change was not backfilled. A doc's first edit after the deploy counts as old news (epoch), so it does not light up for everyone.

### Prototypes, the rest

- **A prototype's page opened as a page.** "Open the page" shows the page's file in Files (its source): the
  file route serves workspace HTML as a download, sandboxed, on purpose. Showing the rendered page needs an origin of
  its own for workspace files.
- **A prototype with a real agent.** The first round and a refine were proven with the scripted agent only. Check
  with Claude Code on a repository with a hosted app: the capture, the product's own styles in `assets/`, the phone
  size, and that a refine keeps screen ids.
- **Comments are stored on the block.** A block is one JSON value in the document's `blocks` map
  (`updateBlock` in `packages/shared/src/canvas/ops.ts`), so the last write wins for the whole block: two people who
  comment within the same sync round trip (or one who comments while the runner hands in a round, or while someone
  moves the block) can lose one of the two changes. `#comments` in `apps/web/src/lib/canvas/prototype-blocks.svelte.ts`
  reads the document as it is at that moment, which narrows it to truly simultaneous writes. Not fixed, because the fix
  goes through the runner's file format. What it takes:
  1. One top-level `Y.Map` `prototype-comments`, keyed `<blockId>:<commentId>` (one map, not one per block, so the
     canvas's undo scope and its observers stay fixed), with helpers beside `ops.ts`: `readBlocks`/`getBlock` return a
     prototype with the map's comments merged over the ones still in its JSON (the map wins per id), and a comment is
     added, edited, marked sent or used, and removed by its own key. `updateBlock` no longer takes `comments`.
  2. The runner (`apps/runner/src/doc/store.ts`): a block's file `.yard/canvas-meta/<id>.json` stays the format (the
     merged block, so history, `git restore`, the offline snapshot and copies of a project's files keep working), but
     `reconcileFromFiles` compares the live block without its comments and writes a file's comments into the map by id
     instead of replacing the block ("the files win" today, which would put them back into the JSON on every poll);
     `materialize`, `snapshotBaseline` and `entry.metas` use the merged form; the `prototype` request op writes what
     `roundArrived` changed by id; deleting a block deletes its keys.
  3. The API: `buildContext` and `prototypeBrief` read through `readBlocks` and need no change; everything that
     copies a block between documents (linking into a project in `containers.ts`, mirrors, "Take into workspace",
     pasting) must write the comments into the target's map, not into the block.
  4. The web: `CanvasState` derives its blocks from both maps and its `UndoManager` tracks the new one;
     `PrototypeBlocks.#comments` becomes per-comment writes.
  5. Moving over: a block that still has comments in its JSON is read merged and moved into the map on its first
     comment write. A runner without step 2 would write the merged file back into the block and bring back deleted
     comments, so this is a minor runner version with the API refusing comment writes for older ones.
  6. Tests: two documents each add a comment, then sync, and both are there; file to document to file on the runner
     with a restart in between; a round handed in while a comment is written keeps both.
- **Screens picked in the list view.** A screen row of the outline (`<block>:<screen>`) selects its block; only
  the gallery picks single screens as chat context.
- **A prototype in a project** shows Working only while comments wait for a round; the first round there has no
  placeholder block (the project's chat shows the work).

### Board docs and filing, the rest

- **A board's old canvas.** `?canvas=1` still shows a board as its canvas (kept per browser), and the canvas browser
  journeys use it. Remove it, and the board-canvas parts of `canvas*.test.ts`, `canvas-view.test.ts`,
  `sheets.test.ts` and the other canvas journeys, once boards have been on docs for a while; the old per-tab Yjs
  documents go then too.
- **Monitors and stats in a doc.** They are listed in the side nav (Monitors, Stats) but an embed shows them as a plain
  card: their own views in a doc are still to do.
- **Comments on a prototype's chat.** The prototype's chat does not fold earlier rounds ("N earlier rounds") or link back
  to a round ("Open round 11") yet.
- **What a placed file was removed from.** Removing a block from the library leaves its embeds in docs as "Not on this
  board any more"; they are not taken out of the docs.

- **What a turn filed is a diff.** `ChatFiledAction` lists the blocks whose folder changed between the start and the end
  of a turn on the board (`filedBy` in `apps/api/src/lib/chat/engine.ts`): a person filing in Uploads while the agent
  works is counted as the agent's. The runner could record its own `file` requests per turn instead.
- **50 MB through the API relay.** `UPLOAD_RELAY_MAX_BYTES` is 50 MB, carried to the runner as one base64 `fs.write`
  over the link (about 67 MB). Reading a file back through the API is still capped at 25 MB (`GET …/file`,
  `MAX_BINARY_READ` on the runner), so a 25–50 MB upload is kept but not previewed without a bucket.

### Pictures in chat replies, the rest

- **Pictures in a project's worktree** are named but not drawn: a reply's pictures load only from the chat's own
  directory (`srcOf` in `ChatPanel.svelte`), so a screenshot saved inside a repository checkout gets no thumbnail.
- **The lightbox in a subagent's thread and in a block's chat log.** `SubagentView` draws replies without the feed's
  click handling, so its pictures still open as files.
- **A comment pinned to a spot on the picture** (a click marks where), sent as coordinates with the comment.

### Downloading files, the rest

- **A folder as one archive.** Download is offered for a file only; a folder (or several selected files) needs a zip
  made on the runner and streamed through the API.
- **Files over 25 MB.** The `/file` route reads the whole file over the link (`fs.read`, `maxBytes` 25 MB), so a
  larger file cannot be downloaded from the runner. It needs a streamed read, or a signed URL from the bucket copy.
- **Files in a project's worktree from chat.** A reply's Download button uses the chat's own directory (`srcOf` in
  `ChatPanel.svelte`), so a file inside a repository checkout gets none.

### A workspace's feedback, the rest

- **New entries while the page is open.** The inbox is read when the page opens and after each action; an entry
  that arrives meanwhile shows after a reload. It needs a workspace event on `addEntry`, and a count on the
  sidebar's Feedback entry.
- **A notification for a new entry** (in the bell and by email, per person), and a webhook for one.
- **From an entry to work, the rest.** An entry has Prototype, Write spec and Start work. Still open: "Put on the
  board" (the entry as a block), entries as chat context for the workspace agent, and telling the sender what
  became of their feedback.
- **Who marked an entry before this round.** Entries marked seen or done before `0067` have no "by" and show the
  state alone.
- **A prototype from an entry joins blocks of one tab.** Blocks picked on other tabs are left out without a word
  (a prototype block is only connected to blocks of its own tab). Say so in the picker, or link them as context.
- **A link added while the page is open.** The entry's "made from it" list is read with the inbox: after making a
  project and coming back with the browser's Back button, the list shows it only once the page is read again.
- **The admin inbox's "Open in workspace" for an admin who is not in that workspace** answers the workspace's
  "not found" page. Hide the link, or say why.
- **Search, and a filter by source, kind and state.** The list shows the newest 500.
- **More than one form per workspace, and fields of your own** (a choice, a rating, a file). One form with fixed
  fields today.
- **Sending from a browser on another site.** `POST /v1/feedback-forms/<address>` is refused with an `Origin`
  that is not the web app's; an embeddable widget needs allowed origins per form.
- **A form's own look**: logo and accent colour, a custom domain, and the "Powered by Yard" line off.
- **Deleting in the workspace and the admin inbox.** Deleting a "Yard app" entry leaves the item in the admin
  inbox, and after a disconnect the two no longer follow each other.
- **The admin inbox's kinds.** The workspace page, the Send feedback dialog and the hosted form call the `other` kind Feedback and open on it. Decide whether the admin inbox's own lists should too.
- **The admin journey's made-from text.** `e2e/feedback.test.ts` (`feedback-admin`) expects the admin inbox's
  prototype link to read "Prototype"; it reads "Prototype: <title> by <name>, just now" (fails on main too).

### Checked edits for agents, the rest

Built: `yard edit` (`docker/box/yard-edit.ts`), the prompt rule, Claude Code's edit guard
(`docker/box/yard-edit-guard.ts`), edits as removed and added lines in chat, and `node_modules` out of the history
repos.

- **Measure it.** Compare throwaway scripts, edit-tool calls and `yard edit` calls in session logs against the
  ~2,300 scripts and 98 Edit calls counted before, to decide whether the guard stays, widens or goes.
- **Other agents and languages.** Codex and Cursor get the prompt rule only; a Node script that rewrites files, or
  Python run through `bash -c "…"` or written in an earlier call, passes the guard.
- **Older runners.** The prompt names `yard edit` for every runner; one older than 0.51.0 has no such command in its
  boxes until it updates (the agent then sees `yard`'s own error and edits another way).
- **History already committed.** `node_modules` leaves the index of a history repo, not its past commits: a `.git`
  that holds them does not shrink without a cleanup someone approves. Existing `node_modules` folders under
  `.yard/sources/` stay on disk until someone removes them.
- **Other dependency folders** (`.venv`, `__pycache__`) under `.yard/sources/` are still committed.
- **Regular expressions** in `yard edit`, if a real need shows up.

### Contributions from a fork

A connected fork (`repo.parent`) opens its pull requests on its parent, from `<fork owner>:<branch>`
(`pullsRepo` / `pullHead` in `apps/api/src/lib/repos.ts`). Still open:

- **Follow-up chains in a fork.** A sub-project's pull request targets its parent's branch, which exists only in the
  fork: GitHub refuses it on the parent (`pr_not_possible`). Open those on the fork until the parent's merges, then
  move them (a per-link record of where each pull request is, instead of deciding from the repository alone).
- **Forking for the person.** Connecting a repository the person cannot push to could offer to fork it on GitHub
  (`POST /repos/{owner}/{repo}/forks`) and connect the fork, rather than leaving that to them.
- **The parent's own pull requests.** The repository page and the project-from-a-pull-request picker list the fork's
  pull requests, not the parent's; the contribution itself shows only on the project.

## From the product owner, 2026-10-04

Asked for in one list; not built yet unless said. Bugs from the same list
(lost workspaces after restarts, 502 on fetch, `[[code:…]]` outside Yard)
and workspace logos and read-only repositories were done in that round.

- **Ordered lists in note previews** — `1.` `2.` `3.` lists show as bullets
  in a note's preview on the canvas (each list item is its own block).
- **Folder previews in chat** — the file chips and hover cards of the chat
  also for folders: a list of the folder's files, each of which can be
  previewed.
- **Soft snapping on the canvas** — blocks snap to each other's edges and
  centres while moving and resizing, with the alignment lines drawn.
- **More custom blocks, on the roadmap first** — the roadmap block (parsed
  from an extracted file, refreshed by an agent) and Jira blocks; see
  "Ideas: the canvas for the whole team".
- **Canvas controls rearranged** — Select / Hand top left, zoom bottom
  right, "Create spec" and "Work" (renamed from "Start working") always
  centred at the bottom; "Link to project" leaves that bar.
- **Models per stage** — as Eye of Horus does: one model for writing the
  spec (Claude Opus, say) and another for the work (an OpenAI model),
  per workspace and per project.
- **Split into projects** — the "Work" / "Create spec" button becomes a
  split button (a secondary arrow with its own hover) whose menu has
  "Split into projects": the workspace agent reads the context and creates
  several projects, each with the context it needs. The split button goes
  into the design system.
- **A project from context alone** — the Create spec text is required only
  when nothing is selected or on the canvas; otherwise the context is
  enough, and the agent asks when it is not.
- **Full Markdown in notes** — tables and the other Markdown forms the note
  editor does not take yet.
- **Schema blocks, next steps** — a `→ users` tag does not jump to the
  `users` table yet, and nothing draws the tables as a diagram. Outside Yard
  (a spec in a pull request on GitHub) the block reads as its fence's lines.
  A schema is not read from the repository's own schema file (Drizzle,
  Prisma, SQL); agents copy it by hand.
- **The PATH line on every install** — the Unix installer already prints
  the `export PATH=…` line when the folder is not on `PATH`; check the
  Windows installer and `yard update` do the same.
- **No admin panel in the public docs** — remove the instance-admin parts
  (`/docs/api` "Instance admins", the admin key scope) from what users read.
- **A homepage header that stays** — `MarketingNav` is `sticky`; find what
  stops it staying at the top of the homepage (a scrolling parent) and fix
  it.
- **Context in sent messages, the rest** — mentions are chips now (`@file`
  and `@Name` in the text, `[[block:…]]` and the other references in
  replies), what a message was sent with is a chip row grouped by kind, and
  a chip shows a card on hover (`MentionChip`, `MessageMentions`,
  `MentionPeek`, `apps/web/src/lib/chat/mention-peek.svelte.ts`). Still
  open: pictures sent with a message as a horizontal strip of thumbnails;
  the blocks of a project's own canvas are not held by the chat panel, so
  their card has no preview and a deleted one is not marked missing (only
  the workspace canvas's are); the chat composer does not offer `@Name`
  (only the comment field does), so a person pill appears only when the
  name is typed; replies in a subagent's thread draw references as their
  label.
- **One health status in the canvas footer** — replaces "API … ms ·
  runner … ms": one indicator whose card has tabs (runner, latencies,
  more). Same as "One health indicator…" (126).
- **Live cursors** — cursors now glide and others see blocks move during a
  drag. Still open: showing a cursor for a moment after it leaves, and two
  sessions of the same person (the list filters out your own user id).
- **Dragging seen by others** — moves are live and eased now. Still open:
  the dragged block dimmed and locked for others ("being moved"), live
  resizing and connector drawing, and Esc cancelling the drag.
- **Who made what** — blocks show their maker's colour once two people made
  blocks (`byId`). Still open: per-block edit history ("last edited by"),
  and more than six person colours.
- **No page zoom in the app** — pinch and browser zoom must not scale the
  app's chrome (the canvas has its own zoom).

## Next: delivery, keys, admin and the fleet

Asked for by the product owner on 2026-10-03. Each entry says what it is,
why, a design sketch, what it needs first, and what is still open. Ideas
taken from Eye of Horus are described in [eye-of-horus.md](eye-of-horus.md).

### Hosting on runners

Hosting is a feature of a runner, turned on in its settings, with domains
proven by a DNS TXT record and free names on the public edge (`yrd.sh`)
reached by a tunnel or by proxy. Built; what is left is steps 144–149 and the edge items above,
the `yrd.sh` operations tasks, and the manual check (140) below. The design is
in [hosting.md](hosting.md).

## Next: the workspace, reworked

From the product owner's list of 2026-10-03. Each entry is a planned item under
"Planned" above (steps 116–130), which says what to build; here is why and
what is still open.

- **Block handling (116–120)** — *built: icons and the "…" menu, the
  preview switch, copy and paste (same workspace fully, notes, links and
  groups across workspaces), the Add menu and the mode icons; still to do:
  the extracted-file block from a repository drag, and copying files
  between workspaces.* The block action bar gets icons for the
  quick actions (Expand, Open in Files, Ask AI, Delete) and a "…" menu for
  the rest; any block's preview can be turned off so it shows only name,
  path and size; blocks are copied and pasted (also between workspaces); a
  dropped file shows its path, and one dragged from a repository's clone or
  a project's worktree becomes an extracted file linked to that repository;
  the toolbar shrinks to "Add" (Note, Link, Repo, Group) and Upload; Select
  and Hand get pointer-shaped icons. *Open:* how a paste into another
  workspace on another runner moves the files (through the bucket, or
  runner to runner as moving a workspace does).
- **Nested canvases (122)** — a group is a small canvas that can be panned
  inside its frame and opened full size (with a big centred header naming
  it); blocks move in and out by dragging. The model already has `parent`;
  what changes is the rendering and a second camera per group. *Open:* the
  depth limit (groups in groups stay refused, as today).
- **A hub at 0,0 (123)** — a fixed card at the centre with the workspace's
  projects and stages, hosted apps, runner health, quick actions and
  guides; not a block (not selectable, movable or deletable), and anything
  list-like opens as a menu or dialog, never as blocks. *Open:* what a new,
  empty workspace's guides say, and whether a person can hide it.
- **Getting back to the canvas (124)** — full-screen views get their own
  "← Canvas"; the project header's "← Workspace" stops being the way back,
  because pressing it closed the project when people meant to leave a file.
- **Footer: health and history (126)** — the separate API and runner
  latencies become one health indicator with a popover of the details, and
  a History button lists the canvas's undo and redo steps (yours and
  others'), where any step can be undone or the canvas taken back to it as
  a new step. *Open:* how far back the history reaches beyond the session
  (the workspace's history commits are the natural limit).
- **Switching agent accounts (127)** — falling back to another signed-in
  account of the same agent is in step 110. Next: when the chat's account is
  signed out or out of usage, offer to continue under the other account (a
  new turn that re-reads the chat as text and loses the agent's own
  context, the same notice as writing into someone else's chat), or for a
  usage limit to wait and send when it resets. *Check first:* the dev API
  ran a build from before step 110 when this was reported.
- **Merging projects (128)** — two or more projects merged into a new one:
  their branches merged per repository, their canvases and files combined,
  and a chat seeded from theirs so its agent finishes the merge and writes
  one spec; what does not merge goes to the conflict review (step 115).
- **Agents that take turns (129)** — a per-file queue on the runner so
  agents working in one workspace apply their changes in order against the
  version they read, merge what does not overlap, and pause on a file with
  a conflict until it is settled, instead of overwriting each other. Aimed
  at 2–3 agents on one file; dozens on one file is out of scope. *Open:*
  how an agent CLI is told to pause and re-read (a tool result, or ending
  the turn with a "waiting" state that resumes), and whether the queue also
  covers repository worktrees or only workspace files.
- **Sheets (186)** — done: spreadsheet-style tabs under the workspace
  canvas, each sheet a document of its own (Creative, Dev, Leadership…). A
  block can be shown on other sheets as a mirror (same block, its own place,
  turned off per sheet), the chat and Create spec take their context from the
  sheet that is open, and a board (with every tab of it, not a single tab) can
  be restricted to some people. Sheets
  are the workspace canvas's only: a project keeps one canvas. They are meant
  to fit Nested canvases (122) and Org contexts (130): an org context could
  be a sheet shared by many workspaces. *Open:* keeping a restricted board's
  files from the workspace's own agent and terminals (separate box users per
  board), history and undo per sheet, comments anchored to a sheet.
- **Org contexts (130)** — the global, org-scoped contexts come back: a
  canvas of blocks and files kept by the organization, added to any number
  of workspaces as a nested canvas, kept in step everywhere (also across
  runners) with a few seconds' delay. *Open:* where the source of truth
  lives (the org's bucket, with each runner holding a copy, needs storage
  set up; without a bucket, the runner of the first workspace that uses it),
  and who may edit one.

## Next: in the product

- **Boards: the API is looser than the sidebar for rename and move.**
  `PATCH /v1/boards/{id}` takes `name` and `position` from anyone who may
  edit the workspace, while the sidebar offers Rename and Move only to
  workspace owners and whoever made the board (as the route's own comment
  says). `icon` is held to that line; `name` and `position` are not yet.
- **Honest done, what is left.** A tick made by editing spec.md by hand (not
  with `yard criteria tick`) is not stored on the API, so a runner that
  rebuilds spec.md from an older state still loses it. GitHub's
  `ready_for_review` / `converted_to_draft` webhooks are not read: a draft
  marked ready (or turned back) on GitHub shows in Yard after the next pull
  request sync. A pull request someone marked ready by hand is never turned
  back into a draft when criteria open again; only its "Open criteria"
  section comes back.
- **Organization-wide agent keys** — the same key account, owned by the
  organization and used by members who have none of their own (needs a
  policy for who may spend it).
- **Resuming an agent's own session** — turns are self-contained today (the
  prompt carries the conversation). Keeping the CLI's session files per
  chat and account would give agents their full tool history back.
- **Spec review** — approve or reject each AI change to the spec.
- **One hotkey registry** — the workspace binds ⌘K / Ctrl+K (the command
  palette) through a minimal registry (`apps/web/src/lib/hotkeys.svelte.ts`,
  `KEYS` in `hotkey-match.ts`) kept API-compatible with PR #77's. When the
  two meet: one registry, the `?` shortcut sheet listing it, and the canvas,
  terminal and editor keys moved onto it. The organization pages could then
  reuse `AccountMenu` and the palette too.
- **Two `e2e/workspace.test.ts` journeys fail on `main`** (seen 2026-10-05):
  "Archive from Settings…" never finds the `ARCHIVED` section on the list,
  and "moving a block shows 1 unsaved…" often finds an extra
  "Autosave · 1 change" between Baseline and the move.
- **"Reconnecting to the runner" on a running turn** — a turn whose link
  dropped keeps running and is picked up again when the runner is back, but
  meanwhile the chat shows it working with no progress.
- **Chat** — renaming chats and reopening closed ones (chats per person, with tabs, are step 114; dictation, `/` commands and `@` files are step 168; several chats of one's own, closing and clearing are step 175).
- **A finished project's own chat and files, read-only** — a finished
  project opens from Done with its spec, criteria, worktrees, context and
  what it made, read from the archive on the runner
  (`GET /v1/containers/{id}/archive`); its chat and its files are reachable
  again only after reopening, and the page needs the runner online (the copy
  in storage, `files/.archived/<slug>/.yard/snapshot.json`, is not read yet).
- **The project page, left open** (`apps/web/src/routes/(app)/[org]/w/[workspace]/c/[container]/+page.svelte`):
  files uploaded to a project are only in its Files view (the old Context tab
  listed them, with upload and drop); a block an agent made inside a project
  can no longer be taken into the workspace from the page ("Take into
  workspace" was an action on the project's board, which is gone;
  `CanvasState.takeSelection` and the runner side are still there); the
  place each block of a finished project was on is not kept in the archive; which sections are folded is not
  remembered across visits.
- **File blocks that follow their file** — a block keeps pointing at a path
  after the file is moved or copied elsewhere; a `source` on file blocks
  would let moves carry the blocks with them and stop repeat copies.
- **Conflict review for edits made while the runner was away** — they are
  held, applied after a history commit, and can be undone as a whole; a view
  of what they changed, block by block, would let a person keep some.
- **Integrations** — Account → Integrations and Settings → Integrations
  exist (step 169): a service connected with a person's or an
  organization's own key, sealed and checked with the service first, a
  person's key before the organization's. Mistral (dictation) is the first.
  Next on the same pages:
  - *More keyed services* — OpenAI, Deepgram or ElevenLabs as other
    speech-to-text engines; Luma for image and video generation; an
    instance-wide default key set by the instance admin.
  - *OAuth connections* — Linear, Jira, Slack, Google Drive, Figma, Notion,
    Sentry: a sign-in instead of a pasted key, per person or per
    organization, with the tokens refreshed and sealed like GitHub's.
  - *Agent tools* — MCP servers (a URL or a command run in the box, with
    secrets passed per turn), plugins and skills that an organization
    enables for its agents, and a person or a workspace narrows.
  - *Per workspace* — which of the organization's integrations a workspace
    may use, and who may spend a shared key (a monthly cap, usage on
    Settings → Usage).
  - *Webhooks out* — tell Slack or a URL when a project finishes or asks a
    question.
  Agents can already say an integration is missing and offer to suggest
  it. See "Ideas: the canvas for the whole team" for Jira, Drive and Figma.

## Ideas: the canvas for the whole team

Ideas from the product owner on 2026-10-03, not yet planned in detail. They follow from treating a workspace as the team's
board (engineering, design, leads) and not only as a place to start agents.

- **More block types** — a kanban board, a backlog of tasks, and similar
  structured blocks that live on the canvas next to notes and files, and
  that an agent can read and update like any other block. More custom
  blocks follow the same pattern as the roadmap block below: a view over a
  file in the workspace (a changelog, a decision log, a table of open
  questions, a release checklist), which a person or an agent fills in and
  refreshes, and which can be selected into a project like a note. *Open:*
  whether a board's cards are blocks themselves (so they can be selected
  into a project) or rows inside one block, and whether every custom block
  is built into Yard or a workspace can describe its own (a file, a schema
  for what is parsed out of it, a layout).
- **Roadmap block** — a block that shows a roadmap (phases, items, their
  state) parsed out of a file that was extracted onto the canvas, such as
  a repository's `docs/roadmap.md`. A regular file is parsed by its
  headings and lists; one that has no such shape is read by an agent, which
  writes the structured form the block draws. **Refresh with AI** runs that
  agent again when the file or the work behind it has changed, and shows
  what moved since the last refresh. The file stays the source: the block
  is a view of it, and it can be selected into a project like any
  other block. *Open:* where the parsed form is kept (beside the file, or
  in the block), whether editing an item in the block writes back to the
  file, and whether a refresh is a normal chat turn (so it shows up in chat
  and costs what a turn costs) or a job of its own.
- **Jira as live context** — connect a Jira project and show its issues on
  the canvas, kept live, without Yard becoming a tracker itself. An issue
  block can be selected into a project like a note. As a custom block this
  is one of several: a single issue, a board or sprint, and the result of a
  saved filter (JQL), each with its status, assignee and a link back to
  Jira, so an agent gets the issue text and its comments as context and a
  finished project can be linked to the issue it came from. The connection
  itself is an organization integration (see "Integrations" above).
  *Open:* read-only or two-way (moving a card in Yard moves it in Jira, a
  project that finishes comments on its issue), and whether Linear
  (already listed under "Needs another environment") shares the same
  block.
- **Linked files from Google Drive and the like** — a pasted Drive (or
  Dropbox, OneDrive) link stays a link with a preview until someone or an
  agent needs the contents; then the file is fetched through the
  integration into the workspace. *Open:* whether a fetched copy stays in
  step with the original, and whose account the fetch runs as.
- **Figma the same way** — a Figma link shows a live preview of the frame
  and can be pulled in as images (and its text and structure) when an
  agent needs it. Extends the "Figma frames as context" item below.
  *Open:* what the Figma API allows on each plan.
- **Custom roles and what each can reach** — today a person is an org
  owner, admin or member and a workspace owner, editor or viewer
  (`packages/shared/src/roles.ts`). Custom roles would say what each kind
  of member can touch: engineering gets the repositories, terminals and
  agents; a creative role gets the canvas and the assets that come out of
  a repository (images, copy, design tokens) without code or GitHub
  access. *Open:* how "assets from a repository" are defined (a path
  allowlist per repository, or files someone has explicitly extracted
  onto the canvas), and how this combines with workspace sharing.

## Left open after checking against Eye of Horus

- Sessions a person can list and revoke (keys survive a password change
  today; an admin's "sign out everywhere" does revoke them).
- The CLI sign-in page showing where the request came from (address, time),
  against device-code phishing.
- Estimated cost for agents that report none (Codex), and AI budgets.
- Copying objects between buckets reads each one whole into memory (a
  presigned PUT needs its length); files deleted during a move are not
  deleted in the new bucket.
- A move between two online runners that is cut short copies again from the
  start; a large home over a link that keeps dropping never finishes. Resume
  from the last acknowledged chunk instead (the source would have to keep the
  archive it packed, since `tar` does not repack byte for byte).
- During one move (2026-10-05) both runners lost the API for about eight
  minutes ("Expected 101 status code", each attempt hanging some 90 s) while
  the source machine was at 99% CPU. Find out whether the API or its proxy
  stalls under the copy relay (every chunk is base64 in JSON through the API)
  or under load on a shared host, and consider packing at a lower priority
  (`nice`) on the source.
- A workspace being moved shows as "setting up"; say "moving to <runner>,
  read-only" instead, with the canvas and files still readable from the old
  runner (it serves reads while frozen; the API refuses them because the
  workspace is not ready).
- The check after a move reads every file on both runners for its sha256, so
  a large home takes about as long to check as to copy. Hash while packing and
  unpacking instead (the target can hash what it writes).

## Later: worth taking from Eye of Horus

Smaller things Eye of Horus has that Yard lacks, each described in
[eye-of-horus.md](eye-of-horus.md): an audit log with redacted payloads;
sessions a person can list and revoke; org webhooks signed with HMAC and
retried with backoff; Web Push notifications with a push-only service
worker; AI spending budgets per org with a soft warning and a hard stop; a
password breach check (k-anonymity, fails open); in-app changelog; and
skill packs installed per user, org or instance.

## Needs another environment to build or prove

These cannot be finished from a machine without root, Docker or the outside
service; they are listed so they are picked up where those exist.

- **Runner writes as the workspace user** — drop privileges for canvas file
  writes instead of checking paths as root (see security.md). Needs root on
  Linux.
- **Prove per-member uids on a Docker runner** — run
  `sudo bun run scripts/check-runner-isolation.ts` on a Linux runner with
  Docker: as member B, member A's turn environment, credential directory and
  `yard` requests must fail with EACCES, and two members must edit one shared
  file. Written without root or Docker; never run yet.
- **Member homes on a workspace move** — `<home>.members/` (each member's
  `$HOME` and dotfiles) is not in the workspace export or archive, so a
  workspace moved to another runner starts with empty member homes.
- **Live view** — stream a project's display (noVNC) into the app. Needs the
  Docker box image with its virtual display.
- **Hosting and the public edge** — proving it needs a host with a public
  IP and a wildcard domain, and for the edge `yrd.sh` itself (see the manual
  check 140 below and [hosting.md](hosting.md)).
- **Integrations** — Luma (image/video generation), Figma frames as context,
  Linear issues. Each needs an account with the service.

- **Scale-out API** — first part built (`CLUSTER=postgres`: a process
  registry, runner calls forwarded to the process holding the runner, hub
  events on every process through `LISTEN/NOTIFY`, periodic jobs under
  advisory locks; see deploy.md → One API process, or several). Still to
  do: forwarding streams (terminals, agent turns, sign-ins, live documents),
  presence across processes, and moving one-time values and pending
  uploads into tables. Needs a multi-instance deployment with a real
  Postgres to prove.

- **Merge queue against real GitHub** — built and tested with the stand-in
  GitHub (`apps/runner/src/merge-queue.test.ts`). Still to prove on a real
  App: the queue's CI wait with the new `Checks: read` and `Commit statuses:
  read` permissions (and the `check_suite` / `status` webhooks waking it),
  and a pull request GitHub calls conflicting while `git merge` of the base
  is clean (pushed without an agent; the stand-in cannot produce that case).
  Left for later on purpose: reordering the queue, letting the agent fix a
  failing build, and choosing which checks count.

- **Git LFS project setup on a Windows direct runner** — a report from a
  Windows direct-mode runner (0.51.0, Godot repository of 2.5 GB in LFS):
  setup failed with "Git LFS is missing" while git-lfs worked in PowerShell.
  0.55.0 checks worktrees out with the LFS filter off, then runs `git lfs
  pull` with credentials, finds git-lfs from the registry `Path`, says which
  LFS failure it was, and shows git's command and output under the setup
  error's Details. Still to prove on that Windows machine: setup succeeds,
  or the Details name the real cause.

- **Merge queue and GitHub's API limit** — the queue waits for the reset
  instead of failing, reads each pull request once per step and wakes only
  for webhooks about the front item. Still open: conditional requests
  (ETags) on `/pulls/{n}` (a 304 does not count against the limit), the
  queue calling as the GitHub App installation instead of the user, and the
  "limited until" being kept per API process rather than shared.

## Still to verify from earlier phases

Docker driver and box image, host POSIX mode, a real bucket, a real GitHub
App, real agent CLIs end to end, GPU and the virtual display, the compose
install, direct mode as root, self-update through a service manager, and the
terminal resize fix on macOS: all under "Needs a manual check" below,
each with the command to run.

## Needs a manual check

### Round of 2026-12-06 — the docs hub, the phone's bottom bar, a mod's kind everywhere

- **Push notifications for questions and approvals (mobile plan).** Not built: Web Push needs VAPID keys, a new secret, which was not added without asking. The manifest and icons are in place, so the app installs; add the keys, a service worker and a subscription endpoint, then send on an agent's question and a draft waiting for approval.
- **The phone's bottom bar in a browser.** `e2e/mobile.test.ts` ("a phone's bar along the bottom") taps each of Home, Inbox, Everything, Chats and Search at 390×844; it passes with the rest of `e2e/mobile.test.ts` and `e2e/chat-dock.test.ts` (8 of 8). On a real phone, check the bar sits above the home indicator (`--safe-bottom`) and does not hide the chat field.
- **A mod's kind dropped on a sidebar row.** Into a chat it works; onto a project, doc or prototype row it is refused, because those kinds' `accepts` lists (`packages/shared/src/entity/builtin.ts`) name only Yard's kinds. Decide whether a project takes any contextual kind.
- **"The whole workspace" as default context in a workspace chat.** The setting is applied only to a project's chat (`engine.ts` around the default-context branch); `features/chat.md` and `features/account-preferences.md` describe it for every chat.
- **Journeys still written for the old sidebar.** `sidebar-rail`, `sidebar-panes`, `sidebar-steady`, `walkthrough`, `drops` and `redesign-criteria` look for the Runs section (`[data-nav-kind-section='runs']`), the Pinned fold and a Projects place row, which the new sidebar dropped (Monitors, Apps and Pinned are in More now). `mobile` and `chat-dock` were brought up to date; point the others at More and Everything.
- **Phone screenshot pass (390×844, light).** 328 of the 332 non-marketing phone targets pass with no horizontal scroll and no tap target under 44px. The four that do not are `action-form`, `action-workflow`, `action-tool` and `action-versions`: their demo actions (`act_menu`, `act_publish`) exist only in the capture mocks, so the action chat's `POST /v1/actions/:id/chat` (`apps/web/src/lib/actions/action-chat.ts`) answers 404 and logs a console error. They need the demo actions seeded, or that call mocked. Twelve targets are now `only: "desktop"` (each says why in `targets.ts`).
- **`container-criterion-skipped` not reached in either size.** The seeded project's scripted agent meets every criterion, so none is open to skip. It needs a seed with an open criterion.
- **Connect a machine's default.** `apps/web/src/lib/runners/connect-machine.svelte.ts:49` chooses its way in the constructor: if the releases have not loaded yet, it picks the command line (Windows or Unix) and stays there even when the releases then offer the desktop app. Minor; not changed.
- **Docs pages flagged by `bun run check:docs`.** 18 older pages cover code changed after their `updated` date; read each against its code and bump the date.

### Round of 2026-12-04 — Tauri desktop apps in the box

- **A Tauri app in the rebuilt box image.** No Docker where this was built, so the image was not rebuilt. Rebuild it (`docker build -t yard-box:latest docker/box`) and, in a project box: `cargo --version` and `rustc --version` work as the workspace user; `pkg-config --modversion webkit2gtk-4.1 gtk+-3.0 libsoup-3.0 librsvg-2.0` prints four versions; `echo $CARGO_HOME` is `$HOME/.cargo`. Then in `apps/desktop`: `DISPLAY=$(yard-display) bunx @tauri-apps/cli@2 dev` opens the window and `yard-shot screen` shows it (try `WEBKIT_DISABLE_DMABUF_RENDERER=1` if it is blank). Note the image's new size in `apps/runner/src/deps/check.ts` (estimated there as about 5 GB).

### Round of 2026-11-11 — Undo after a bulk delete

- **Built:** no confirm for Delete on the Files list's bar (desktop and phone), the sidebar's selection (docs, prototypes, sheets) and a sheet's Remove from sheet; the toast offers Undo for 10 s (held while pointed at or focused), ⌘Z/Ctrl+Z while it shows (`apps/web/src/lib/state/undo-delete.svelte.ts`). Docs, prototypes and blocks are restored in their shared document; sheets and uploads are a delayed commit (no restore without a migration or runner work: a sheet's delete drops its row and archives its files, an upload's is `rm`), so other viewers still see them for the 10 s, and a tab killed without `pagehide` leaves them undeleted.
- **Still open:** a real restore for sheets (soft delete with `deleted_at` + an unarchive on the runner) and uploads (a trash folder the runner empties); a project's Close keeps its confirm (it does not delete); a single file deleted from the Files tree's row menu still asks. By hand: ⌘Z on a Mac, a screen reader announcing the toast, and the sidebar Uploads tree hiding an upload while its delete waits (only the Files list hides it now).

### Round of 2026-10-21 — Work as a place, and the project strip on a prototype

- **Covered by `e2e/prototype-project.test.ts`**: the quiet strip, Link to a project, the in-project strip, the breadcrumb through Work, the sidebar's marks, Start work, and the rows under Work (hover card, Pin, a drop that attaches, Ctrl-click with the selection bar). Still by hand: the "2 projects" menu and the done-only strip in the real app (seen in `/design-system` only).
- **Journeys whose selectors changed but that fail on main before reaching them**: `frame`, `mobile`, `work-dock` and `prototype-page` (the composer has no `[data-work-dock-add-doc]`, and `/:org/w/:workspace` opens Home, so `CANVAS_READY` never comes). Rerun them once those are fixed.

### Round of 2026-10-19 — actions for several selected projects

- **Push, Open PRs, Start, Stop and Close from the selection bar** (sidebar and Projects page, `project-bulk.svelte.ts`). Push and Close from the sidebar are covered by `e2e/merge-queue.test.ts`. Open PRs against real GitHub, Start/Stop with real agents, and the bar in the phone drawer at 390×844 were not checked. Not offered in bulk yet: **Merge PRs** and **Delete** (only one project at a time, from its row menu).

### Round of 2026-10-16 — the agent in a terminal (187)

- **Real Claude Code in the terminal.** Tested with the scripted agent (`apps/runner/src/agent-terminal.test.ts`, `e2e/agent-terminal.test.ts`) and the real CLIs' transcripts as fixtures; no Claude account here. Signed in with a real account: run a turn in a chat, choose **Open in terminal**, and check the TUI opens without its theme or terms screens, knows the earlier turn, that a typed prompt and its tool steps show in the chat within 2 s, that a chat message is typed in and answered, that Ctrl+C twice ends it with "Terminal session ended", and that the next chat message remembers what was typed.
- **Real Codex in the terminal.** The same with a Codex account (`codex resume <id>`). The Codex fixture was written by the real CLI against a local stand-in for the Responses API, not a real account.
- **Pastes in a real Claude Code transcript.** Claude Code 2.1.302 records a paste as `<pasted_content id="…">…</pasted_content id="…">` (read from the CLI's code; it is behind a rollout flag, and this box's CLI writes no transcripts), and the runner unwraps it (`unwrapPastes`, `__fixtures__/claude-transcript-paste.jsonl`, written by hand in that format). With a real account on a runner from 0.36.1: send a chat message in terminal mode and check the chat shows it once, as sent, with no `<context>` or `<message>` text; paste a few lines into the TUI and check the chat shows them without the tags. Then replace the fixture with the real CLI's transcript.
- **Taking over a real sign-in.** Start a Claude and a Codex sign-in, choose **Open terminal**, type into it before the automatic driver finishes, complete the sign-in by hand, and check the account is saved.

### Round of 2026-10-13 — a new compose file named on the Runners page

- **A runner deployed from an older `runner-compose.yml`.** Unit-tested: `composeFileVersion` (`apps/runner/src/config.test.ts`), the served file's version (`apps/api/src/lib/runner-dist.test.ts`) and `runnerComposeNotice` (`apps/web/src/lib/state/runners.test.ts`); no Docker here. On a compose host (Coolify, plain `docker compose`): a runner deployed from a file without `RUNNER_COMPOSE_VERSION` shows "New Docker Compose file: version 2, this runner was deployed from version 1" with a link to the file; after redeploying with the new file the notice is gone. A runner installed with the shell installer never shows it.

### Round of 2026-10-13 — sixteen feedback entries: docs, chat, projects, agents and the canvas

- **Provider identity with the real agent CLIs.** The email an account is signed in as was read from fixtures only: Claude's `.claude.json` (`oauthAccount`) and Codex's `auth.json` (the id token). Sign in with real Claude Code and Codex accounts and check the email under each account in Account settings → Agents and in the chat's usage popover ("Claude 2 · x@example.com").
- **The wrong-account refusal with real providers.** Sign an existing account in again as a different Claude or Codex account: it must be refused with "Signed in as x@…, but this account is y@…. Add it as a new account instead.", and the old credentials must still run turns afterwards.
- **Reference images for a prototype with a real agent.** Only the prompt and the scripted questions were tested. With Claude Code, start a prototype with no context, choose "Find reference images for me to approve", and check that candidates land in `uploads/refs/`, the approval question shows them as picture options, the block reads "Needs your answers" with Answer opening its chat, and the build starts only after approving.
- **Homepage pictures in both themes on the deployed site.** The hero (the doc view) and the "How it works" steps (spec, report, git) were captured locally; look at them on the deployed site in light and dark, at desktop and phone widths.
- **The bottom tab strip on a canvas** (`?canvas=1`, investigation tabs) with a floating chat panel at narrow widths (the strip must stop short of it) and with many tabs (overflow, menus opening upwards near the bottom edge).
- **"Merged" after a real GitHub merge webhook.** Derived from the pull requests' state and tested with stored state only: merge every pull request of a done project on GitHub and check the sidebar, the toolbar and Settings → Projects turn to "Merged" without a reload; with one of two merged it must read where the other stands ("PR open", "Mergeable"…), not "Merged".
- **The report block with a real agent's report pictures.** Check that a real agent's first report puts the large report block beside the project on its board and on the project's canvas, that its pictures (`uploads/x.png` from the task directory) load, and that a later report updates the same block.

### Round of 2026-10-13 — updating a busy runner, closed chats, the prototype viewer's zoom

- **Update when idle on a real service.** Tested with a stand-in install (`apps/runner/src/runner-update.test.ts`). By hand: start an agent turn on a 0.30.0 runner run as a service, choose Update → Update when idle on the Runners page; the row says "Updates … when idle"; once the turn ends the runner installs and restarts (`update_pending_installed` in its log). Restart the runner while it waits: the wait is dropped (it is kept in memory only) and the row no longer says so.
- **A runner older than 0.26.0 while busy.** The dialog should say it can't list what runs and offer only Stop and update.

### Round of 2026-10-11 — box tools that follow the runner, a prototype's picture to look into

- **Tools copied into a box from an older image, on a Docker host.** Unit-tested with a stand-in Docker (`apps/runner/src/box/docker.test.ts`); `docker cp` itself did not run here (no Docker). With a workspace box running, update the runner (or build `yard-box:latest` from an older checkout and start a box from it), then open a terminal in the workspace: the runner's log has `box_tools_updated`, `yard-canvas` with no arguments lists `spec` and `prototype`, `ls -l /opt/yard` shows the files owned by root with `yard-pty.py` and `askpass.sh` still executable, and `cat /opt/yard/.context` matches the image label a fresh `yard runner setup --rebuild` gives. Check it also on a rootless Docker and on Docker Desktop (Windows paths in `docker cp`).
- **A command that is new by name still needs the image.** Only the files in `/opt/yard` are replaced; the wrappers in `/opt/yard/bin` and the links in `/usr/local/bin` are made by the Dockerfile. A tool added under a new name should be reachable without them, or the copy should make the wrappers too.
- **`yard-canvas prototype` without `--block` and several empty prototype blocks.** With exactly one block waiting, the command fills it; with two or more it still adds a block, and the waiting ones stay on "Working" until their own chat answers.
- **The zoomable picture in a browser.** `bun run capture --target design-system-prototypes` at 1440×900 and 390×844 and the `prototypes` journey cover the buttons and the double click. By hand: a pinch on a trackpad and on a phone, Ctrl or ⌘ with the wheel, dragging a zoomed picture, and that a plain wheel over a fitted picture still scrolls the review.

### Round of 2026-10-13 — row menus on the Files page: delete, copy path, remove a repository

- **Not built.** Rename is not in a row's menu yet, nor a multi-select delete in the tree (the store already deletes several paths at once). Deleting has no Undo: the workspace history keeps saved versions of the workspace's own files, a project's files have only git.
- **Remove from workspace…** on a repository's row goes through the same `DELETE /v1/workspaces/{ws}/repos/{id}` as before; the blocks of the repository stay on the boards and add it back when someone opens them. By hand: remove a repository a project works in (the toast must carry the refusal), and with the Files page open in a second browser (the row must go there too, on `git.changed`).

### Round of 2026-10-11 — repository files on the workspace's Files page

- **Repositories in the Files tree, read-only.** Not run here: `bun run capture --stack --target workspace-files,workspace-files-repo` at 1440×900 and 390×844 next to `prototypes/onboarding-and-changes/round-1/shots/repo-files.png`, and the journeys (`code` has the new one, `code-files-repositories`; `files`, `chat`, `workspace` and `prototypes` use the same tree). By hand: unfold a large repository (the list is one request for the whole repository, cut off by the runner at its cap, which the tree says), read a Markdown file with relative pictures, a picture, a binary file and a file over 2 MB; "Add to canvas" with the repository's block on a second board tab (the block must land beside it there and "Show on canvas" must open that tab), and with two people adding the same file at once.
- **The Files page still has the workbench's "Files | Search" tabs and file tabs**, which the prototype does not draw: the workspace's own files are still edited there, with search across them (⌘/Ctrl+Shift+F) and open-by-name (⌘/Ctrl+P). Search across the files' text covers the workspace's own files only; searching a repository's text is in its explorer on the board and on its page (**Files** → **Search**, ⌘/Ctrl+Shift+F). A hit on the repository page marks its line in code files only: Markdown and plain text open at the top.
- **"Find a file" matches names, not text**, and ranks each place on its own (the workspace's files, then each repository): there is no one list ranked across all of them.
- **A repository file has no address of its own yet.** `?root=repo:<slug>&path=…` opens one (what `fileHref` already made for a reference clone), but picking a file in the tree does not put it in the address, so a reload goes back to the workspace's first file. The same is true of the workspace's own files.
- **Lines of a repository file cannot be picked on the Files page**: "Add to canvas" takes the whole file. Picking lines is in the repository's explorer.
- **Other git hosts.** "Open on GitHub" builds a github.com address from the repository's name: every repository is a GitHub one today.

### Round of 2026-10-11 — organization settings as a dialog

- **Organization settings dialog.** Not run here: `bun run capture --stack --target org-settings-general,org-settings-members,org-settings-storage,org-settings-usage,org-settings-api-keys,settings-models` at 1440×900 and 390×844 next to `prototypes/onboarding-and-changes/round-1/shots/org-settings.png`, and the journeys that open it (`org`, `connections`, `frame`, `workspace`, `chat`). By hand: open it over a workspace from the account menu and Search, connect GitHub from Repositories while it is open over a workspace (GitHub must come back to that workspace with the section open), pay for a plan (Stripe comes back to `/{org}/settings/billing?checkout=done`, which must open Billing with the "Payment received" note), and rename the organization's URL with the dialog open over a workspace (it lands on the organization's home under the new URL, not back in the workspace).
- **Usage in the dialog** shows its totals three to a row (five did not fit the dialog's width); check the tiles and the containers table at 390px.
- **Capture targets** for organization settings still go to `/:org/settings/<section>` and so show the dialog over "All workspaces". A target that opens it over a workspace (as the prototype draws it) is missing.
- **The foot of the dialog** says "Each section saves its own changes" where the prototype reads "Saved": sections save on their own (Storage has its own Save button), and nothing tells the dialog when one is mid-save. A real "Saving… / Saved" needs the sections' models to report it.

### Round of 2026-10-11 — one progress bar for a project

- **One bar on the row, the Progress card and the plan under the spec.** Not run here: `bun run capture` of the Projects page, a working project's page and its opened spec at 1440×900 and 390×844 next to `prototypes/onboarding-and-changes/round-1/shots/progress-sync.png`, and the journeys whose texts changed (`spec-flow`, `project-page`, `frame`). By hand, with a real agent that hands steps to subagents: edit `.yard/progress.md` so three steps in two phases are `[~]`; the row, the card, the plan and the line beside "Agent working" must all read "N/M steps done, 3 in progress" with the same green and blue shares, and both phases are open in the plan.
- **The agent's prompt does not ask for it yet.** `apps/api/src/lib/chat/prompt.ts` tells the agent to mark a step `[~]` when it starts it; nothing says to mark every step it handed to a subagent or left running in the background. Until it does, a real agent mostly shows one step in progress. `current_phase` in the file's frontmatter is still asked for and parsed, and nothing draws it any more: take it out of the prompt and the contract.
- **How many agents work on a project** is not on `Container`: subagents are only on a chat's turn (`ChatSubagent`). The row names the steps in progress ("Stored width, Journeys, Docs"), not "3 agents: …" as the prototype draws it. Adding a count of running subagents to `container.activity` would let the row say it.
- **A done project's row counts criteria while its Progress card counts steps** ("6/6 criteria done" beside "5 of 12 steps"). They count different things and say so, but it is the one place the two do not show the same numbers: decide whether the card should switch to the criteria once the project is done.
- **Home** ("In progress") still reads "4 of 9 steps done" for a to-do list too, without the steps in progress.

### Round of 2026-10-11 — the first steps of a new account, and what the agent reads when nothing is selected

- **The two steps and the Agent context tab.** Not run here: `bun test ./e2e/onboarding.test.ts --timeout 180000`, the journeys that sign up in the browser and now pass the steps with `skipOnboarding` (`auth`, `early-access`), and pictures of `/onboarding` (both steps) and Account settings → Agent context at 1440×900 and 390×844 next to `prototypes/onboarding-and-changes/round-1/shots/onboarding-appearance.png` and `onboarding-context.png`. `/onboarding` has no capture target yet: every seeded person has the steps behind them, so a target needs an account of its own.
- **Existing accounts after the migration.** `0059` adds `user.onboarded_at` with the default `now()`, so every row there is gets a date and is never shown the steps. By hand on a copy of a real database: migrate, sign in with an old account (the app opens), then sign up a new one (the steps come up once).
- **The whole workspace with a real agent.** The list is one line per block of every tab the sender may open, with no note inlined. Send a message with nothing selected on a workspace with a few hundred blocks and check that the agent opens the files it needs rather than stopping at the list, and how long the prompt gets.
- **Not built.** The choice applies to chat messages a person sends. "Write spec" and "Start work without a spec" with nothing selected start from the instructions alone, whatever the account says. (Sidebar pins are never context: the work composer adds none of them by itself.) The other pages of a workspace (Files, Monitors, Projects, Apps) follow the board's setting, since their chat is the same workspace chat.
- **The context line of a project waiting for an answer.** A message in a project whose agent is waiting for an answer continues the work only when the question came from a work turn (`modeFor`); the page is not told which kind of turn asked, so with "Only the spec and what I select" chosen the line says "Whole project" for every waiting project. Exact would need the kind of turn a message will become on `Container` or the chat.
- **The GitHub sign-up path.** `POST /v1/auth/github/signup` makes the account with the steps still to come, like the form does; only the form is walked in a browser journey.

### Round of 2026-10-13 — feedback in bulk, done when its project starts

- **Done when its project starts, with a real agent.** On the Feedback page, **Start work** on an entry with a repository ticked: once the project's worktrees are set up, the entry reads **Done when <you> started <project>**. With a repository that cannot be checked out, it stays **Seen**. Covered on the API by `feedback-inbox.test.ts` with the scripted runner.

### Round of 2026-10-11 — a workspace's feedback

- **The connection in a browser, as an instance admin.** On a deployed instance with items in `/admin/feedback`: under "Also send to a workspace", choose another workspace while one is connected and **Move here**: the dialog says it stops arriving in the old one, and new items arrive only in the new one. Send one with the Feedback button: it is in both inboxes. Mark it done in the workspace and see it done on `/admin/feedback`, archive it there and see it under Archived in the workspace. Connect, the toast, "Open in workspace", Move here and Disconnect are covered by `e2e/feedback.test.ts` (`feedback-admin`); what a move does to the old workspace's entries is covered on the API by `feedback-inbox.test.ts`.
- **An entry's actions with a real agent.** On the workspace Feedback page, **Write spec** and **Start work** on an entry with a repository ticked and a model chosen: the agent's first message is the entry's text, and the entry lists the project. **Prototype** with blocks from two tabs: the block is made on the tab with most of them. `e2e/feedback.test.ts` (`feedback-actions`) covers the work composer opening from an entry, the links and New becoming Seen with the scripted agent.
- **The hosted form on a deployed API.** Open a published form's link on a phone and in dark mode, send with an invalid email address (the form comes back with what was typed), then send eleven times from one address: the eleventh says "Too many messages from here". Behind a proxy, check the limit counts the visitor's address, not the proxy's.

### Round of 2026-10-06 — merge queue, honest status, box resources and tools, sandboxed Docker, canvas structure

- **The merge queue with a real agent.** Queue two projects that change the same line, answer nothing, and let a real agent (Claude Code, Codex) resolve the second one: its item never reads "asked a question" unless that turn's own reply has a `chat-questions` block, also when an earlier question in the project's chat was left unanswered. The chat has one "PR #N … has conflicts" line per head commit, not one per GitHub recheck. Covered by `apps/api/src/lib/merge-queue.test.ts` with stubs, and the full-stack `merge-queue.test.ts` with the scripted agent. The conflict prompt gained a paragraph on numbered migrations; the captured CLI samples were not refreshed for it (no signed-in CLI where this was built).
- **Open criteria on real GitHub.** Open a pull request from a project with two of five criteria open (one marked `Open: blocked by base branch`): its description ends with **Open criteria** listing both, the blocked one marked; tick one in the spec and the section shows one within a refresh. The push line in the chat ends "· 2 of 5 criteria open". Covered by unit tests of `withOpenCriteria` and `gitEventText`, not against GitHub itself.
- **Box limits on a real runner.** In a project box with a 2-CPU, 4 GB limit: `nproc` prints 2, `free -m` shows 4096 total, `df -h /dev/shm` shows the set size, and the project's chat has one "This project's box has 4 GB memory, 2 CPUs and …" line, not repeated after a restart. A project override (Settings → Resources → Projects) restarts only that project's box. On a host with LXCFS, `/proc/meminfo` shows the limit too. Covered by `docker.test.ts`, `box-limits.test.ts` and `container-limits.test.ts`; `free` and LXCFS were not run in a real box here.
- **Postgres and local screenshots in the real box image.** Rebuild the box image and, in a project box: `yard pg start` prints a `DATABASE_URL` that `psql` opens and `bun run db:migrate` applies to; `yard pg reset` empties it; a box restart and `yard pg start` keep the data. `yard-shot file` and `yard-shot dir` were run here against Chromium and Postgres 18 binaries outside the image, not in a rebuilt box. Run `bun run e2e:changed --quick` in a box with 8 GB to confirm the `/dev/shm` launch path.
- **`yard feedback` with a real agent.** In an organization with **Let agents send feedback about the environment to Yard** on, ask an agent for something its box lacks (a GPU on a runner without one): it runs `yard feedback`, says so in one line, and the admin inbox shows the item as **sent by an agent** with the runner's details. With the setting off it offers the card. Covered by `box-feedback.test.ts` and `prompt.test.ts`, not with a real agent CLI.
- **A canvas map by a real agent.** Ask an agent to map a repository on the canvas: it writes a note per part, connects them with labelled arrows and lays them out with `yard-canvas layout tree`; the arrows draw with heads and labels, nothing overlaps, and zoomed out blocks keep their content. Covered by `store.test.ts`, `layout.test.ts` and `e2e/canvas-connectors.test.ts`, with a scripted agent. Connectors are stored in the canvas's `edges` map.
- **Docker inside containers on a Sysbox runner.** No runner with Sysbox was available where this was built, so the sidecar has run only against stubbed `docker` calls. On a Linux runner with Sysbox: `yard runner doctor` shows `sandboxedDocker: true`; `yard runner setup` builds `yard-docker:latest`; turn on **Docker inside containers** and in a project's terminal `docker run --rm hello-world` and a two-service `docker compose up` work, a published port answers at `docker:<port>`, and the host's `docker ps` shows only `yard-docker-<workspace>` and the boxes. Check the socket's group on the host (ID-mapped mounts) matches the workspace's gid. Covered by `docker.test.ts` (run args, lifecycle with a stub), `capabilities.test.ts` and `workspace-docker.test.ts`.
- **Docker sidecar, the rest.** A disk quota for `<dataDir>/docker/<workspace>`, a "Docker" line in Settings → Resources with its size, and `docker system prune` from the UI.

### Round of 2026-10-06 — memory kills named, check runs borrow memory, node_modules kept

- **A real OOM on a Docker runner, with each CLI.** Rebuild the box image (`yard runner up` does it; the context hash changed), set a workspace's memory limit to 2 GB, and in a project ask the agent to run `python3 -c "x=bytearray(3<<30)"`. Its tool output ends with ``yard: `python3 …` was killed: the box hit its 2 GB memory limit (peak 2.0 GB)…``, the chat gets one line with **Raise memory limit** (owners only), and the next turn's agent mentions it. Do this with Claude Code, Codex and Cursor: only Claude Code was checked with the real CLI (`claude-oom.jsonl`); Codex runs commands with `bash -lc` and Cursor with `$SHELL -c` (the image sets `SHELL=/bin/bash`), so both should source the hook, but neither was signed in where this was built. A CLI that runs commands some other way still gets the chat line (from the runner's cgroup reading), without the command.
- **Docker `oom` events for a child process (cgroup v2).** The watcher listens to `docker events --filter event=oom` but does not depend on it: it also reads the hook's records and the cgroup of every busy box every 5 s. Capture a real event during the check above and commit it as a fixture next to `apps/runner/src/box/oom.ts`; if Docker sends none for a child process, the polling is what reports kills outside a bash command.
- **The agent CLI itself killed for memory.** In a 1 GB box, start a long Claude Code turn and run something large in another terminal of the same project until the kernel picks the CLI: the turn's error reads "The agent was killed: the box hit its 1 GB memory limit (peak …)". `docker kill --signal KILL` on the CLI's process instead says "stopped or killed (exit 137), not for lack of memory".
- **`yard run --memory` with `docker update`.** With a 2 GB limit and "Check runs may use up to" 8 GB: `yard run --memory -- cat /sys/fs/cgroup/memory.max` prints 8589934592, and afterwards the file says 2147483648 again; `docker inspect -f '{{.HostConfig.Memory}}'` agrees. Kill `yard run` with `kill -9` and check the limit is back within the hour, and at once when the box stops. On a machine with less than the extra plus 1 GB free it runs at 2 GB and says why. Covered with the process driver's stand-in cgroup and unit tests only.
- **node_modules across sessions on Docker.** In a project, `bun install`, then Done (worktrees dropped) and Reopen: `node_modules` is back without an install and `bun run check` starts at once. A second project on the same repository gets a hard-linked copy (`stat -c %i` matches). Move the workspace to another runner: `~/.cache/{bun,npm,pnpm,yard}` arrive, worktrees' `node_modules` do not. Covered by `deps-cache.test.ts` and `transfer.test.ts` with the process driver.
- **Members installing over each other's node_modules on Docker.** Rebuild the box image. As the workspace user (an app build or a turn without a person), `bun install` in a worktree of a monorepo; then, as a member in a project box on that worktree, `bun install` again: it succeeds, and `stat -c %A apps/*/node_modules` shows `drwxrwsr-x`. Bun makes these directories 0755 whatever the umask; `docker/box/yard-bun.sh` (the box's `bun`) gives them group write after an install, and the deps cache does the same for what it restores or links. Directories an older image left 0755 are fixed by their owner's next install.

### Round of 2026-10-05 — Resume after the runner went offline, and AI usage in the chat

- **A real runner on 0.13.1 and a Claude subscription:** start a long project turn, stop the runner for more than five minutes, and start it again. The turn carries on by itself; repeat until the chat shows "The agent stopped with an error" with **Resume** (three times in a row is carried on by itself, counted in one "attempt N of 3" line, then once per reconnect with the workspace's auto-resume on). **Resume** and the spec pane's **Resume →** carry it on without sending the message again. The chat's top row shows the 5-hour and weekly windows from Claude Code's `rate_limit_event` and updates during the turn; check the percentages and reset times against claude.ai's usage page. Covered by the full-stack and browser tests with the scripted agent, and by a `rate_limit_event` captured from Claude Code 2.1.289.
- **Codex plan limits:** sign in to Codex on a subscription and capture `codex exec --json` output: if it prints `rate_limits` (`primary`/`secondary` windows with `used_percent`, `window_minutes`, `resets_at`), commit the fixture and map it to the `limits` event in `apps/runner/src/agent/adapters/codex.ts`. Not verified yet, so Codex shows tokens only.

### Round of 2026-10-05 — moves that freeze, then check what arrived

- **Two real runners on 0.13.0 (Docker):** start an agent on a long task in a project and open a terminal, then move the workspace. The chat says "Paused while the workspace moves to another runner", the terminal ends, `docker ps` on the old machine shows no box of the workspace, and once it is "ready" on the new runner the agent carries on in the same chat on its own. The API logs `workspace_move_verified` with the file count and digest. Delete a note before moving and check it does not come back. With the old runner still on 0.12.x the move works as before and logs `workspace_move_not_frozen` and `workspace_move_unverified`. Covered by the full-stack tests with the process driver only.

### Round of 2026-10-05 — moves that survive a link drop

- **Two real runners:** move a workspace of a few hundred MB, and restart the target runner (or cut its network for a minute) while it copies. The workspace stays "setting up", the API logs `workspace_move_interrupted`, and once the runner is back the copy starts again and the move finishes with no error. Keep it offline for more than fifteen minutes and the move gives up: the workspace is ready on its old runner with "Moving to … did not work (tried 2 times)". Covered by the full-stack test with the process driver only.

### Round of 2026-10-05 — the guided runner setup

- **On a fresh Debian or Ubuntu server without Docker, as root:** `curl -fsSL <api>/install.sh | sh`, then `yard connect` and **Run workspaces on it**. Enter at the Docker question installs Docker Engine from get.docker.com, starts it, and the setup goes on to the box image, the service and `Setup complete.` once the runner is online. Then without a terminal: `… | sh -s -- --token <token> --install-docker < /dev/null` installs without asking, and without `--install-docker` it stops with the hint. Unit-tested (`docker-install.test.ts`); Docker's script itself has not run in CI.
- **A second runner on the same server:** run the one-liner again with another organization's token, choose 1. Check `systemctl status yard-runner yard-runner-runner-2`, `yard runner list`, both online in Yard, and that `yard update` restarts both. Checked against a local API in the foreground (`--no-service`); the systemd units only by unit tests.
- **The Online step on a real service:** a refused token (rotate it in Yard, then `yard runner service restart`) ends in "✗ the runner did not come online" with the cause and the journal lines; Ctrl-C while following leaves the service running. The same on macOS (launchd, the log file).

### Round of 2026-10-04 — tests in proportion to the step

- **Failing journeys found by `e2e:step` on `ctr/now-implememt-the-apps-h`.** Seven tests in `e2e/spec-flow.test.ts` fail with or without this round's prompt edits ("Work: the plan advances, criteria fill…", the chat log on the canvas, Close project, Delete…, Stop while the agent works, a question while drafting, the runner going offline), and `e2e/frame.test.ts` "the frame's quick ways logged no errors" fails too. They are not caused by the testing guidance; check them against `main` in the pull request's checks.
- **More journeys failing on `main` (found on `ctr/when-i-mark-something-as`, 2026-10-06).** Each fails the same with and without that branch's change, run one file at a time: `e2e/settings.test.ts` "the dialog has a tab per subject…" (the dialog now has an Apps tab the test does not list); `e2e/groups.test.ts` "a repository placeholder from an older canvas…", "the moment the runner is gone the canvas is read-only…" and "an edit made before the tab learns the runner is gone…"; `e2e/workspace.test.ts` "moving a block shows 1 unsaved…" (the history shows an Autosave on top) and "Archive from Settings returns to the list…"; `e2e/files.test.ts` "without the runner > the section keeps its last listing…"; and `e2e/frame.test.ts` "the frame's quick ways logged no errors" (a 409). `e2e/spec-flow.test.ts` fails as listed in the entry above.
- **Agents testing less often.** `AGENTS.md` → Tests and the Yard agent prompt now ask for fast checks per step and one `e2e:changed --quick` before finishing. Watch a few agent sessions to confirm they follow it and that pull requests do not start failing more often in CI.

### Round of 2026-10-04 — runner data safety, links, logos

- **One data directory, one runner.** On a Linux server with two runners:
  start the second with the first one's `RUNNER_DATA_DIR`; it logs
  `data_dir_owned_by_other_runner` and exits with code 78, and the first
  one's workspaces stay. `yard runner adopt-data-dir --yes` (with the first
  stopped) lets the second claim it. Restart a runner with an emptied
  `state/posix.json`: it logs `data_dir_looks_reset`, its workspaces show
  "not on runner …" in the app, and nothing is archived (`ls
  <dataDir>/archive`). Two runners on one Docker host never remove each
  other's boxes (`docker ps --format '{{.Names}} {{.Label "yard.runner"}}'`).
- **Long fetches behind the real proxy.** On the hosted API: Resolve with
  the agent on a large repository whose fetch takes more than 10 seconds;
  it completes instead of "Failed to fetch". Push from a project's Git
  card with a token GitHub refuses: the toast says git's words (a 422),
  not "The connection to Yard dropped". If it still fails, raise the
  proxy's timeouts (deploy.md).
- **GitHub chips and cards in a browser.** A reply with a file, a pull
  request, an issue and a commit link of a mounted repository shows four
  chips; resting on each shows its card; a file chip opens the file in the
  app and ⌘/Ctrl-click opens GitHub; a note with the same links shows the
  chips and its file keeps plain Markdown links. Capture at 1440×900 and
  390×844.
- **Logos and read-only repositories in a browser.** Settings → General →
  Logo with each source; the logo in the header, switcher and workspace
  list; a repository marked read-only shows its lock, is read-only in the
  Create spec dialog, and `yard worktree add` of it is refused in a box.

### Windows direct mode — to check on a Windows 11 PC

Built and unit-tested on Linux with Windows paths and a stand-in `winpty`
(`apps/runner/src/windows/*.test.ts`, `yard-shot` over CDP with
`YARD_SHOT_CDP=1`); nothing here has run on Windows yet. On a Windows 11 PC
with Git for Windows, Python 3 (python.org), Claude Code and Godot 4,
write each result under its step:

1. Without Git: `yard runner up --mode direct` stops at Box image with an
   ACTION NEEDED block naming Git for Windows, its page and `winget`. With
   only the Store `python3`: it names Python 3.
2. With everything installed: the Windows warning, `direct` typed, the
   folder question (try `D:\yard`), "Box image done" with the Git Bash and
   Python paths, `terminals: ConPTY (pywinpty)`, the runner online in Yard
   as `Windows · … · direct · not containerized`. `yard runner config show`
   lists `workspaces D:\yard (saved)`.
3. `schtasks /Query /TN \Yard\yard-runner /V /FO LIST` shows the task; sign
   out and in: the runner is online again, with no console window (it runs
   under `conhost --headless`). `yard runner service stop` ends it: no
   `yard.exe` and no `cmd.exe` of the launcher left in Task Manager.
   `--no-service` skips the task.
   Check `BUN_BE_BUN=1` makes `yard.exe` act as Bun (`yard-shot` runs).
4. A project: its `ctr/…` worktree is created under `D:\yard`, a Claude Code
   turn edits and commits, the commit shows in the Git panel and Yard
   pushes it; a private repository fetches without a prompt (askpass.cmd).
   Check that `GIT_CONFIG_GLOBAL=/dev/null` and `core.hooksPath=/dev/null`
   work under Git for Windows; if not, use `NUL` there.
5. In the agent's shell: `yard whoami`, `yard repo list`,
   `yard worktree add <repo>`, `yard-canvas list`.
6. Ask the agent to run the Godot project: its window opens on the desktop;
   `yard-shot screen -o s.png` and `yard-shot screen --window "<title>" -o
   w.png` show in Screenshots (check a Vulkan window is not black, and the
   fallback warning when it was). Stop the turn: Godot closes too.
7. `yard-shot url https://example.com -o u.png` with Edge.
8. Ask the agent to start a dev server and `godot` in the background and
   end its turn: the chat lists both as background work, the server's port
   shows under the project's ports and opens, Stop ends each (Godot closes),
   and a port another program of the PC listens on is not listed. An
   intermediate process that exits at once (`cmd /c start …`) may lose its
   child: write down if it does.
9. A terminal in the project: Git Bash in the worktree, resizing, Ctrl-C to
   a running `ping -t`. Delete `<dataDir>\pylib`: the terminal says how to
   install pywinpty.
10. Start the runner from an SSH session (no desktop): `yard-shot screen`
   says to start it at logon.

### Round of 2026-10-04 — a machine with Docker and an NVIDIA GPU

A Windows 11 workstation (Docker Desktop 29.8.1 on the WSL 2 back end, an
RTX 2080 SUPER, 24 cores) took over the checks that wanted a Docker daemon
or a GPU. What it could not settle (what it did settle is in the git history):

**Still open on this machine.**

- **VirtualGL on the GPU (66).** `vglrun -d egl glxinfo -B` inside
  `yard-box:gpu` still renders with llvmpipe, not the card. Docker Desktop on
  WSL 2 passes the GPU through as compute only: the container has
  `/dev/dxg` and no `/dev/dri`, the NVIDIA libraries present are
  `libnvidia-ml`, `-encode`, `-gpucomp`, `-ngx` and `-opticalflow` with no
  `libEGL_nvidia`/`libGLX_nvidia`, and `/usr/share/glvnd/egl_vendor.d/` holds
  only `50_mesa.json`, so glvnd has no NVIDIA vendor to dispatch to. This is
  WSL 2, not `Dockerfile.gpu`. Compute and NVENC in a box work here; a program
  that renders needs a native Linux host with `nvidia-container-toolkit`,
  where `/dev/dri` and the full driver are injected. Run `vglrun -d egl
  glxinfo -B` there and expect the card in `OpenGL renderer string`.
- **Browser work (capture and e2e).** Still not run. Playwright's Chromium
  launches on Windows but Bun cannot drive its `--remote-debugging-pipe`
  transport there, so `bun run capture` stops with `launch: Timeout 180000ms
  exceeded` after the browser has already started. Not an Alpine/musl
  problem any more and not a repo problem; it needs a Linux or macOS
  machine, where both Bun and Playwright are on their usual ground.
- **A POSIX runner host.** The runner's own suite assumes a POSIX host and
  fails on Windows (paths join as `C:\…` inside workspace homes, no POSIX
  users). The Docker driver's own `docker run` against a real daemon was
  therefore not driven from here either; it needs a Linux or macOS host with
  Docker.

### Round of 2026-10-03

Work from the product owner's list of 2026-10-03 that could not be proven in the development environment. Each entry says what to run and where.

- **Repositories join a project later (170).** In a browser: a project with a read-only repository shows **Make writable** in its Git tab and one with a workspace repository it lacks shows **+ owner/repo**; both end in a worktree on `ctr/<slug>` that the footer's Git panel lists. Capture the project Git tab at 1440×900 and 390×844 (`bun run capture --target workspace`). Run `bun run e2e:changed` (every file runs: the contract changed). None of this could run here: Chromium does not start in this environment.
- **The yard command in a box (171).** On a Docker host: restart the runner so the box image is rebuilt (`box_image_rebuilt`). In a project's terminal in the app, run `yard whoami`, `yard repo list` and `yard worktree add <repo>`; the worktree appears in the project's Git tab and the footer's Git panel. Run the same in another workspace's terminal and check it cannot see the first workspace. Ask a real Claude or Codex agent in a project to add a worktree, and check it ran `yard worktree add`. None of this could run here (no Docker, no browser).
- **Read-only checkouts in the Files section (173).** In a project with a read-only repository: the sidebar's Files section lists `<repo>/` marked read-only, its files open read-only in the Files tab, and Delete on its rows is refused. Capture the sidebar at 1440×900 and 390×844 and run `bun run e2e:changed` (e2e/files.test.ts). Chromium does not start here.
- **Adoption without a refresh (174).** With a runner updated to this build: in a project whose repository is read-only, run `git switch -c ctr/<project>` in its checkout from the terminal, then reload the project page; the sidebar shows the branch instead of read-only. Restart the API with nobody on the page and check the same happens once the runner reconnects. An older runner logs `worktree_scan_unsupported` once instead.

- **Fixes from the gymtrack session (159–164).** In a browser: ask an agent to look at an uploaded picture and open its step (the picture shows); the header has no stage dots at 1440×900 and 390×844 (`bun run capture --target workspace`); in a project with a worktree, a note with `[[code:<repo>/<path>]](…)` opens the worktree file, and the same note linked on the workspace canvas opens `files?root=repo:…`. Run `bun run e2e:changed --base main` (spec-flow reads the stage from the sidebar row now). On a Docker host whose `yard-box:latest` predates `yard-canvas`: restart the runner, see `box_image` lines and `box_image_rebuilt` in its log, then `docker exec` a newly started box and run `yard-canvas list`; in a project ask the agent to bring the design system onto the canvas and check for code blocks, wide notes and one group per topic. None of this could run here (no browser, no Docker).
- **This development environment (Alpine, musl).** Playwright's Chromium does not start here (`Error relocating … chrome-headless-shell: snd_mixer_…: symbol not found`), so `bun run capture`, `bun run e2e` and `bun run e2e:changed` cannot run in it. Every step below that names a visual review or a browser journey has to be run on a glibc Linux or macOS machine: `bun run capture --target <ids>` at 1440×900 and 390×844, and `bun run e2e:changed --base main`. (The Windows workstation of 2026-10-04 does not settle these either, for its own reason: see that round.)
- **Several API processes on a real Postgres (142).** Two or three API containers with `CLUSTER=postgres`, the same `MASTER_KEY` and `DATABASE_URL`, `INTERNAL_URL` on a private network, behind a load balancer with sticky sessions: a runner connects to one; from a browser held on another, list workspaces, open files, send a chat message (it runs where the runner is; the streaming reply must appear through the bus), check the admin overview counts the runner online; stop the process holding the runner and see it reconnect and be served by another. PGlite here cannot test `LISTEN/NOTIFY` between processes; only the in-process bus was run. (The bus itself is settled: the round of 2026-10-04 ran `PgBus` between two processes on a real Postgres, inline and through `bus_payload`. What is left is the rest of this entry — the load balancer, the runner and the streaming reply.)
- **Comments in a browser (141).** Two people on one workspace: comment on a block from its "…" menu, see the badge appear for the other, answer, resolve; select a sentence in a project's spec and "Comment on the selected text"; mention someone with `@first-name` and check their bell, and their email once they turn on **Mentions and replies** in Account → Email (off by default). Also check that a viewer sees the threads without an answer box. Not run here (no browser).
- **The workspace rework in a browser (116, 117, 119, 120).** None of it could be looked at here (no browser). Run `bun run e2e:changed --base main` (it runs canvas, canvas-tools, groups, webview, spec-flow, workspace, frame, files and org, whose selectors were changed for the Add menu and the "…" menu without being run) and `bun run capture --stack` for the canvas targets; by hand: the icons' tooltips, the "…" menu next to the bar on a narrow window, Hide preview on a PDF, copying a group with a note into another workspace and pasting it, and Ctrl+C on selected text in a note's preview still copying the text.
- **Hosting on a public host (140).** A VPS with a public IP and Docker, enrolled as a runner: turn on Hosting in its settings with a domain, create the records shown (`_yard-verify.<domain>` TXT, `<domain>` and `*.<domain>` → the machine), press **Verify** and see it go verified; `yard runner hosting doctor` is all ticks. Once with TLS `http01` (port 80 open) and once with `dns01` and a Cloudflare token file: `https://hello.<domain>` shows "It works" with a valid certificate in a browser. Turn hosting off and check `yard-proxy-<id>` and the app containers are gone and the volumes kept. Here only `127.0.0.1` with a `Host` header and a fake Docker were possible.
- **Apps on a real hosting runner with Docker (144, 147).** On that runner: add a `service` app and a Postgres `database` to a repository, start it from the Apps tab (no bucket needed when the workspace is on the same runner), open its URL (sign-in through `/open-app`, then the app), watch the logs, browse the tables, change an env value and restart, reset the database with and without data.
- **Hosting on a runner container behind Coolify.** A runner deployed from `docker-compose.runner.yml` with Coolify on a server where `coolify-proxy` holds 80 and 443. With the default listen address: the runner's Hosting section and a start say "port 443 is taken by coolify-proxy" and `yard runner hosting doctor` (run in the runner container) names it too. With `RUNNER_HOSTING_LISTEN=127.0.0.1:8443` and **Free subdomain** in tunnel mode: the state goes `proxy: up`, `docker network inspect yard-proxy-<id>` lists the runner container, an app starts, passes its health check and opens at its edge URL; `docker ps --format '{{.Names}}\t{{.Ports}}'` on that host reads as `parsePublishedPorts` in `apps/runner/src/hosting/docker.ts` expects (save its output as a fixture next to it). Then, with the listen address left empty and a domain of your own: the runner goes behind `coolify-proxy` by itself (`behindProxy` in the state, `127.0.0.1:8443`, TLS off, no :80); paste the generated Traefik file at `/data/coolify/proxy/dynamic/yard.yaml` (with the Docker bridge address when `coolify-proxy` cannot reach 127.0.0.1), give Coolify's proxy a DNS-01 wildcard, and **Test route** and `yard runner hosting doctor` end in ticks. Then a project named `useyard.app`: its apps' addresses carry no `-app` tail, and an app that ran before keeps its old address until **Rename**. [hosting.md](hosting.md#runner-behind-coolify-or-another-proxy). Here only the fake Docker was possible.
- **A phone against a branch's stack (145).** On a real hosting runner with Docker: a backend (Postgres, an API with `release: "bun run db:migrate"` and a `link` port) and an Expo app with `expo-dev-client` (`metro` with a `link` port, `EXPO_PACKAGER_PROXY_URL={{app.metro.url}}`, `EXPO_PUBLIC_API_URL={{app.backend/api.url}}` and a device link). **Start all** migrates before the API starts; a failing migration leaves the API and Metro unstarted. An iPhone with the development build installed scans **Open on a device**, loads the bundle over HTTPS with no sign-in, calls the branch's API, and hot reload connects over `wss://` through Traefik (and the edge). **New link** makes the old address answer 404. Here the runner side ran with a stand-in Docker and the API with a stand-in hosting runner.
- **The public edge (140).** An official runner on `yrd.sh` with **Public edge** on and a dns-01 wildcard: a customer runner behind NAT with **Free subdomain on yrd.sh** in tunnel mode serves `https://<app>-<id>.yrd.sh` (with a Yard sign-in for a `team` app); the same in proxy mode at its public address, and a request straight to that address for an edge name is refused. Suspend the label on Admin → Public hosting: 404 within seconds. Here the edge only ran in the full-stack test on localhost.
- **A former hoster after `yard update` (140).** A machine that ran `yard hoster` with a service: after the update it reconnects as a hosting-only runner with its old token, `<data>/hoster/hoster.json` is now `hoster.json.migrated` and the settings are in `config.json` → `hosting`, and its apps keep their URLs.
- **`yard` CLI on real machines (139).** On macOS: `yard login --server <real API>` opens the browser, the key lands in Keychain Access under "yard-cli" (not in `~/.config/yard/credentials.json`), `yard logout` removes it. On a Linux desktop the same with `secret-tool` (GNOME Keyring), and on a server without a desktop session the 0600 file. On Windows (the file store). `yard workspace shell <ws>` in a real terminal: colours, resizing the window, Ctrl-C to the shell, `exit` returns to the local prompt. None of these exist here (no keychain, no TTY).
- **The Feedback button in a browser (138).** Capture the workspace header and the organization page at both sizes with the button (`bun run capture --stack --target workspace` and the organization page), open the dialog on a phone, send one of each kind and see it on `/admin/feedback` with the page it came from. No browser runs here.
- **Bucket registry and moves with real buckets (132).** With a Cloudflare R2 and an AWS S3 bucket (and a GCS bucket with HMAC keys): add both on `/admin/storage` and in Settings → Storage & git, Test each, make a workspace in each, then move a workspace with a few hundred files from R2 to S3 while someone uploads into it: the move finishes, the upload made during the catch-up is retried and lands, the files open, and the old bucket still has its copy. Check the bucket CORS rule allows the web origin for both. Only in-memory buckets were available here.
- **Admin panel in a browser (137).** `bun run capture --stack --target admin-claim,admin-overview,admin-users,admin-usage` at both sizes; by hand on a deployed instance: claim `/admin` with the code from `docker compose logs api`, make a second person admin, disable and enable someone, send a test email with a real transport, approve a runner's device change from `/admin/runners`, and check the AI usage after a real agent turn (the token counts come from the CLI's own output). No browser runs here.
- **Admin capture targets need an admin.** `bun run capture --stack --target admin-users` (and `admin-overview`) lands on the claim screen: the seeded Alex is not an instance admin and only `admin-public-hosting` mocks the claim. Make the demo seed claim the instance (or mock `/v1/admin/claim` and the lists) so People with its license buttons can be captured; `e2e/admin-license.test.ts` takes those pictures meanwhile (`E2E_SHOTS=<dir>`).
- **Direct runner domains (136).** A Linux runner behind Caddy (or a Cloudflare tunnel) at `https://runner-1.<domain>`: `yard runner direct set --listen 127.0.0.1:7443`, restart, set the address in the runner's Settings and check it says "answers as this runner". Open a terminal in Chrome, Firefox and Safari: the terminal shows "direct", the runner log has no `direct_refused`, and the API's log shows no `/ws/terminals` for it. Stop the proxy: the terminal reconnects through the API within seconds. Also with `--listen 0.0.0.0:443 --cert … --key …` and a real certificate. Not possible here: no domain, no certificate, no browser.
- **Device pinning on real machines (135).** On a Mac and a Windows PC: `yard runner up …`, then check the runner shows "pinned" with the right hostname, and that the machine-id fixtures (`apps/runner/src/__fixtures__/device/ioreg.txt`, `reg-query.txt`, written from the documented formats) match `ioreg -rd1 -c IOPlatformExpertDevice` and `reg query HKLM\SOFTWARE\Microsoft\Cryptography /v MachineGuid`; replace them if not. Copy a Linux runner's data directory to a second machine and start it: the Runners page shows the change, Approve makes it live without a restart. With `deploy/runner-compose.yml`, `docker compose up -d --force-recreate` must not show a device change. This sandbox has no `/etc/machine-id`, no macOS or Windows and no Docker. (The Windows fixture is settled — see the round of 2026-10-04; `ioreg.txt` and the rest of this entry are not.)
- **API key pages (134).** `bun run capture --stack --target account-api-keys,account-api-key-new,org-settings-api-keys` at both sizes, and by hand: create a key, copy it, `curl -H "Authorization: Bearer <key>" <api>/v1/auth/me`, rotate with a grace period, revoke; open the `/cli/login?code=…` link `yard login` prints (phase of step 139) and confirm. No browser runs in the development environment.
- **Postmark (133).** With a real Postmark server: `EMAIL_TRANSPORT=postmark`, `POSTMARK_SERVER_TOKEN`, `EMAIL_FROM` set to a verified sender signature; sign up with a new address and invite someone. Check the code and the link arrive, and that Postmark's Activity shows the messages on the transactional stream with the tags `verify` / `invite` and no open or link tracking (the invite link must be the app's own address, not a tracking redirect). Send to `hardbounce@bounce-testing.postmarkapp.com` and check the API logs `email_failed` without failing the invite.
- **Branded email in real mail clients.** With a real transport, send each template (`bun apps/api/scripts/email-preview.ts` lists them) to Gmail (web and phone), Outlook (desktop and web) and Apple Mail: the logo PNG shows, the layout holds at phone width, and the text part reads on its own. Turn on each category in Account → Email and trigger it; use Gmail's "Unsubscribe" next to the sender (`List-Unsubscribe-Post`) and the footer link signed out, and check the switch is off afterwards. Only the HTML files rendered in a headless browser were checked here.
- **Docs in a browser and in the web image (131).** `bun run build:web && bun run capture --target docs,docs-page,docs-api,docs-tutorial` at both sizes: the sidebar beside the page on a desktop and the Docs disclosure on a phone, no sideways scrolling on `/docs/api` (long paths and tables) or in the code blocks. Try each demo: on `/docs/tutorials/canvas-basics` click, Shift-click, Group (and `⌘/Ctrl+G` with the demo focused), `H` and drag, Reset; on `/docs/tutorials/first-project` Start working until Done, then Push changes → Open PRs → → Merge PRs → Close project; on `/docs/tutorials/pointing-agents` toggle blocks and pins and send. Open `/docs` with scripts off: the pages and the menu still work. `docker build -f apps/web/Dockerfile -t yard-web .` and open `/docs/features/canvas` in the container (Caddy's `try_files` serves the prerendered page). No browser or Docker here. (The container half is settled: see the round of 2026-10-04. The browser half is not.)
- **Legal pages in a browser and in the web image (143).** `bun run build:web && bun run capture --target terms,privacy` and compare with `main` (the markup is identical, so the pictures should be too); open `/terms#agents` and `/legal/privacy`. `docker build -f apps/web/Dockerfile -t yard-web .` and check `/terms` in the container (the container half is settled: see the round of 2026-10-04).

### Earlier rounds

- **Per-person chats with real agents (114).** Two people with real Claude accounts in one project: one drafts the spec, the other answers the agent's question from the first one's chat ("Start my chat"); check the new chat's agent picks the work up from the quoted messages, and that a GitHub App webhook for a merged pull request marks the project's PR merged without anyone opening it. Not covered: a canvas upload whose tab closes between the bucket upload and its completion still leaves an "uploading" block, and a link block's preview is still written by the browser that asked for it (both need canvas-side changes).

- **Conflicts with real agents (115).** Let a real agent (Claude, Codex) edit a note while someone types in it, and ask it to resolve a text conflict ("Ask the agent"): check its proposal lands in the review, that a project's agent editing a linked image is reviewed side by side, and that older projects (linked before bases were kept) still take their notes back as before.

- **Pages in link blocks on real sites and browsers (112).** Show page on a
  few real sites over https (a docs site, YouTube, Figma, GitHub, Google
  Docs) in Chrome, Firefox and Safari: those that allow frames load and take
  the pointer only once the block is selected; GitHub and Google refuse and
  show the notice (their headers were read by the preview); a site that only
  refuses for some user agents or behind a redirect may still show the
  browser's own "refused to connect" page, which cannot be detected from the
  app. Verified instead: local fixture pages in headless Chromium, and the
  header rules in `frameableBy`'s tests. These were checked before the light
  theme existed: check the light documents too (the light paper values are
  in `.paper-light`).

- **Agent sign-ins on a real Mac runner (110).** A real Claude Code sign-in on a Mac runner where the laptop sleeps between opening the URL and pasting the code, and a Claude turn that starts after the access token expired (about 8 h idle) while a second chat starts at the same time; both should finish without "needs signing in again". The e2e for a refused "Send it now" could not run here: the journey stops earlier while the chat round's per-person chats are in progress.

- **`yard runner service` on real macOS and Linux machines (111).** The
  fixtures of `launchctl print` and `systemctl show` were written from the
  documented formats, not captured: this sandbox has neither tool. On a Mac
  (LaunchAgent, and as root a LaunchDaemon) and a Linux box (user unit with
  lingering, and a system unit) check `yard runner service status` (pid,
  since, link, log lines), `stop` / `start` / `restart`, `logs -f`, that
  `yard runner start` in a terminal says the service already runs, that a
  service started while a terminal runner runs waits and takes over, and
  that a revoked token stops the service instead of restarting it; replace
  the fixtures with the real output if it differs.

- **The `~/workspace` box layout and the `yard` CLI on real machines (109).**
  Update a Docker runner to 0.5.0 and check that its boxes are recreated, a
  terminal opens in `~/workspace`, `ls ~` shows only `workspace` and the
  dotfiles, and the workspace's files and history are untouched. Install a
  runner with the one-line installer on Linux and macOS (`yard` on the PATH,
  `yard-runner` linked to it, the service runs `yard runner start`) and with
  the compose file. Verified instead: the `docker run` arguments in
  `box/docker.test.ts`, the process driver in the runner's tests, and the
  archive contents from `scripts/release/runner.ts`.

- **Dragging files from the sidebar, and PDF previews, in real browsers (107).**
  Drag a row of the sidebar's Files onto the canvas in Firefox, Safari and on
  a phone (long press, then drag; the sidebar closes on a narrow screen), and
  open a PDF block in Chrome, Firefox and Safari. Verified instead: the drag
  with Playwright's mouse in headless Chromium, and that the PDF block's
  viewer frame gets a `blob:` URL (headless Chromium has no PDF viewer).

- **Export as PDF in real browsers.** Export a doc, a note, a Markdown file
  and a report as PDF in Chrome, Firefox and Safari: the print dialog opens on
  the page alone, its pictures are there, the suggested file name is the
  doc's or file's name, and the hidden frame is gone after the dialog closes.
  Verified instead: the print page rendered to a PDF with headless Chromium
  (`page.pdf`), and the Export menu on `/design-system`. A Markdown file larger
  than the preview reads (64 KB on the canvas, 2 MB for repository files) is read
  in full for the PDF: check one on a real browser too.

- **Passkeys and authenticator apps on real devices (105).** Add a passkey
  with Touch ID / Windows Hello / a phone, and set up the authenticator app
  by scanning the QR code with a real app (1Password, Google Authenticator).
  Verified instead: both with Chromium's virtual authenticator and codes
  computed by the test as an app would.

These could not be exercised in the development environment (no Docker, no
root, no real bucket). Each lists what was verified instead.

- **Box image and Docker driver (29).** The image half is done: see the round
  of 2026-10-04. What is left is the driver against a real daemon, which
  wants a POSIX host — `DockerDriver.ensure` / `exec` / `stop` through a
  workspace box, with the uid, the dropped capabilities, the pids limit and
  the `/etc/passwd` mount checked from inside it. Verified instead: the exact
  `docker run` / `docker exec` arguments (`apps/runner/src/box/docker.test.ts`)
  and every runner feature through the process driver.
- **Host POSIX mode (28).** As root on Ubuntu: start a runner with
  `RUNNER_POSIX_MODE=host`, create a workspace, then `getent passwd | grep yws-`
  and `ls -ld /var/lib/yard/home/yws-*` (mode `drwx------`, owned by the
  workspace user). Verified instead: the `groupadd` / `useradd` commands
  issued and the allocation rules.
- **Real R2 / S3 / GCS bucket (33).** Settings → Storage → Test connection
  against a real bucket. Verified instead: the presigner against the AWS
  documentation's example signature, and uploads against an in-memory S3
  double, and browser uploads through the API relay.
- **Runner image from a checkout (34).** `docker compose -f docker-compose.runner.yml up` on a clean Ubuntu host.
- **Compiled runner on Linux and Windows (74).** `curl -fsSL <api>/install.sh | sh`, then `yard connect`
  on an Ubuntu machine (as root: `host` mode and a system unit; as a user:
  `off` mode and a user unit), and `irm <api>/install.ps1 | iex` on Windows
  with Docker Desktop. Verified instead: the macOS build end to end against a
  local API (download, checksum, box image build, enrolment, a workspace
  with a box, launchd service), the Linux and Windows builds compile, and
  the API's download routes (`apps/api/src/lib/runner-dist.test.ts`).
- **Offline copy from storage (46).** With a bucket configured, stop the
  runner and reload the workspace: the canvas shows the last synced copy,
  read-only. Verified instead: the snapshot is written, uploaded and served
  (`apps/runner/src/workspace.test.ts`), and the read-only state in the
  browser with the runner stopped (without a bucket the page keeps the copy
  it already had).
- **Box layout on a real Docker (79).** After updating a runner, open a
  terminal in a workspace: `pwd` prints `/home/yws-…` and `git worktree
  list` in a repository with containers still resolves. Boxes made by an
  older runner are replaced on first use (label `yard.layout`). Verified
  instead: the `docker run` arguments, and every feature through the
  process driver.
- **Direct mode as root on Linux (79).** `yard-runner up --mode direct` as
  root: commands should run as the workspace's own user (`ps -o user= -p …`
  shows `yws-…`), and one workspace's terminal must not be able to read
  another's home. Verified instead: the mode choice and confirmation, the
  `setpriv` arguments, and direct mode as an ordinary user (everything runs
  as that user).
- **Compose install (80).** Deploy `<api>/runner-compose.yml` on a Linux
  host: with plain compose `docker compose run --rm yard-runner connect` prints
  the code, then `up -d`; on Coolify the first start prints it in the log.
  After confirming, the runner should come online and build the box image.
  A deployment of version 3 redeployed with the version 4 file must leave
  one runner (same service name). The file parses and its boot
  script's `connect` / `up` / other-words branches run against a stand-in
  `yard` (`runner-dist.test.ts`), but no Docker daemon was available to run
  it. The pinned Docker CLI and buildx versions in it are the first thing
  to look at if it fails.
- **Self-update on macOS and Windows, and through a service (81).** Verified
  on Linux end to end against a local API (0.1.0 → 0.2.0, checksum, swap);
  the launchd/systemd restart after it and the Windows rename were not run.
- **Idle link on a sleeping Mac (78).** Leave a macOS runner idle for an
  hour with the lid open: it should stay online (`keep_awake` in the log).
  Close the lid and open it: `link_woke`, then either nothing or one
  reconnect. Verified instead: a link that stays up on the runner's own
  pings and one that is dropped and redialled when the API goes silent
  (`apps/runner/src/link.test.ts`).
- **A real GitHub App (47, 48).** Create the App as described in
  `docs/github-app.md`, set `GITHUB_APP_*`, install it from Settings →
  Repositories, connect an account, mount a private repository, push a
  branch from a container and open a pull request. Verified instead: the
  whole flow against a stand-in GitHub with real git remotes
  (`apps/runner/src/github.test.ts`), including token refresh, webhook
  signatures and one person not seeing another's repositories.
- **Real agent CLIs (54, 55, 77).** On a runner with the box image: Account →
  Agents → add Claude Code, open the URL, paste the code; the same for
  Codex (device code) and Cursor. Then send one chat message with each and
  check that text streams, tool steps are listed and a to-do list shows as a
  plan. Verified: the Claude Code and Codex sign-in drivers against the real
  CLIs up to the point a person has to act (the OAuth URL and the device
  code come out), and the whole flow, including the moment the credentials
  are saved, against a scripted CLI that speaks Claude Code's format.
  Finishing a real sign-in, and a real turn, were not possible here. If a
  CLI's output has changed, the parser to adjust is in
  `apps/runner/src/agent/adapters/`.
- **Virtual display and GPU (65, 66).** The display, the GPU arguments and
  `nvidia-smi` in a box are done: see the round of 2026-10-04. What is left
  needs a native Linux host with `nvidia-container-toolkit`, where the
  NVIDIA OpenGL driver and `/dev/dri` reach the container: switch "Use the
  runner's GPU" on in workspace settings and run `vglrun -d egl glxinfo -B`
  in a container terminal, expecting the card in `OpenGL renderer string`
  rather than llvmpipe. Also still open: the same from a *container
  terminal in the app* rather than `docker run`, which wants a runner on a
  POSIX host.
- **Deployment files (73).** Done on a Docker host: see the round of
  2026-10-04. What is left is the same behind a real TLS proxy on a public
  host, which is also where the `Secure` cookie and `COOKIE_DOMAIN` can be
  checked properly.
- **History remote (71, 105).** With a GitHub repository as a workspace's
  history remote (Workspace settings → General) and the App installed on its owner, save a
  canvas and look for the `yard/<workspace>` branch. Verified instead:
  the push to a local bare repository, and the URL rules.
- **Limits, usage and processes on a Docker runner (step above).** Set a
  CPU and a memory limit in Settings → Resources, open a terminal and check
  `nproc`/`cat /sys/fs/cgroup/memory.max` after the container restarts;
  watch the usage meters move; start `sleep 600` and end it from
  Settings → Processes; press "Stop all". Verified instead: the `docker run`
  arguments, that a container made with other settings is replaced rather
  than restarted, the parsers against real captured output (done in the
  round of 2026-10-04: the samples in `apps/runner/src/usage.test.ts` now
  come from Docker 29 and from `nvidia-smi` on an RTX 2080 SUPER), and the
  whole path on a runner without containers.
- **Terminal resize on macOS Docker Desktop (step above).** With the 0.3.0
  runner on a Mac: open a terminal in the app, resize the panel several
  times, leave it idle; the runner must stay online and `stty size` in the
  terminal must follow the panel. Verified instead: resizing through the
  in-box write with the process driver, and the cause by reading (a FIFO on
  a directory shared between macOS and the Docker VM never connects).
- **Agent accounts by API key.** Add a real Anthropic, OpenAI or Cursor key
  under Account → Agents and send one chat message with it. Verified
  instead: the account, sealing and hand-over to the turn, and that each
  adapter sets the variable its CLI documents (`ANTHROPIC_API_KEY`,
  `CODEX_API_KEY`/`OPENAI_API_KEY`, `CURSOR_API_KEY`); no turn was run with
  a real key.
- **Email delivery.** Set `EMAIL_TRANSPORT=smtp` (with `SMTP_URL`,
  `EMAIL_FROM`) or `resend` (with `RESEND_API_KEY`, `EMAIL_FROM`), sign up
  with a new address and check the code arrives; invite someone and check
  the link does. Verified instead: the Resend request and its failure path
  against a stand-in, and that a transport without its settings stops the
  API at boot. No real SMTP server or Resend account was available here.
- **One browser test hung twice (67, 68).** In about fifteen full runs of
  `bun run e2e` on a heavily loaded machine, `e2e/workspace.test.ts` twice
  stopped with the page no longer answering (once on Save to history, once
  on a reload). It did not happen in the last five runs and could not be
  reproduced on its own. If it happens again, the harness writes the stuck
  page's JavaScript stack to `test-results/e2e-failures/*.hung.txt`, which says
  whether the app or the browser stalled.
