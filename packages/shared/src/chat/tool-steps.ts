/**
 * A turn's tool calls as run steps (W11, W43): what kind each is (read, edit, bash, fetch, search, a subagent), its
 * status, and for an edit the lines it added and removed, read from the call's input (`old_string`/`new_string`,
 * `content`, `edits[]`, an `apply_patch` patch). The run card and the run detail page both draw these.
 */
import type { ChatActivity } from "../contract/agent.ts";

export type ToolStepKind = "read" | "edit" | "run" | "search" | "fetch" | "agent" | "other";
export type ToolStepStatus = "done" | "failed" | "running";

export interface ToolStep {
	id: string;
	kind: ToolStepKind;
	label: string;
	detail: string | null;
	status: ToolStepStatus;
	added: number | null;
	removed: number | null;
	/** The subagent it belongs to (`ChatActivity.parent`). */
	parent: string | null;
}

const lines = (s: unknown): number => (typeof s === "string" && s.length ? s.split("\n").length : 0);

function parseInput(input: string | undefined): Record<string, unknown> | null {
	if (!input) return null;
	try {
		const v = JSON.parse(input) as unknown;
		return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
	} catch {
		return null;
	}
}

/** Lines added and removed by an edit call's input; null when the input says nothing of it. */
export function editCounts(input: string | undefined): { added: number; removed: number } | null {
	const i = parseInput(input);
	if (!i) {
		// A raw patch (`apply_patch` sends one as text).
		if (input && /^\*\*\* (Begin Patch|Update File|Add File)/m.test(input)) return patchCounts(input);
		return null;
	}
	if (typeof i.patch === "string" || typeof i.input === "string") return patchCounts(String(i.patch ?? i.input));
	if (Array.isArray(i.edits)) {
		let added = 0;
		let removed = 0;
		for (const e of i.edits as Record<string, unknown>[]) {
			added += lines(e?.new_string);
			removed += lines(e?.old_string);
		}
		return { added, removed };
	}
	if ("new_string" in i || "old_string" in i) return { added: lines(i.new_string), removed: lines(i.old_string) };
	if (typeof i.content === "string") return { added: lines(i.content), removed: 0 };
	if (typeof i.new_source === "string") return { added: lines(i.new_source), removed: 0 };
	return null;
}

function patchCounts(patch: string): { added: number; removed: number } {
	let added = 0;
	let removed = 0;
	for (const l of patch.split("\n")) {
		if (l.startsWith("+++") || l.startsWith("---") || l.startsWith("***")) continue;
		if (l.startsWith("+")) added++;
		else if (l.startsWith("-")) removed++;
	}
	return { added, removed };
}

function kindOf(a: Pick<ChatActivity, "kind" | "label">): ToolStepKind {
	if (a.kind === "read" && a.label.startsWith("Fetched")) return "fetch";
	if (a.kind === "other" && a.label.startsWith("Delegated")) return "agent";
	return a.kind;
}

/** One activity row as a step. */
export function toolStep(a: ChatActivity): ToolStep {
	const kind = kindOf(a);
	const counts = kind === "edit" ? editCounts(a.input) : null;
	return {
		id: a.id,
		kind,
		label: a.label,
		detail: a.detail ?? null,
		status: !a.done ? "running" : a.ok === false ? "failed" : "done",
		added: counts?.added ?? null,
		removed: counts?.removed ?? null,
		parent: a.parent ?? null,
	};
}

/** The edits' totals of a turn: `+x −y` over every edit step. */
export function editTotals(steps: readonly Pick<ToolStep, "added" | "removed">[]): { added: number; removed: number } {
	let added = 0;
	let removed = 0;
	for (const s of steps) {
		added += s.added ?? 0;
		removed += s.removed ?? 0;
	}
	return { added, removed };
}
