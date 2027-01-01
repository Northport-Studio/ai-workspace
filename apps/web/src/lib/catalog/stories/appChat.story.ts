import { defineStory, type ArgType, type Args, type Story } from "../story.ts";
import AppAccountStory from "./AppAccountStory.svelte";
import AppChatStory from "./AppChatStory.svelte";
import AppComposerStory from "./AppComposerStory.svelte";
import AppModelPillStory from "./AppModelPillStory.svelte";

const section = "app";
type Part = Omit<Story, "section" | "title" | "render"> & { render?: Story["render"] };
const story = (render: Story["render"], part: Part & { component: string }): Story =>
	defineStory({ title: part.component, section, render, ...part } as Story);
const chat = (p: Part & { component: string }) => story(AppChatStory, { ...p, args: { kind: p.component, ...p.args } });
const account = (p: Part & { component: string }) => story(AppAccountStory, { ...p, args: { kind: p.component, ...p.args } });
const select = (options: string[], label?: string): ArgType => ({ control: "select", options, label });
const open: ArgType = { control: "action", target: "open", label: "Open" };
const presetsOf = (key: string, values: string[]): Record<string, Args> => Object.fromEntries(values.map((v) => [v, { [key]: v }]));

const messageVariants = ["assistant", "user", "mentions", "references", "other author", "markdown", "image", "gallery", "table", "log", "git line", "memory kill", "via terminal"];
const pillKinds = ["file", "pull", "issue", "commit", "repo"];
const pillStates = ["none", "open", "merged", "draft", "closed"];
const loginPhases = ["starting", "awaiting_code", "verifying (stale)", "awaiting_device", "authorized", "expired", "error, other computers", "error, no computer"];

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
		component: "ChatHead",
		note: "the head of a chat on its own: what it is about (kind, name, where it is); a block's chat with a back arrow",
		argTypes: { scope: select(["project", "doc", "prototype", "canvas"]) },
		args: { scope: "project" },
		presets: { Project: {}, Doc: { scope: "doc" }, "Prototype (back arrow)": { scope: "prototype" }, Canvas: { scope: "canvas" } },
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
		component: "TokenField",
		note: "the text box of the chat and Messages composers: each [[kind:target]](label) reference shows as one @label chip, the pointer on it shows its kind and id, Backspace takes the whole chip; what is sent stays the markup the agent reads",
		argTypes: { variant: select(["chips", "plain"], "Text") },
		args: { variant: "chips" },
		presets: { Chips: {}, Plain: { variant: "plain" } },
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
		note: "Enter sends, Shift+Enter newline; / for commands, @ for files, the mic dictates; the usage ring; Queue, Steer and Stop while working; queued messages can be edited, steered or cleared; context chips with their sizes and the budget bar, a failed upload, offline, read-only, the agent menu (Open agent menu), a phone's width",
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
			context: select(["none", "ok", "near", "over"], "Context chips"),
			failed: { control: "boolean", label: "Upload failed" },
			suggest: select(["none", "commands", "mentions"], "Offers"),
			offline: { control: "boolean" },
			width: select(["panel", "phone", "wide"], "Width"),
		},
		args: { value: "", placeholder: "Ask about the workspace or the open project…", working: false, disabled: false, busy: "", editing: false, queuedCount: 0, attachmentCount: 0, usage: true, dictation: true, modelLabel: "Claude Opus, high", context: "none", failed: false, suggest: "none", offline: false, width: "panel" },
		presets: {
			Idle: {},
			Draft: { value: "Add bulk select to the asset grid. Shift-click selects a range, and the bar at the bottom shows how many are selected." },
			"Context near the limit": { context: "near", value: "What changed in the plan since Monday?" },
			"Context over the limit": { context: "over", value: "Compare the launch plan with the signups" },
			"Upload failed": { failed: true, value: "The sketch and the full-size photo" },
			"/ commands": { suggest: "commands", value: "/" },
			"@ files": { suggest: "mentions", value: "Look at @asset" },
			Offline: { offline: true, value: "Kept until the connection is back" },
			"No permission": { disabled: true, usage: false, dictation: false, placeholder: "You can read this chat but not write in it" },
			Phone: { width: "phone", context: "ok", attachmentCount: 2, value: "Use these as the context" },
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
		component: "AuthShell",
		note: "the signed-out page frame: a 380px column; wide is a 980px wizard with an aside; steps is a 560px column with who is signed in",
		argTypes: { variant: select(["column", "wide", "steps"]) },
		args: { variant: "column" },
		presets: presetsOf("variant", ["column", "wide", "steps"]),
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

	story(AppModelPillStory, {
		component: "ModelPill",
		note: "the agent and model a request runs with: in the composer's toolbar, and in the new-project dialog when it asks for no text (a spec block's Write spec)",
		argTypes: { label: { control: "text" }, disabled: { control: "boolean" } },
		args: { label: "Claude Opus, high", disabled: false },
		presets: { Default: {}, "Long name": { label: "Codex gpt-5-codex, high effort" }, Disabled: { disabled: true } },
	}),
];
