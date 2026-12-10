/** Pure helpers for the chat feed. */

import { askedInEdit } from "@yard/shared/doc";
import { plural } from "@yard/shared";
import type { ChatLogTone } from "@yard/shared/ui";
import type { ChatGitEvent } from "@yard/shared/contract";
import { previewKind } from "#lib/files/preview-kind.ts";

export type StepKind = "read" | "edit" | "run" | "search" | "other";

/** What the tests the turn ran came to: the last run's counts. */
export interface TurnTests {
	passed: number;
	failed: number;
	unit: "tests" | "files" | "packages";
}

/**
 * `6 read, 7 edited, 14 tests pass`: what a turn's tool steps amount to, short enough for the tool row of a narrow
 * chat. An edit that asked in a doc counts its questions; the tests the turn ran, when known, say how they came out.
 */
export function activitySummary(steps: { kind: StepKind; asked?: number }[], tests: TurnTests | null = null): string {
	const count = (kind: StepKind) => steps.filter((step) => step.kind === kind && !step.asked).length;
	const [read, edit, run, search, other] = [count("read"), count("edit"), count("run"), count("search"), count("other")];
	const asked = steps.reduce((sum, step) => sum + (step.asked ?? 0), 0);
	const parts: string[] = [];
	if (read) parts.push(`${read} read`);
	if (edit) parts.push(`${edit} edited`);
	if (asked) parts.push(plural(asked, "question", "questions") + " asked");
	if (run) parts.push(plural(run, "command", "commands"));
	if (search) parts.push(plural(search, "search", "searches"));
	// Other steps are counted only when there is nothing else to say: the row stays short, and its list names them.
	if (other && !parts.length) parts.push(plural(other, "step", "steps"));
	if (tests) {
		const one = tests.unit.slice(0, -1);
		if (tests.failed) parts.push(`${plural(tests.failed, one, tests.unit)} ${tests.failed === 1 ? "fails" : "fail"}`);
		else if (tests.passed) parts.push(`${plural(tests.passed, one, tests.unit)} ${tests.passed === 1 ? "passes" : "pass"}`);
	}
	return parts.length ? parts.join(", ") : "No steps";
}

/**
 * The lines a turn's edits added and removed (`+212 −40`), from what each edit replaced: the lines both sides share at
 * the start and the end are not counted. Null when no step says what it changed.
 */
export function activityLines(steps: { changes?: EditChange[] }[]): { added: number; removed: number } | null {
	const changes = steps.flatMap((step) => step.changes ?? []);
	if (!changes.length) return null;
	let added = 0;
	let removed = 0;
	for (const change of changes) {
		const old = change.old ? change.old.split("\n") : [];
		const next = change.new ? change.new.split("\n") : [];
		let start = 0;
		while (start < old.length && start < next.length && old[start] === next[start]) start++;
		let end = 0;
		while (end < old.length - start && end < next.length - start && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
		removed += old.length - start - end;
		added += next.length - start - end;
	}
	return { added, removed };
}

/**
 * The streaming reply after a refetch. `snapshot` is the text the server had
 * when it answered; `deltas` are the pieces that arrived over the socket
 * while the request was out. Some of them are already in the snapshot: the
 * longest run of leading deltas that the snapshot ends with is skipped, the
 * rest is appended.
 */
export function mergeLiveText(snapshot: string, deltas: string[]): string {
	for (let known = deltas.length; known > 0; known--) {
		if (snapshot.endsWith(deltas.slice(0, known).join(""))) return snapshot + deltas.slice(known).join("");
	}
	return snapshot + deltas.join("");
}

/** `09:12`, the clock time a log line starts with. */
export function clockTime(iso: string): string {
	const at = new Date(iso);
	if (Number.isNaN(at.getTime())) return "";
	return `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
}

/**
 * The name a file was uploaded with. Uploads are stored as `<8 characters>-<name>`
 * (`.yard/attachments/jknh2wdf-notes.txt`) so two files with one name do not collide.
 */
export function fileName(path: string): string {
	const name = path.split("/").pop() || path;
	return /(^|\/)(\.yard\/attachments|uploads)\//.test(path) ? name.replace(/^[a-z0-9]{8}-(?=.)/, "") : name;
}

/** One marker of the turn rail: a message of a person, and what its tooltip says. */
export interface ChatTurnItem {
	id: string;
	label: string;
	time: string;
	author?: string;
}

const TURN_LABEL_MAX = 80;

/**
 * The turns of a chat: each `user` message starts one. The label is the message's first line with words on it, or the
 * files it came with. The author is named only in a chat with several writers, as on the message itself.
 */
export function chatTurns(messages: { id: string; role: string; text: string; attachments: string[]; createdAt: string; author?: { id: string; name: string } | null }[], me?: string): ChatTurnItem[] {
	const sent = messages.filter((message) => message.role === "user");
	const writers = new Set(sent.flatMap((message) => (message.author ? [message.author.id] : []))).size;
	return sent.map((message) => {
		const line = message.text.split("\n").map((one) => one.trim()).find(Boolean) ?? "";
		const label = line || message.attachments.map(fileName).join(", ") || "Message";
		const author = message.author && writers > 1 ? (message.author.id === me ? "You" : message.author.name) : undefined;
		return { id: message.id, label: label.length > TURN_LABEL_MAX ? `${label.slice(0, TURN_LABEL_MAX - 1)}…` : label, time: clockTime(message.createdAt), author };
	});
}

/**
 * Which turn is being read, as an index into `tops` (each turn's top, ascending, in the same coordinates as `viewTop`):
 * the last one past a line a third of the way down the view, the last one at the end of the feed, else the first.
 */
export function activeTurn(tops: number[], viewTop: number, viewHeight: number, atEnd: boolean): number {
	if (tops.length === 0) return -1;
	if (atEnd) return tops.length - 1;
	const line = viewTop + viewHeight / 3;
	let low = 0;
	let high = tops.length - 1;
	while (low < high) {
		const middle = Math.ceil((low + high) / 2);
		if (tops[middle]! <= line) low = middle;
		else high = middle - 1;
	}
	return low;
}

/** How a git line in a project's chat reads: a merge is good news, a conflict needs someone. */
export function gitTone(kind: ChatGitEvent["kind"]): ChatLogTone {
	if (kind === "pr_merged") return "green";
	if (kind === "pr_conflicting") return "red";
	if (kind === "pr_opened" || kind === "pr_reopened") return "accent";
	return "muted";
}

/** "Running agents (2)": the heading over the agents of a turn that still run. */
export function subagentsTitle(subagents: { status: string }[]): string {
	return `Running agents (${subagents.filter((s) => s.status === "running").length})`;
}

/** `View 6 completed agents`, and `5 done, 1 failed` beside it. */
export function completedAgents(subagents: { status: string }[]): { count: number; label: string; tally: string } | null {
	const ended = subagents.filter((s) => s.status !== "running");
	if (ended.length === 0) return null;
	const count = (status: string) => ended.filter((s) => s.status === status).length;
	const [done, failed, stopped] = [count("completed"), count("failed"), count("stopped")];
	const tally = [done ? `${done} done` : "", failed ? `${failed} failed` : "", stopped ? `${stopped} stopped` : ""].filter(Boolean).join(", ");
	return { count: ended.length, label: `View ${plural(ended.length, "completed agent", "completed agents")}`, tally };
}

/** A command line cut at its top-level `&&`: quotes, `$(…)` and backticks keep theirs. */
function andParts(command: string): string[] {
	const parts: string[] = [];
	let quote = "";
	let depth = 0;
	let from = 0;
	for (let i = 0; i < command.length; i++) {
		const ch = command[i]!;
		if (ch === "\\") i++;
		else if (quote) quote = ch === quote ? "" : quote;
		else if (ch === '"' || ch === "'" || ch === "`") quote = ch;
		else if (ch === "(") depth++;
		else if (ch === ")") depth = Math.max(0, depth - 1);
		else if (ch === "&" && command[i + 1] === "&" && depth === 0) {
			parts.push(command.slice(from, i).trim());
			from = i + 2;
			i++;
		}
	}
	parts.push(command.slice(from).trim());
	return parts.filter(Boolean);
}

/**
 * What a shell call did, apart from where: a leading `cd <folder> &&` is the folder it ran in, and what follows are
 * its commands, one per `&&`. A lone `cd` stays a command.
 */
export function splitCommand(command: string): { folder?: { name: string; path: string }; commands: string[] } {
	const parts = andParts(command);
	const cd = parts.length > 1 ? /^cd\s+(?:"([^"]+)"|'([^']+)'|(\S+))$/.exec(parts[0]!) : null;
	if (!cd) return { commands: parts };
	const path = cd[1] ?? cd[2] ?? cd[3]!;
	const name = path.replace(/\/+$/, "").split("/").pop() || path;
	return { folder: { name, path }, commands: parts.slice(1) };
}

const field = (input: Record<string, unknown>, names: string[]): string | undefined => {
	for (const name of names) if (typeof input[name] === "string" && input[name]) return input[name] as string;
	return undefined;
};

/** A step as the feed draws it: a command apart from its folder, a sent message as what it says and to whom. */
export interface ShapedStep {
	label: string;
	detail?: string;
	folder?: { name: string; path: string };
	commands?: string[];
	command?: string;
	message?: string;
	thread?: string;
	/** An edit that put questions into a doc (```question fences): how many. */
	asked?: number;
	/** What an edit replaced, per file: shown as removed and added lines instead of the raw input. */
	changes?: EditChange[];
}

export interface EditChange {
	file: string;
	old: string;
	new: string;
}

/** The blocks of a `yard edit` command (`docker/box/yard-edit.ts`), read for display only; [] for any other command. */
function yardEditChanges(command: string): EditChange[] {
	const inner = /^\s*(?:ba)?sh\s+-l?c\s+'([\s\S]*)'\s*$/.exec(command)?.[1] ?? command;
	if (!/^\s*(?:cd\s+\S+\s*&&\s*)?yard\s+edit\b/.test(inner)) return [];
	return [...inner.matchAll(/^<<<<edit\s+(?:--all\s+)?(.+?)[ \t]*\n([\s\S]*?)\n====edit\n([\s\S]*?)\n?>>>>edit$/gm)].map((m) => ({ file: m[1]!, old: m[2]!, new: m[3]! }));
}

/**
 * What an edit step changed, from its input: an edit tool's `old_string`/`new_string` (or a list of them), a write
 * tool's `content`, or the blocks of a `yard edit` command. Null when it says none of these.
 */
export function editChanges(input: string): EditChange[] | null {
	let value: unknown = input;
	try {
		value = JSON.parse(input);
	} catch {
		// Not JSON: a command line as it was run (Codex's).
	}
	if (typeof value === "string") return yardEditChanges(value).length ? yardEditChanges(value) : null;
	if (!value || typeof value !== "object" || Array.isArray(value)) return null;
	const i = value as Record<string, unknown>;
	const file = field(i, ["file_path", "path", "notebook_path"]) ?? "";
	const pair = (e: Record<string, unknown>): EditChange | null => {
		const old = field(e, ["old_string", "old_str", "oldText"]);
		const next = typeof e.new_string === "string" ? e.new_string : typeof e.new_str === "string" ? e.new_str : typeof e.newText === "string" ? e.newText : undefined;
		return old !== undefined && next !== undefined ? { file, old, new: next } : null;
	};
	const changes = Array.isArray(i.edits) ? i.edits.flatMap((e) => (e && typeof e === "object" ? (pair(e as Record<string, unknown>) ?? []) : [])) : [pair(i)].filter((c): c is EditChange => !!c);
	if (!changes.length && typeof i.content === "string" && file) changes.push({ file, old: "", new: i.content });
	if (!changes.length && typeof i.command === "string") changes.push(...yardEditChanges(i.command));
	return changes.length ? changes : null;
}

/**
 * Shell calls say what ran, with the folder as a tag (`Ran 2 commands [ai-workspace]`); a call that sends a message
 * (`SendMessage`) says who it went to and shows the message. `agents` are the turn's subagents: a message to one of
 * them names it and can open its thread.
 */
export function shapeStep<T extends { kind: string; label: string; detail?: string; input?: string; done?: boolean }>(step: T, agents: { id: string; description: string; agentType?: string }[] = []): T & Partial<ShapedStep> {
	// The agent asked in a doc: "Asked in the doc · Open questions · 2".
	const asked = step.kind === "edit" && step.input ? askedInEdit(step.input) : null;
	if (asked) return { ...step, label: "Asked in the doc", detail: `${asked.section || "this doc"} · ${asked.count}`, asked: asked.count };
	const changes = step.kind === "edit" && step.input ? editChanges(step.input) : null;
	if (changes) return { ...step, changes };
	if (step.kind === "run" && step.detail) {
		const { folder, commands } = splitCommand(step.detail);
		if (commands.length === 0) return step;
		const verb = step.done === false ? "Running" : "Ran";
		return commands.length === 1 ? { ...step, label: verb, detail: commands[0], folder, commands, command: step.detail } : { ...step, label: `${verb} ${commands.length} commands`, detail: undefined, folder, commands, command: step.detail };
	}
	if (step.kind !== "other" || !step.input) return step;
	let input: unknown;
	try {
		input = JSON.parse(step.input);
	} catch {
		return step;
	}
	if (!input || typeof input !== "object" || Array.isArray(input)) return step;
	const message = field(input as Record<string, unknown>, ["message", "content", "text"]);
	if (!message) return step;
	const to = field(input as Record<string, unknown>, ["to", "recipient", "agent", "agent_id", "name", "project"]);
	const agent = to ? agents.find((a) => a.id === to || a.description === to || a.agentType === to) : undefined;
	return /^send_?message$/i.test(step.label) || to ? { ...step, label: to ? "Sent a message to" : "Sent a message", detail: agent?.description ?? to, message, thread: agent?.id } : { ...step, message };
}

/** Steps that read or changed a file carry its path: those open the file, and a picture that was read is shown. Every step is shaped (`shapeStep`). */
export function linkSteps<T extends { kind: string; label: string; detail?: string; input?: string; done?: boolean }>(
	steps: T[],
	fileHref?: (text: string) => string | null,
	fileSrc?: (path: string) => string | null,
	agents: { id: string; description: string; agentType?: string }[] = [],
): (T & Partial<ShapedStep> & { href?: string; image?: string })[] {
	return steps.map((raw) => {
		const step = shapeStep(raw, agents);
		if ((step.kind !== "read" && step.kind !== "edit") || !step.detail || step.asked) return step;
		const href = fileHref?.(step.detail) ?? undefined;
		const image = step.kind === "read" && previewKind(step.detail) === "image" ? (fileSrc?.(step.detail) ?? undefined) : undefined;
		return href || image ? { ...step, href, image } : step;
	});
}

/** The main agent's own steps, linked: a subagent's are shown in its thread, and its `Delegated:` step opens that thread. */
export function mainSteps<T extends { id: string; kind: string; label: string; detail?: string; input?: string; done?: boolean; parent?: string | null }>(
	steps: T[],
	subagents: { id: string; description: string; agentType?: string }[] | undefined,
	fileHref?: (text: string) => string | null,
	fileSrc?: (path: string) => string | null,
): (T & Partial<ShapedStep> & { href?: string; image?: string; opens?: boolean })[] {
	return linkSteps(steps.filter((step) => !step.parent), fileHref, fileSrc, subagents).map((step) => (subagents?.some((s) => s.id === step.id) ? { ...step, opens: true } : step));
}
