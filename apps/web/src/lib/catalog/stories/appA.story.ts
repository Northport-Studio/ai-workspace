import { defineStory, type ArgType, type Args, type Story } from "../story.ts";
import AppAAccount from "./AppAAccount.svelte";
import AppAChat from "./AppAChat.svelte";
import AppAComposer from "./AppAComposer.svelte";
import AppAFooter from "./AppAFooter.svelte";
import AppAModelPill from "./AppAModelPill.svelte";
import AppAPlaceComposer from "./AppAPlaceComposer.svelte";

const section = "app";
type Part = Omit<Story, "section" | "title" | "render"> & { render?: Story["render"] };
const story = (render: Story["render"], part: Part & { component: string }): Story =>
	defineStory({ title: part.component, section, render, ...part } as Story);
const chat = (p: Part & { component: string }) => story(AppAChat, { ...p, args: { kind: p.component, ...p.args } });
const account = (p: Part & { component: string }) => story(AppAAccount, { ...p, args: { kind: p.component, ...p.args } });
const footer = (p: Part & { component: string }) => story(AppAFooter, { ...p, args: { kind: p.component, ...p.args } });
const select = (options: string[], label?: string): ArgType => ({ control: "select", options, label });
const open: ArgType = { control: "action", target: "open", label: "Open" };
const presetsOf = (key: string, values: string[]): Record<string, Args> => Object.fromEntries(values.map((v) => [v, { [key]: v }]));

const messageVariants = ["assistant", "user", "other author", "markdown", "image", "gallery", "table", "log", "git line", "memory kill", "via terminal"];
const cardVariants = ["Suggestion form", "Suggestion sent", "Connect offer", "Connected", "Setting to change", "Setting, no permission", "Missing in environment", "Not available yet", "Write spec", "Spec created", "No agent connected", "Send now"];
const pillKinds = ["file", "pull", "issue", "commit", "repo"];
const pillStates = ["none", "open", "merged", "draft", "closed"];
const healthScenarios = ["healthy", "lagging", "runner offline", "not synced", "small machine", "busy", "at CPU limit"];
const loginPhases = ["starting", "awaiting_code", "verifying (stale)", "awaiting_device", "authorized", "expired", "error, other runners", "error, no runner"];
const tabIds = ["c1", "c4", "c2", "c3"];

export default [
	chat({
		component: "ChatMessage",
		note: "user, other author, assistant text, markdown, an image, a gallery, a wide table, streaming, log tones, a git line, a memory kill, and a prompt typed in the agent's terminal with the session's end",
		argTypes: { variant: select(messageVariants), tone: select(["accent", "green", "red", "muted"], "Log tone"), streaming: { control: "boolean" } },
		args: { variant: "assistant", tone: "accent", streaming: false },
		presets: { ...presetsOf("variant", messageVariants), Streaming: { variant: "assistant", streaming: true } },
	}),
	chat({
		component: "ChatActivity",
		note: "a turn's steps: running (open), finished (collapsed) and empty; a file step links, an image read shows it, a command opens to its commands, an edit (Edit or `yard edit`) opens to its removed and added lines",
		argTypes: { running: { control: "boolean" }, open: { control: "boolean", label: "Open" }, variant: select(["steps", "empty"]) },
		args: { running: true, open: true, variant: "steps" },
		presets: { Running: {}, Finished: { running: false, open: false }, Empty: { variant: "empty" } },
	}),
	chat({
		component: "ChatActionCard",
		note: "under an agent reply: a suggestion form, connect offers, a setting to change, a project to create, the refused-send card",
		argTypes: { variant: select(cardVariants), error: { control: "boolean", label: "Show error" }, busy: { control: "boolean" } },
		args: { variant: "Suggestion form", error: false, busy: false },
		presets: presetsOf("variant", cardVariants),
	}),
	chat({
		component: "ChatForkConfirm",
		note: "on someone else's chat: “Start my own chat” quotes theirs as text, no summary; answering its questions starts a chat of your own from a summary",
		argTypes: { owner: { control: "text" }, answering: { control: "boolean" }, busy: { control: "boolean" } },
		args: { owner: "Alex Kim", answering: false, busy: false },
		presets: { Ask: {}, Answering: { answering: true }, Busy: { answering: true, busy: true } },
	}),
	chat({
		component: "ChatOwnerNote",
		note: "in place of the composer on someone else's chat: only its owner continues it; Summarize and continue starts a chat of your own from a summary",
		argTypes: { owner: { control: "text" }, variant: select(["editor", "viewer", "owner gone"]), busy: { control: "boolean", label: "Summarizing" } },
		args: { owner: "Alex Kim", variant: "editor", busy: false },
		presets: { Editor: {}, Summarizing: { busy: true }, Viewer: { variant: "viewer" }, "Owner gone": { variant: "owner gone" } },
	}),
	chat({
		component: "ChatTerminalBanner",
		note: "above the composer while the chat's agent runs in a terminal session: a Show terminal button, and End for the chat's owner; no explanation line. Pending: Open in terminal was asked while a turn runs, and the session opens once it is over (Don't open takes it back)",
		argTypes: { variant: select(["owner", "watcher", "pending"]), ending: { control: "boolean", label: "Ending" } },
		args: { variant: "owner", ending: false },
		presets: { Owner: {}, Ending: { ending: true }, Watcher: { variant: "watcher" }, Pending: { variant: "pending" } },
	}),
	chat({
		component: "ChatTabs",
		note: "above the chat: your own chats first with a × to close, then everyone else's; + starts one, a dot while the agent works",
		argTypes: { selected: select(tabIds), listing: { control: "boolean", label: "List open" } },
		args: { selected: "c1", listing: false },
		presets: { "My chat": {}, "Someone else's": { selected: "c2" }, Listing: { listing: true } },
	}),
	chat({
		component: "ChatList",
		note: "every chat as a list in place of the feed: whose it is, when it was last active, and a status while its agent works, waits or failed",
		argTypes: { selected: select(tabIds) },
		args: { selected: "c1" },
		presets: presetsOf("selected", tabIds),
	}),
	chat({
		component: "ChatRail",
		note: "the chat column collapsed: open again, + for a new chat, one avatar per chat with a dot for working, needs you or failed",
		argTypes: { selected: select(tabIds), shortcut: { control: "text" } },
		args: { selected: "c1", shortcut: "⌘." },
		presets: { Default: {}, "No shortcut": { shortcut: "" } },
	}),
	chat({
		component: "ChatScopeBand",
		note: "the band at the top of every chat: whose room it is (kind, name, where it is); the workspace's in the stone of the frame; a block's chat with a back arrow",
		argTypes: { scope: select(["workspace", "project", "doc", "prototype", "canvas", "goal"]) },
		args: { scope: "workspace" },
		presets: { Workspace: {}, Project: { scope: "project" }, Doc: { scope: "doc" }, "Prototype (back arrow)": { scope: "prototype" }, Canvas: { scope: "canvas" }, Goal: { scope: "goal" } },
	}),
	chat({
		component: "ChatRoomSwitch",
		note: "the two rooms of a chat panel while a place is open: the workspace's chats or the place's, each with its own tabs",
		argTypes: { side: select(["workspace", "place"]), scope: select(["project", "doc", "canvas"]) },
		args: { side: "place", scope: "project" },
		presets: { "This project": {}, Workspace: { side: "workspace" }, "Dev canvas": { scope: "canvas" }, "This doc": { scope: "doc" } },
	}),
	chat({
		component: "BackgroundWorkList",
		note: "what the agent left running in the box: how long each has run, Open on a port, Stop on a running one; test runs show progress and failures, and a failed one offers Check on main",
		argTypes: { variant: select(["running", "ended", "test runs", "test results", "on the base branch"]), stoppable: { control: "boolean", label: "Can stop" }, withPort: { control: "boolean", label: "Unclaimed port" }, published: select(["none", "public", "team"], "Published") },
		args: { variant: "running", stoppable: true, withPort: true, published: "none" },
		presets: { Running: {}, Published: { published: "public" }, Ended: { variant: "ended" }, "Test runs": { variant: "test runs" }, "Test results": { variant: "test results" }, "On the base branch": { variant: "on the base branch" }, "Read only": { stoppable: false } },
	}),
	chat({
		component: "PortNotice",
		note: "the chat asks about a port that started listening in the box: publish it on the hosting runner, or open it privately; under the background work, never over the chat",
		argTypes: { canPublish: { control: "boolean", label: "Can publish" }, port: { control: "number" } },
		args: { canPublish: true, port: 5173 },
		presets: { Default: {}, "Previews only": { canPublish: false } },
	}),
	chat({
		component: "FilePeek",
		note: "the preview a file link shows while the pointer rests on it: an excerpt, loading, an image, an error",
		argTypes: { status: select(["ready", "loading", "binary", "error"]), name: { control: "text" } },
		args: { status: "ready", name: "BulkActionBar.tsx" },
		presets: presetsOf("status", ["ready", "loading", "binary", "error"]),
	}),
	chat({
		component: "GithubPill",
		note: "a GitHub link of a repository the workspace has, as a chip in text",
		argTypes: { variant: select(pillKinds, "Kind"), state: select(pillStates), label: { control: "text" } },
		args: { variant: "pull", state: "open", label: "#12 Keep long fetches open" },
		presets: { File: { variant: "file", state: "none", label: "containers.ts:997–1005" }, "Pull request": {}, Merged: { state: "merged", label: "#9" }, Issue: { variant: "issue", state: "closed", label: "#31" }, Commit: { variant: "commit", state: "none", label: "4cbb481" }, Repo: { variant: "repo", state: "none", label: "northport/atlas" } },
	}),
	chat({
		component: "GithubPeek",
		note: "the card a GitHub link shows while the pointer rests on it: a pull request, an issue, a commit, a file excerpt, loading, an error",
		argTypes: { variant: select(["pull", "issue", "commit", "file"], "Kind"), status: select(["ready", "loading", "error"]), state: select(pillStates), heading: { control: "text" } },
		args: { variant: "pull", status: "ready", state: "open", heading: "Keep long git requests open instead of ending in 502" },
		presets: { Pull: {}, Issue: { variant: "issue", state: "closed", heading: "Could not fetch main: Failed to fetch" }, Commit: { variant: "commit", state: "none", heading: "fix(canvas): re-subscribe document after a refused subscription" }, File: { variant: "file", state: "none", heading: "BulkActionBar.tsx" }, Loading: { status: "loading" }, Error: { status: "error" } },
	}),
	chat({
		component: "ContextChips",
		note: "selected blocks, or the empty pill",
		argTypes: { count: { control: "range", min: 0, max: 3, step: 1, label: "Selected" }, emptyText: { control: "text", label: "Empty text" } },
		args: { count: 3, emptyText: "Nothing selected. Select blocks to give context." },
		presets: { Selected: {}, Empty: { count: 0, emptyText: "Whole project. Select cards to focus." } },
	}),
	chat({
		component: "ComposerSuggest",
		note: "what a composer offers while typing: /commands at the start, @files after a space; the highlighted row is picked with Enter or Tab",
		argTypes: { variant: select(["commands", "files"], "Offers"), active: { control: "range", min: 0, max: 3, step: 1, label: "Highlighted" }, placement: select(["above", "below"]) },
		args: { variant: "commands", active: 1, placement: "below" },
		presets: { Commands: {}, Files: { variant: "files", active: 0 } },
		frame: { height: 320 },
	}),
	chat({
		component: "DictationButton",
		note: "off, listening (pulsing dot), transcribing a recording; renders nothing where the browser has no speech recognition",
		argTypes: { listening: { control: "boolean" }, busy: { control: "boolean", label: "Transcribing" }, supported: { control: "boolean" } },
		args: { listening: false, busy: false, supported: true },
		presets: { Off: {}, Listening: { listening: true }, Transcribing: { busy: true }, Unsupported: { supported: false } },
	}),
	chat({
		component: "CommandPalette",
		note: "Search in the top bar, ⌘K: sections of results, arrows move, Enter picks, Escape closes",
		argTypes: { open },
		args: { open: false },
		frame: { height: 420 },
	}),
	story(AppAComposer, {
		component: "Composer",
		note: "Enter sends, Shift+Enter newline; / for commands, @ for files, the mic dictates; the usage ring; Queue, Steer and Stop while working; queued messages can be edited, steered or cleared",
		argTypes: {
			value: { control: "text" },
			placeholder: { control: "text" },
			working: { control: "boolean", label: "Agent working" },
			disabled: { control: "boolean" },
			busy: { control: "text", label: "Busy reason" },
			editing: { control: "boolean", label: "Editing a queued message" },
			queuedCount: { control: "range", min: 0, max: 3, step: 1, label: "Queued" },
			attachmentCount: { control: "range", min: 0, max: 2, step: 1, label: "Attachments" },
			usage: { control: "boolean", label: "Usage ring" },
			dictation: { control: "boolean", label: "Mic" },
			modelLabel: { control: "text", label: "Model" },
		},
		args: { value: "", placeholder: "Ask about the workspace or the open project…", working: false, disabled: false, busy: "", editing: false, queuedCount: 0, attachmentCount: 0, usage: true, dictation: true, modelLabel: "Claude Opus, high" },
		presets: {
			Idle: {},
			Attachments: { attachmentCount: 2, value: "Use these as the context" },
			Working: { working: true, queuedCount: 1, value: "Also keep Undo working" },
			"Editing queued": { working: true, queuedCount: 3, editing: true, value: "Add a test for selecting across pages and tabs" },
			"Runner busy": { working: true, busy: "Runner busy", queuedCount: 1 },
			Disabled: { disabled: true, placeholder: "Runner offline: chat is read-only" },
		},
	}),
	account({
		component: "AccountPanel",
		note: "the account, last in the bar: you, your organisation with its role, plan and seats and its links, your settings, the theme in place (Light, Dark or System), Docs, feedback and Sign out",
		surface: "deep",
		argTypes: { open, theme: select(["system", "light", "dark"]) },
		args: { open: false, theme: "system" },
		presets: presetsOf("theme", ["system", "light", "dark"]),
		frame: { height: 560 },
	}),
	account({
		component: "ContextSwitcher",
		note: "one button for the organisation and the workspace; its panel has the organisations at the left and the chosen one's workspaces at the right, a search over both and the actions; a phone's button has two lines",
		surface: "deep",
		argTypes: { open, phone: { control: "boolean" } },
		args: { open: false, phone: false },
		presets: { Desktop: {}, Phone: { phone: true } },
		frame: { height: 440 },
	}),
	account({
		component: "AuthShell",
		note: "the signed-out page frame: a 380px column; wide is a 980px wizard with an aside; steps is a 560px column with who is signed in",
		argTypes: { variant: select(["column", "wide", "steps"]) },
		args: { variant: "column" },
		presets: presetsOf("variant", ["column", "wide", "steps"]),
	}),
	account({
		component: "ConnectionCard",
		note: "a service connected through the App or a token, not connected, loading; a warning when the connection needs renewing",
		argTypes: { connected: { control: "boolean" }, variant: select(["App", "Token"], "Kind"), warning: { control: "boolean", label: "Needs renewing" }, loading: { control: "boolean" } },
		args: { connected: true, variant: "App", warning: false, loading: false },
		presets: { Connected: {}, Token: { variant: "Token" }, "Needs renewing": { warning: true }, "Not connected": { connected: false }, Loading: { loading: true } },
	}),
	account({
		component: "AgentAccountRow",
		note: "an agent account: signed in and active, a second account, pinned to a workspace, not signed in, expired, busy, on an API key",
		argTypes: {
			agentName: select(["Claude Code", "Codex", "Cursor"]),
			label: { control: "text" },
			status: select(["active", "pending", "expired"]),
			auth: select(["login", "api_key"]),
			active: { control: "boolean", label: "In use" },
			busy: { control: "boolean" },
			pinned: { control: "boolean", label: "Pinned to a workspace" },
		},
		args: { agentName: "Claude Code", label: "Claude Code", status: "active", auth: "login", active: true, busy: false, pinned: false },
		presets: {
			"Active": {},
			"Second account": { label: "Work account", active: false },
			Pinned: { label: "Client account", active: false, pinned: true },
			"Not signed in": { agentName: "Codex", label: "", status: "pending", active: false },
			Expired: { agentName: "Cursor", label: "hannah@northport.dev", status: "expired" },
			Busy: { agentName: "Codex", label: "Removing…", busy: true, active: false },
			"API key": { label: "Claude API key", auth: "api_key", active: false },
			"Rejected key": { agentName: "Codex", label: "Codex API key", status: "expired", auth: "api_key" },
		},
	}),
	account({
		component: "AgentAddPanel",
		note: "add-an-agent dialog body: sign in or paste an API key; with an error; the key half alone when a key is replaced",
		argTypes: { agentName: select(["Claude Code", "Codex", "Cursor"]), keyHint: { control: "text", label: "Key hint" }, error: { control: "text" }, variant: select(["add", "replace"]) },
		args: { agentName: "Claude Code", keyHint: "An Anthropic API key (sk-ant-…). Usage is billed to that key's account.", error: "", variant: "add" },
		presets: { Add: {}, "With error": { agentName: "Codex", keyHint: "An OpenAI API key.", error: "That is too short to be a key.", variant: "replace" } },
	}),
	account({
		component: "AgentLoginPanel",
		note: "sign-in dialog body: every phase of the paste-the-code and device flows",
		argTypes: { phase: select(loginPhases) },
		args: { phase: "awaiting_code" },
		presets: presetsOf("phase", loginPhases),
	}),
	account({
		component: "FeedbackDialog",
		note: "the header's Feedback button: kind, title, details, the page it is sent from",
		argTypes: { open, feedbackKind: select(["bug", "feature", "other"], "Kind"), title: { control: "text" }, body: { control: "text", label: "Details" } },
		args: { open: false, feedbackKind: "bug", title: "The canvas jumps when I paste", body: "" },
		presets: { Bug: {}, Feature: { feedbackKind: "feature", title: "Export a board as PDF" } },
		frame: { height: 520 },
	}),
	account({
		component: "FeatureCard",
		note: "a how-it-works card",
		surface: "deep",
		argTypes: { eyebrow: { control: "text" }, title: { control: "text" }, body: { control: "text" } },
		args: { eyebrow: "Board", title: "Dump context, unstructured", body: "Block notes, uploads, links, and live repos you can highlight down to the line. Chat with an agent that can generate assets or try code." },
		presets: {
			Board: {},
			Spec: { eyebrow: "Spec", title: "Approve every change", body: "spec.md is written from a canvas commit. AI edits arrive as added and removed blocks that you approve before anything is committed." },
			Work: { eyebrow: "Work", title: "Worktrees per spec", body: "Approval locks the spec and creates fresh worktrees across every repo. Watch tasks progress, queue instructions, or stop and redirect." },
		},
	}),
	account({
		component: "CardRow",
		note: "a settings row: an archived workspace with actions, an agent card with model chips",
		argTypes: { variant: select(["archived", "agent"]), title: { control: "text" }, description: { control: "text" } },
		args: { variant: "archived", title: "Asset library", description: "Archived 3 days ago. A read-only copy is kept for the retention period." },
		presets: { Archived: {}, Agent: { variant: "agent", title: "Claude Code", description: "Sign in with your Claude account" } },
	}),
	account({
		component: "DnsRecordList",
		note: "the records a runner's hosting domain needs: the TXT record with its token, the domain and the wildcard",
		argTypes: { txtOnly: { control: "boolean", label: "TXT record only" } },
		args: { txtOnly: false },
		presets: { All: {}, "TXT only": { txtOnly: true } },
	}),
	account({
		component: "DomainStatus",
		note: "a hosting domain: pending with what the last check found, verified, lapsed inside its grace period, failed",
		argTypes: {
			domain: { control: "text" },
			status: select(["pending", "verified", "failed"]),
			method: select(["none", "txt", "admin", "migrated"], "Verified by"),
			lastError: { control: "text", label: "Last check found" },
			checked: { control: "text" },
			graceUntil: { control: "text", label: "Grace until" },
		},
		args: { domain: "apps.northport.dev", status: "pending", method: "none", lastError: "_yard-verify.apps.northport.dev has no TXT record.", checked: "2m ago", graceUntil: "" },
		presets: {
			Pending: {},
			Verified: { status: "verified", method: "txt", lastError: "", checked: "3h ago" },
			Lapsed: { domain: "preview.northport.dev", checked: "", graceUntil: "16 Oct", lastError: "_yard-verify.preview.northport.dev has no TXT record." },
			Failed: { domain: "old.northport.dev", status: "failed", checked: "", lastError: "_yard-verify.old.northport.dev has TXT records, but none says yard-verify=…" },
		},
	}),
	footer({
		component: "FooterBar",
		note: "the footer; popovers anchor to it",
		argTypes: { historyOpen: { control: "action", target: "historyOpen", label: "History" }, saveOpen: { control: "action", target: "saveOpen", label: "Save" } },
		args: { historyOpen: false, saveOpen: false },
		frame: { height: 340 },
	}),
	footer({
		component: "FooterButton",
		note: "default, active, a dot (the health status: healthy, runner offline, lagging, not set up), a yellow unsaved chip",
		surface: "deep",
		argTypes: { label: { control: "text" }, dot: select(["none", "accent", "green", "red", "amber", "muted"]), tone: select(["default", "amber"]), active: { control: "boolean" }, mono: { control: "boolean" } },
		args: { label: "Terminal", dot: "none", tone: "default", active: false, mono: false },
		presets: {
			Default: { label: "Git" },
			Active: { active: true },
			Commit: { label: "a91f2c on main", dot: "accent" },
			Unsaved: { label: "3 unsaved changes", tone: "amber" },
			Healthy: { label: "Healthy", dot: "green" },
			Offline: { label: "Runner offline", dot: "red" },
			Lagging: { label: "Lagging", dot: "amber" },
			"Not set up": { label: "Not set up", dot: "muted" },
		},
	}),
	footer({
		component: "HistoryList",
		note: "head row tinted; a row opens its diff; Revert on older commits; a viewer (no Revert); loading; empty",
		argTypes: { variant: select(["commits", "loading", "empty"]), canRevert: { control: "boolean", label: "Can revert" }, title: { control: "text" } },
		args: { variant: "commits", canRevert: true, title: "Project history" },
		presets: { Commits: {}, Viewer: { canRevert: false }, Loading: { variant: "loading" }, Empty: { variant: "empty" } },
	}),
	footer({
		component: "HealthCard",
		note: "what the footer's health status opens: Connection, Runner (CPU, memory, disk), Storage; healthy, lagging, offline, not synced, a small or busy machine, a workspace at its CPU limit",
		argTypes: { scenario: select(healthScenarios), tab: select(["connection", "runner", "storage"]) },
		args: { scenario: "healthy", tab: "connection" },
		presets: { ...presetsOf("scenario", healthScenarios), "Runner tab": { tab: "runner" }, "Storage tab": { tab: "storage" } },
	}),
	footer({
		component: "BottomPanel",
		note: "the 230px shell under the canvas: tabs, close, body",
		argTypes: { tab: select(["git", "term"], "Tab"), open: { control: "boolean" } },
		args: { tab: "git", open: true },
		presets: { Git: {}, Terminal: { tab: "term" }, Closed: { open: false } },
		frame: { height: 300 },
	}),
	footer({
		component: "GitPanelRow",
		note: "a worktree row: repository, project, branch, additions and deletions, an action; long names truncate",
		surface: "deep",
		argTypes: {
			repo: { control: "text" },
			container: { control: "text", label: "Project" },
			branch: { control: "text" },
			additions: { control: "number", min: 0 },
			deletions: { control: "number", min: 0 },
			actionLabel: { control: "text", label: "Action" },
			actionDisabled: { control: "boolean", label: "Action disabled" },
		},
		args: { repo: "northport/atlas", container: "Undo for bulk delete", branch: "ctr/undo-for-bulk-delete", additions: 96, deletions: 12, actionLabel: "Open PR", actionDisabled: false },
		presets: {
			Default: {},
			"Disabled action": { container: "Billing banner copy", branch: "ctr/billing-banner-copy", additions: 0, deletions: 0, actionLabel: "View diff", actionDisabled: true },
			"Long names": { repo: "northport/design-system", container: "Asset grid keyboard navigation and focus rings across every view", branch: "ctr/asset-grid-keyboard-navigation-and-focus-rings", additions: 184, deletions: 37, actionLabel: "View diff" },
		},
	}),
	story(AppAModelPill, {
		component: "ModelPill",
		note: "the agent and model a request runs with: in the composer's toolbar, and in the new-project dialog when it asks for no text (a spec block's Write spec)",
		argTypes: { label: { control: "text" }, disabled: { control: "boolean" } },
		args: { label: "Claude Opus, high", disabled: false },
		presets: { Default: {}, "Long name": { label: "Codex gpt-5-codex, high effort" }, Disabled: { disabled: true } },
	}),
	story(AppAPlaceComposer, {
		component: "PlaceComposer",
		note: "the one chat composer: the room's chip first, the attach menu (this device, a screenshot, a repository, a search over the workspace), drops from the sidebar and the canvas, and what the chat reads under it",
		argTypes: { kind: select(["workspace", "project", "doc", "prototype", "canvas", "goal"], "Room"), droppable: { control: "boolean" }, disabled: { control: "boolean" } },
		args: { kind: "project", droppable: true, disabled: false },
		presets: { Project: {}, Workspace: { kind: "workspace" }, Doc: { kind: "doc" }, "Read-only": { disabled: true, droppable: false } },
	}),
];
