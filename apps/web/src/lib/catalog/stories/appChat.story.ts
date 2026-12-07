import { defineStory, type ArgType, type Args, type Story } from "../story.ts";
import AppAccountStory from "./AppAccountStory.svelte";
import AppChatStory from "./AppChatStory.svelte";
import TogetherStory from "./TogetherStory.svelte";
import AppComposerStory from "./AppComposerStory.svelte";
import AppFooterStory from "./AppFooterStory.svelte";
import AppModelPillStory from "./AppModelPillStory.svelte";

const section = "app";
type Part = Omit<Story, "section" | "title" | "render"> & { render?: Story["render"] };
const story = (render: Story["render"], part: Part & { component: string }): Story =>
	defineStory({ title: part.component, section, render, ...part } as Story);
const chat = (p: Part & { component: string }) => story(AppChatStory, { ...p, args: { kind: p.component, ...p.args } });
const account = (p: Part & { component: string }) => story(AppAccountStory, { ...p, args: { kind: p.component, ...p.args } });
const footer = (p: Part & { component: string }) => story(AppFooterStory, { ...p, args: { kind: p.component, ...p.args } });
const select = (options: string[], label?: string): ArgType => ({ control: "select", options, label });
const open: ArgType = { control: "action", target: "open", label: "Open" };
const presetsOf = (key: string, values: string[]): Record<string, Args> => Object.fromEntries(values.map((v) => [v, { [key]: v }]));

const messageVariants = ["assistant", "user", "mentions", "references", "other author", "markdown", "image", "gallery", "table", "log", "git line", "memory kill", "via terminal"];
const pillKinds = ["file", "pull", "issue", "commit", "repo"];
const pillStates = ["none", "open", "merged", "draft", "closed"];
const healthScenarios = ["healthy", "lagging", "computer offline", "not synced", "small machine", "busy", "at CPU limit"];
const loginPhases = ["starting", "awaiting_code", "verifying (stale)", "awaiting_device", "authorized", "expired", "error, other computers", "error, no computer"];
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
		component: "ChatTurnRail",
		note: "the turns of a chat on the left of its feed: one tick per message of a person, the longer accent tick is the turn being read; hover says what it was, a click jumps. Hidden where nothing can hover",
		argTypes: { count: { control: "number", label: "Turns" }, earlier: { control: "boolean", label: "Earlier messages" } },
		args: { count: 6, earlier: false },
		presets: { Default: {}, "Earlier messages": { earlier: true }, "More than fit": { count: 40 } },
	}),
	chat({
		component: "ChatHead",
		note: "the head of a chat on its own: what it is about (kind, name, where it is); a block's chat with a back arrow",
		argTypes: { scope: select(["project", "doc", "prototype", "canvas"]) },
		args: { scope: "project" },
		presets: { Project: {}, Doc: { scope: "doc" }, "Prototype (back arrow)": { scope: "prototype" }, Canvas: { scope: "canvas" } },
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
		note: "the chat asks about a port that started listening in the box: publish it on the hosting computer, or open it privately; under the background work, never over the chat",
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
		component: "MentionChip",
		note: "a mention in a chat message: a file (a file link), a person in their avatar's hue, a doc, a block, a repository, a monitor, and a block that is gone",
		argTypes: {},
		args: {},
		presets: { "Every kind": {} },
	}),
	chat({
		component: "MessageMentions",
		note: "what a person's message was sent with, under its bubble: chips grouped by kind (labelled at two or more groups); past six, “+N more” shows the rest",
		argTypes: { variant: select(["grouped", "many", "one group"], "Row") },
		args: { variant: "grouped" },
		presets: presetsOf("variant", ["grouped", "many", "one group"]),
	}),
	chat({
		component: "MentionPeek",
		note: "the card a mention chip shows while the pointer rests on it or it has focus: a doc with its first lines, a failing flow, loading, and a block that is gone",
		argTypes: { variant: select(["doc", "monitor"], "Kind"), status: select(["ready", "loading", "missing"]) },
		args: { variant: "doc", status: "ready" },
		presets: { Doc: {}, Monitor: { variant: "monitor" }, Loading: { status: "loading" }, Missing: { status: "missing" } },
	}),
	chat({
		component: "GithubPeek",
		note: "the card a GitHub link shows while the pointer rests on it: a pull request, an issue, a commit, a file excerpt, loading, an error",
		argTypes: { variant: select(["pull", "issue", "commit", "file"], "Kind"), status: select(["ready", "loading", "error"]), state: select(pillStates), heading: { control: "text" } },
		args: { variant: "pull", status: "ready", state: "open", heading: "Keep long git requests open instead of ending in 502" },
		presets: { Pull: {}, Issue: { variant: "issue", state: "closed", heading: "Could not fetch main: Failed to fetch" }, Commit: { variant: "commit", state: "none", heading: "fix(canvas): re-subscribe document after a refused subscription" }, File: { variant: "file", state: "none", heading: "BulkActionBar.tsx" }, Loading: { status: "loading" }, Error: { status: "error" } },
	}),
	chat({
		component: "ComposerSuggest",
		note: "what a composer offers while typing: /commands at the start; after @, Resources (each with its kind's icon and folder) before the files; the highlighted row is picked with Enter or Tab",
		argTypes: { variant: select(["commands", "resources", "files"], "Offers"), active: { control: "range", min: 0, max: 3, step: 1, label: "Highlighted" }, placement: select(["above", "below"]) },
		args: { variant: "commands", active: 1, placement: "below" },
		presets: { Commands: {}, Resources: { variant: "resources", active: 0 }, Files: { variant: "files", active: 0 } },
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
	story(AppComposerStory, {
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
			attachmentCount: { control: "range", min: 0, max: 8, step: 1, label: "Attachments" },
			usage: { control: "boolean", label: "Usage ring" },
			dictation: { control: "boolean", label: "Mic" },
			modelLabel: { control: "text", label: "Model" },
		},
		args: { value: "", placeholder: "Ask about the workspace or the open project…", working: false, disabled: false, busy: "", editing: false, queuedCount: 0, attachmentCount: 0, usage: true, dictation: true, modelLabel: "Claude Opus, high" },
		presets: {
			Idle: {},
			Attachments: { attachmentCount: 2, value: "Use these as the context" },
			"Attachment previews": { attachmentCount: 8, value: "Every preview: uploading, ready, failed, video, text, PDF, a picture that cannot be drawn" },
			Working: { working: true, queuedCount: 1, value: "Also keep Undo working" },
			"Editing queued": { working: true, queuedCount: 3, editing: true, value: "Add a test for selecting across pages and tabs" },
			"Computer busy": { working: true, busy: "Computer busy", queuedCount: 1 },
			Disabled: { disabled: true, placeholder: "Computer offline: chat is read-only" },
		},
	}),
	story(AppComposerStory, {
		component: "ContextBudgetBar",
		note: "a chat composer's chips say how many tokens each takes (0 struck through: the agent gets none of it; + when some could not be read), and a slim bar under them adds them up against the model's window: amber from 80 %, red past it",
		argTypes: { context: { control: "select", options: ["ok", "near", "over"], label: "How full" }, usage: { control: "boolean", label: "Usage ring" } },
		args: { context: "near", usage: false, value: "What changed in the plan?" },
		presets: { "Room left": { context: "ok" }, "Near the limit": { context: "near" }, "Over the limit": { context: "over" } },
	}),
	account({
		component: "AccountPanel",
		note: "the account, last in the bar: you, your organisation with your role and its links, your settings, the theme in place (Light, Dark or System), Docs, feedback and Sign out",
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
		component: "DnsRecordList",
		note: "the records a computer's hosting domain needs: the TXT record with its token, the domain and the wildcard",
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
		note: "the slim bar under the work: history, unsaved, conflicts and the quick actions at its left; feedback, the computer and the status at its right",
		argTypes: { scenario: select(["busy", "clean"]) },
		args: { scenario: "busy" },
		presets: { Busy: {}, Clean: { scenario: "clean" } },
	}),
	footer({
		component: "FooterButton",
		note: "one item of the bar: a status with its icon, a plain action, the unsaved chip; a panel it opens shows as active",
		argTypes: { variant: select(["status", "action", "warn"]), title: { control: "text", label: "Label" }, canRevert: { control: "boolean", label: "Active" } },
		args: { variant: "status", title: "Connected", canRevert: false },
		presets: { Status: {}, Action: { variant: "action", title: "Terminal" }, Open: { variant: "action", title: "Terminal", canRevert: true }, Unsaved: { variant: "warn", title: "3 unsaved" } },
	}),
	footer({
		component: "BottomPanel",
		note: "the resizable panel under the work: its tabs, a close button and its body; it pushes the chat and the work up",
		argTypes: {},
		args: {},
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
		note: "what the computer's status opens: Connection, Computer (CPU, memory, disk), Storage; healthy, lagging, offline, not synced, a small or busy machine, a workspace at its CPU limit",
		argTypes: { scenario: select(healthScenarios), tab: select(["connection", "runner", "storage"]) },
		args: { scenario: "healthy", tab: "connection" },
		presets: { ...presetsOf("scenario", healthScenarios), "Computer tab": { tab: "runner" }, "Storage tab": { tab: "storage" } },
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
	story(AppModelPillStory, {
		component: "ModelPill",
		note: "the agent and model a request runs with: in the composer's toolbar, and in the new-project dialog when it asks for no text (a spec block's Write spec)",
		argTypes: { label: { control: "text" }, disabled: { control: "boolean" } },
		args: { label: "Claude Opus, high", disabled: false },
		presets: { Default: {}, "Long name": { label: "Codex gpt-5-codex, high effort" }, Disabled: { disabled: true } },
	}),
	story(TogetherStory, { component: "AgentMessageCard", note: "one agent to another, in the chat: who from, who for, what it attached", argTypes: {}, args: { kind: "AgentMessageCard" } }),
	story(TogetherStory, { component: "SecondOpinionCard", note: "another agent's answer the first agent has not seen, with Send, Ask a follow-up and Dismiss", argTypes: {}, args: { kind: "SecondOpinionCard" } }),
	story(TogetherStory, { component: "RemoteSessionCard", note: "an agent working on another computer, live: what it says, its steps and output while it runs, a summary once it ends; its folder there is kept", argTypes: { phase: { control: "select", options: ["starting", "running", "done", "failed", "stopped"] } }, args: { kind: "RemoteSessionCard", phase: "running" }, presets: { Running: { phase: "running" }, Starting: { phase: "starting" }, Done: { phase: "done" }, Failed: { phase: "failed" } } }),
	story(TogetherStory, { component: "StepsCard", note: "the steps an agent proposes, editable, by when they run", argTypes: {}, args: { kind: "StepsCard" } }),
	story(TogetherStory, { component: "FindingsTable", note: "who found what, with the reviewer's verdict", argTypes: {}, args: { kind: "FindingsTable" } }),
];
