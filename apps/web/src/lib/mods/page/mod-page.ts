/**
 * The mod page's pure parts: its tabs, the pipelines read from the mod's files (each action and system with its
 * steps and their kind), a draft's change as a line diff, and a run's log as text. No state and no API: the page's
 * system (`mod-page.svelte.ts`) and the tab components use them, and the tests call them directly.
 */
import type { ModDetail, ModFileChange, ModFix, ModRunEntry } from "@yard/shared/contract";
import { lineDiff, splitLines } from "@yard/shared/merge";

export const MOD_TABS = ["overview", "setup", "how", "rules", "settings", "data", "keys", "webhooks", "runs", "manifest"] as const;
export type ModTab = (typeof MOD_TABS)[number];

export const TAB_LABEL: Record<ModTab, string> = {
	overview: "Overview",
	setup: "Set up",
	how: "How it runs",
	rules: "Rules for the agent",
	settings: "Settings",
	data: "Data and cache",
	keys: "Keys",
	webhooks: "Webhooks",
	runs: "Runs",
	manifest: "mod.json",
};

/** The tab a `?tab=` names, or Overview. */
export const tabOf = (value: string | null | undefined): ModTab => (MOD_TABS as readonly string[]).includes(value ?? "") ? (value as ModTab) : "overview";

// --- pipelines -------------------------------------------------------------------------------------------------

/** How a step shows: its badge, and the line that says what it does. */
export interface StepRow {
	type: string;
	id: string | null;
	name: string;
	detail: string;
}

export interface Pipeline {
	/** The action (`jira.move`) or system (`poll`). */
	key: string;
	kind: "action" | "system";
	label: string;
	description: string | null;
	/** What starts it: `every 5 min`, `webhook`, `agent tool`, `⌘K · Move it`, `project.ready`. */
	triggers: string[];
	/** It changes data or spends money: asks first. */
	write: boolean;
	file: string;
	steps: StepRow[];
	/** The file is missing or no steps could be read from it. */
	unreadable: boolean;
}

/** The badge a step's type shows with, as in the prototype: Script, HTTP, AI, Cache, You, … */
export function stepBadge(type: string): string {
	return (
		{
			script: "Script",
			http: "HTTP",
			ai: "AI",
			kv: "Cache",
			ask: "You",
			call: "Call",
			return: "Return",
			query: "Data",
			create: "Data",
			set: "Data",
			delete: "Data",
		}[type] ?? type
	);
}

const unquote = (v: string) => v.trim().replace(/^(["'])(.*)\1$/, "$2");

/** The top-level `key: value` pairs of a YAML flow map (`{ type: kv, op: get }`); nested maps stay as their text. */
function flowPairs(text: string): Record<string, string> {
	const inner = text.trim().replace(/^\{/, "").replace(/\}$/, "");
	const out: Record<string, string> = {};
	let depth = 0;
	let quote: string | null = null;
	let start = 0;
	const parts: string[] = [];
	for (let i = 0; i < inner.length; i++) {
		const ch = inner[i]!;
		if (quote) {
			if (ch === quote) quote = null;
		} else if (ch === '"' || ch === "'") quote = ch;
		else if (ch === "{" || ch === "[") depth++;
		else if (ch === "}" || ch === "]") depth--;
		else if (ch === "," && depth === 0) {
			parts.push(inner.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(inner.slice(start));
	for (const part of parts) {
		const at = part.indexOf(":");
		if (at > 0) out[part.slice(0, at).trim()] = unquote(part.slice(at + 1));
	}
	return out;
}

/** What a step does, in one line, from its fields. */
function stepDetail(f: Record<string, string>): string {
	switch (f.type) {
		case "http":
			return `${f.method ?? "GET"} ${f.url ?? ""}`.trim();
		case "script":
			return f.run ?? "";
		case "kv":
			return `${f.op ?? "get"} ${f.key ?? ""}${f.scope ? ` · ${f.scope}` : ""}${f.ttl ? ` · ${f.ttl} s` : ""}`;
		case "ai":
			return f.prompt ? `"${f.prompt}"` : "";
		case "call":
			return f.action ?? "";
		case "ask":
			return f.text ? `"${f.text}"` : "";
		case "query":
		case "create":
			return f.kind ?? "";
		case "set":
		case "delete":
			return f.entity ?? "";
		case "return":
			return f.value ?? "";
		default:
			return "";
	}
}

const STEP_NAME: Record<string, string> = { http: "Call", script: "Run script", kv: "Cache", ai: "Ask the AI", call: "Run", ask: "Ask first", return: "Answer", query: "Find", create: "Create", set: "Update", delete: "Delete" };

const row = (f: Record<string, string>): StepRow => ({ type: f.type ?? "?", id: f.id ?? null, name: f.id ? f.id.replace(/[-_]/g, " ").replace(/^./, (c) => c.toUpperCase()) : (STEP_NAME[f.type ?? ""] ?? f.type ?? "Step"), detail: stepDetail(f) });

/**
 * The steps of a steps file (`steps:` with a list), read well enough to show them: JSON, or YAML whose steps are
 * flow maps (`- { type: kv, … }`) or blocks (`- type: http` and the fields under it). Only scalar fields are read;
 * nested maps (a body, components) are left out of the line.
 */
export function parseSteps(text: string | undefined): StepRow[] {
	if (!text) return [];
	try {
		const data = JSON.parse(text) as { steps?: Record<string, unknown>[] };
		if (Array.isArray(data.steps)) return data.steps.map((s) => row(Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]))));
	} catch {
		// YAML: read below.
	}
	const steps: Record<string, string>[] = [];
	let current: Record<string, string> | null = null;
	let fieldIndent = -1;
	for (const line of text.split("\n")) {
		if (!line.trim() || line.trim().startsWith("#")) continue;
		const item = /^(\s*)-\s+(.*)$/.exec(line);
		if (item && (current === null || item[1]!.length < fieldIndent)) {
			const rest = item[2]!;
			if (rest.startsWith("{")) {
				steps.push(flowPairs(rest));
				current = null;
				fieldIndent = item[1]!.length + 2;
				continue;
			}
			current = {};
			steps.push(current);
			fieldIndent = item[1]!.length + 2;
			const kv = /^([\w$-]+):\s*(.*)$/.exec(rest);
			if (kv && kv[2]) current[kv[1]!] = unquote(kv[2]);
			continue;
		}
		if (!current) continue;
		const indent = line.length - line.trimStart().length;
		if (indent !== fieldIndent) continue;
		const kv = /^\s*([\w$-]+):\s*(.*)$/.exec(line);
		if (kv && kv[2] && !kv[2].startsWith("|") && !kv[2].startsWith(">")) current[kv[1]!] = unquote(kv[2]);
	}
	return steps.filter((s) => s.type).map(row);
}

type Manifest = {
	actions?: Record<string, { label?: string; description?: string; steps?: string; write?: boolean; tool?: boolean; on?: string[]; for?: string }>;
	systems?: Record<string, { steps?: string; on?: string[]; reads?: string[] }>;
};

/** Every action and system of the mod, with what starts it and its steps from the files. */
export function pipelinesOf(mod: Pick<ModDetail, "manifest" | "files">): Pipeline[] {
	const manifest = (mod.manifest ?? {}) as Manifest;
	const out: Pipeline[] = [];
	for (const [key, s] of Object.entries(manifest.systems ?? {})) {
		const steps = parseSteps(mod.files[s.steps ?? ""]);
		out.push({ key, kind: "system", label: key.replace(/^./, (c) => c.toUpperCase()), description: s.reads?.length ? `Keeps ${s.reads.join(", ")} up to date` : null, triggers: [...(s.on ?? []), "Sync now"], write: false, file: s.steps ?? "", steps, unreadable: !steps.length });
	}
	for (const [key, a] of Object.entries(manifest.actions ?? {})) {
		const steps = parseSteps(mod.files[a.steps ?? ""]);
		const triggers = [...(a.on ?? []).map((e) => `on ${e}`), ...(a.for ? [`menu of ${a.for}`] : []), `⌘K · ${a.label ?? key}`, ...(a.tool === false ? [] : ["agent tool"])];
		out.push({ key, kind: "action", label: a.label ?? key, description: a.description ?? null, triggers, write: !!a.write, file: a.steps ?? "", steps, unreadable: !steps.length });
	}
	return out;
}

// --- drafts ----------------------------------------------------------------------------------------------------

export interface DiffRow {
	op: "keep" | "del" | "add" | "skip";
	text: string;
	/** The line's number in the new text (`add`, `keep`) or the old one (`del`). */
	line: number | null;
}

/**
 * A file's change as red and green lines, with `context` unchanged lines around each change and a `skip` row for
 * the lines between. A new file is all green, a removed one all red.
 */
export function diffRows(change: Pick<ModFileChange, "before" | "after">, context = 2): { rows: DiffRow[]; added: number; removed: number } {
	const lines = lineDiff(splitLines(change.before ?? ""), splitLines(change.after ?? ""));
	let oldNo = 0;
	let newNo = 0;
	const all: DiffRow[] = lines.map((l) => {
		const text = l.text.replace(/\n$/, "");
		if (l.op === "del") return { op: "del", text, line: ++oldNo };
		if (l.op === "add") return { op: "add", text, line: ++newNo };
		oldNo++;
		return { op: "keep", text, line: ++newNo };
	});
	const near = all.map((_, i) => all.slice(Math.max(0, i - context), i + context + 1).some((r) => r.op !== "keep"));
	const rows: DiffRow[] = [];
	for (let i = 0; i < all.length; i++) {
		if (all[i]!.op !== "keep" || near[i]) rows.push(all[i]!);
		else if (rows.at(-1)?.op !== "skip") rows.push({ op: "skip", text: "", line: null });
	}
	return { rows, added: all.filter((r) => r.op === "add").length, removed: all.filter((r) => r.op === "del").length };
}

// --- runs ------------------------------------------------------------------------------------------------------

/** A run's result cell: `401`, `0.4 s`, `waiting`. */
export function runResult(run: Pick<ModRunEntry, "status" | "error" | "ms">): string {
	if (run.status === "waiting") return "waiting";
	if (run.status === "done") return run.ms >= 1000 ? `${(run.ms / 1000).toFixed(1)} s` : `${run.ms} ms`;
	const code = /\b([45]\d\d)\b/.exec(run.error ?? "")?.[1];
	return code ?? "failed";
}

/** A run's log as the lines the Runs tab shows: one per step, then how it ended. */
export function runLogLines(run: Pick<ModRunEntry, "steps" | "error" | "status">): string[] {
	const lines = run.steps.map((s, i) => `step ${i + 1} ${s.type.padEnd(7)}${s.id ? ` ${s.id}` : ""}  ${s.ok ? "ok" : "failed"} · ${Math.round(s.ms)} ms${s.note ? `  ${s.note}` : ""}`);
	if (run.error) lines.push(`stopped     ${run.error}`);
	else if (run.status === "waiting") lines.push("waiting for a person to approve");
	return lines;
}

/** About how many tokens a text is (4 characters a token). */
export const tokensOf = (text: string) => Math.ceil(text.length / 4);


// --- times -----------------------------------------------------------------------------------------------------

/** `Dec 3, 2026, 11:04 AM`: a draft's or a version's time. */
export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** `11:04` for a run today, `Dec 3 11:04` for an earlier one. */
export function clock(iso: string, now = new Date()): string {
	const d = new Date(iso);
	const time = d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
	return d.toDateString() === now.toDateString() ? time : `${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })} ${time}`;
}

/** `2m ago`, `3h ago`, `4d ago`: how long since. */
export function ago(iso: string, now = Date.now()): string {
	const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
	if (s < 60) return "just now";
	if (s < 3600) return `${Math.floor(s / 60)}m ago`;
	if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
	return `${Math.floor(s / 86_400)}d ago`;
}

/** Whose a key or a cached value is, in the words of the prototype. */
export const SCOPE_WORD: Record<string, string> = { org: "Org", person: "Each member", "member-optional": "Each member, or the org's", member: "Each member", project: "Project" };

// --- report broken ---------------------------------------------------------------------------------------------

/** Where a suggested fix takes the person: a tab (and a setup step), the editor, or Yard reading the run again. */
export type FixGo = { tab: ModTab; step?: number } | { edit: true } | { again: true } | null;

/** The button a suggested fix gets, and what it does. `wait` needs nothing: it clears by itself. */
export function fixAction(fix: ModFix): { label: string; go: FixGo } {
	switch (fix.kind) {
		case "secret":
		case "setup":
			return { label: fix.kind === "secret" ? "Set the key" : "Open setup", go: { tab: "setup", ...(fix.setupStep ? { step: fix.setupStep } : {}) } };
		case "webhook":
			return { label: "Open webhooks", go: { tab: "webhooks" } };
		case "draft":
		case "network":
			return { label: "Draft change", go: { edit: true } };
		case "retry":
			return { label: "Look again", go: { again: true } };
		default:
			return { label: "", go: null };
	}
}
