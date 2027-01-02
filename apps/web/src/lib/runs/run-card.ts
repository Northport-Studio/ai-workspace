/**
 * Run cards from turn activity (W11): what an agent turn's `chat_message.meta` says (the `agent-events` its runner
 * sent, kept as `activity` and `subagents`) as the props of a run card: its status, the tool calls (read, edit, bash,
 * fetch, with `+x −y` for edits), the tests it ran, its subagents, and whether there is a diff to approve. Every
 * shape a message ever kept goes through `normalizeChatMeta` first; rows it cannot read are skipped, not thrown.
 */
import { formatDuration, plural } from "@yard/shared";
import type { ChatActivity } from "@yard/shared/contract";
import { editTotals, toolStep, type ToolStep } from "@yard/shared/chat";
import { normalizeChatMeta } from "@yard/shared/normalize";

export type RunCardStatus = "running" | "done" | "failed" | "waiting";
export type SubagentRowStatus = "done" | "failed" | "running" | "pending";

export interface RunCardTests {
	passed: number;
	failed: number;
	skipped: number;
	/** The command that ran them. */
	command: string;
}

export interface RunCardSubagent {
	id: string;
	label: string;
	status: SubagentRowStatus;
	/** "12 tools · 41 s". */
	time: string;
}

export interface RunCardView {
	status: RunCardStatus;
	/** "4 tool calls · +18 −3". */
	sub: string;
	/** The turn's own calls (its subagents' are counted under them). */
	tools: ToolStep[];
	edits: { added: number; removed: number; files: number };
	tests: RunCardTests | null;
	subagents: RunCardSubagent[];
	/** What stopped it, when it failed. */
	error: string | null;
	/** The turn edited files: Approve diff / Request changes apply. */
	diff: boolean;
	provider: string | null;
}

/** What a turn entry carries (a `ChatMessageDto`'s fields, or its raw `meta`). */
export interface TurnShape {
	activity?: unknown;
	subagents?: unknown;
	error?: unknown;
	cancelled?: unknown;
	agent?: unknown;
	/** It is the live turn: activity without `done` is still going. */
	live?: boolean;
}

const isRecord = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);
const KINDS = new Set(["read", "edit", "run", "search", "other"]);

/** One kept activity row as a `ChatActivity`, whatever version wrote it; null when it has nothing to show. */
export function activityOf(x: unknown, index: number, live: boolean): ChatActivity | null {
	if (!isRecord(x)) return null;
	const label = typeof x.label === "string" ? x.label : typeof x.title === "string" ? x.title : null;
	if (!label) return null;
	const kind = typeof x.kind === "string" && KINDS.has(x.kind) ? (x.kind as ChatActivity["kind"]) : "other";
	return {
		id: typeof x.id === "string" ? x.id : `a${index}`,
		kind,
		label,
		...(typeof x.detail === "string" ? { detail: x.detail } : {}),
		...(typeof x.ok === "boolean" ? { ok: x.ok } : {}),
		done: typeof x.done === "boolean" ? x.done : !live,
		...(typeof x.input === "string" ? { input: x.input } : {}),
		...(typeof x.output === "string" ? { output: x.output } : {}),
		...(typeof x.parent === "string" ? { parent: x.parent } : {}),
	};
}

const TEST_COMMAND = /\b(bun test|vitest|jest|pytest|go test|cargo test|playwright test|npm (run )?test|pnpm (run )?test|yarn test|bun run test|mocha)\b/;

/** The tests a turn ran: the last test command's counts, read from its output (`12 pass`, `3 failed`, `5 passed, 1 failed`). */
export function testsOf(activity: readonly ChatActivity[]): RunCardTests | null {
	for (let i = activity.length - 1; i >= 0; i--) {
		const a = activity[i]!;
		if (a.kind !== "run" || !a.output) continue;
		const command = a.detail ?? a.label.replace(/^Ran /, "");
		if (!TEST_COMMAND.test(command)) continue;
		const n = (re: RegExp) => {
			const m = a.output!.match(re);
			return m ? Number(m[1]) : 0;
		};
		const passed = n(/(\d+)\s+(?:pass(?:ed|ing)?)\b/i);
		const failed = n(/(\d+)\s+(?:fail(?:ed|ing|ures?)?)\b/i);
		const skipped = n(/(\d+)\s+(?:skip(?:ped)?|todo)\b/i);
		if (passed + failed + skipped === 0) continue;
		return { passed, failed, skipped, command };
	}
	return null;
}

const seconds = (ms: number) => formatDuration(Math.max(1000, ms), { units: "spaced", from: "s" });

function subagentOf(x: unknown, live: boolean): RunCardSubagent | null {
	if (!isRecord(x) || typeof x.id !== "string") return null;
	const label = typeof x.description === "string" && x.description ? x.description : typeof x.agentType === "string" ? x.agentType : "Subagent";
	const s = x.status;
	const status: SubagentRowStatus = s === "completed" ? "done" : s === "failed" ? "failed" : s === "stopped" ? "failed" : s === "running" ? (live ? "running" : "done") : "pending";
	const parts = [typeof x.toolUses === "number" ? plural(x.toolUses, "tool") : null, typeof x.durationMs === "number" ? seconds(x.durationMs) : null].filter(Boolean);
	return { id: x.id, label, status, time: parts.join(" · ") };
}

/** The run card of one agent turn; null for a turn that used no tools and had no subagents (a plain reply). */
export function runCard(turn: TurnShape): RunCardView | null {
	const live = !!turn.live;
	let meta: Record<string, unknown>;
	try {
		meta = normalizeChatMeta({ activity: turn.activity ?? undefined, subagents: turn.subagents ?? undefined, error: turn.error ?? undefined, cancelled: turn.cancelled, agent: turn.agent });
	} catch {
		// A shape no version wrote: show what can be read of it.
		meta = { activity: Array.isArray(turn.activity) ? turn.activity : [], subagents: Array.isArray(turn.subagents) ? turn.subagents : [] };
	}
	const activity = ((meta.activity as unknown[] | undefined) ?? []).map((a, i) => activityOf(a, i, live)).filter((a): a is ChatActivity => !!a);
	const subagents = ((meta.subagents as unknown[] | undefined) ?? []).map((s) => subagentOf(s, live)).filter((s): s is RunCardSubagent => !!s);
	if (!activity.length && !subagents.length) return null;

	const steps = activity.map(toolStep);
	const tools = steps.filter((s) => !s.parent);
	const editSteps = steps.filter((s) => s.kind === "edit");
	const totals = editTotals(editSteps);
	const files = new Set(editSteps.map((s) => s.detail ?? s.label)).size;
	const error = isRecord(meta.error) && typeof meta.error.message === "string" ? meta.error.message : null;
	const tests = testsOf(activity);
	const status: RunCardStatus = live || steps.some((s) => s.status === "running") ? "running" : error ? "failed" : meta.cancelled === true ? "failed" : tests?.failed ? "failed" : "done";
	const sub = [
		plural(tools.length, "tool call"),
		// Not every agent says what an edit changed: then how many files, never "+0 −0" or a part of the sum.
		!editSteps.length ? null : editSteps.every((s) => s.added !== null) ? `+${totals.added} −${totals.removed}` : `${plural(files, "file")} edited`,
		subagents.length ? plural(subagents.length, "subagent") : null,
		meta.cancelled === true ? "stopped" : null,
	]
		.filter(Boolean)
		.join(" · ");
	const agent = meta.agent;
	return {
		status,
		sub,
		tools,
		edits: { ...totals, files },
		tests,
		subagents,
		error,
		diff: editSteps.length > 0 && !live,
		provider: isRecord(agent) && typeof agent.provider === "string" ? agent.provider : null,
	};
}

/** The run card of a raw `chat_message.meta`, as any version kept it. */
export function runCardOfMeta(meta: unknown, live = false): RunCardView | null {
	let m: Record<string, unknown>;
	try {
		m = normalizeChatMeta(meta);
	} catch {
		return null;
	}
	return runCard({ activity: m.activity, subagents: m.subagents, error: m.error, cancelled: m.cancelled, agent: m.agent, live });
}

/** A tool call's short name, as the card's row shows it (`read`, `edit`, `bash`, `fetch`, `search`, `agent`). */
export function toolName(kind: ToolStep["kind"]): string {
	return kind === "run" ? "bash" : kind;
}
