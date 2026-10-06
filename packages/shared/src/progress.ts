/**
 * The progress file an agent keeps in a project: `.yard/progress.md` in the task directory. Frontmatter for where the
 * work stands, then the steps, optionally grouped under `## Phase N: <title>` headings:
 *
 * ```markdown
 * ---
 * state: working            # planning | working | blocked | done
 * current_phase: 2
 * updated: 2026-10-04T18:40:00Z
 * last_action: Wiring the progress event into the API
 * ---
 *
 * ## Phase 1: The parser
 * - [x] 1. Parser in packages/shared — commit 3f2a1c9
 * - [~] 2. Contract field
 *   Note: schema written, codegen not run yet.
 * - [ ] 3. …
 * - [!] 4. Migration — blocked: needs a decision on …
 * ```
 *
 * The agent writes it by hand, so the parser forgives: unknown values become null or `pending`, and it never throws.
 */

export const PROGRESS_FILE = ".yard/progress.md";

export const PROGRESS_STATES = ["planning", "working", "blocked", "done"] as const;
export type ProgressState = (typeof PROGRESS_STATES)[number];
export type ProgressStepStatus = "pending" | "in_progress" | "done" | "blocked";

export interface ProgressStep {
	/** The step's number as written (`3.`), numbered across phases. Null when it has none. */
	n: number | null;
	text: string;
	status: ProgressStepStatus;
	/** The indented `Note:` lines under it: what the next agent needs to know. */
	note: string | null;
	/** A short commit hash named in the step (`— commit 3f2a1c9`). */
	commit: string | null;
}

export interface ProgressPhase {
	/** Null for the steps of a file without phases (or written before its first phase heading). */
	title: string | null;
	steps: ProgressStep[];
}

export interface ProjectProgress {
	state: ProgressState | null;
	/** 1-based, as written in the frontmatter. */
	currentPhase: number | null;
	updated: string | null;
	lastAction: string | null;
	phases: ProgressPhase[];
}

/** At most this many steps are read; the rest of the file is ignored. */
export const PROGRESS_MAX_STEPS = 200;
/** Characters kept of a step, a note, the last action and a phase title. */
export const PROGRESS_MAX_TEXT = 500;
/** Characters of the file that are read at all. */
const MAX_INPUT = 256 * 1024;

const MARKERS: Record<string, ProgressStepStatus> = { " ": "pending", "": "pending", "~": "in_progress", x: "done", X: "done", "!": "blocked" };
const FRONTMATTER = /^﻿?[ \t]*---[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*---[ \t]*(?:\r?\n|$)/;
const PHASE = /^#{2,4}\s+phase\b\s*(\d+)?\s*[:.\-–—]?\s*(.*?)\s*#*\s*$/i;
const STEP = /^[-*+]\s+\[(.?)\]\s*(.*)$/;
const NUMBER = /^(\d{1,4})[.)]\s+/;
const COMMIT = /\bcommit\s+`?([0-9a-f]{7,40})\b/i;

const clip = (text: string): string => (text.length > PROGRESS_MAX_TEXT ? `${text.slice(0, PROGRESS_MAX_TEXT - 1)}…` : text);

function unquote(raw: string): string {
	const value = raw.trim();
	if (value.length >= 2 && (value[0] === '"' || value[0] === "'") && value.at(-1) === value[0]) return value.slice(1, -1);
	// An unquoted value ends at a ` #` comment.
	return value.replace(/\s+#.*$/, "").trim();
}

function frontmatter(block: string): Record<string, string> {
	const fields: Record<string, string> = {};
	for (const line of block.split(/\r?\n/)) {
		const m = line.match(/^\s*([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
		if (m) fields[m[1]!.toLowerCase().replace(/-/g, "_")] = unquote(m[2]!);
	}
	return fields;
}

/**
 * Reads a progress file. Null for an empty file, or one with neither frontmatter nor steps. Never throws.
 */
export function parseProgressFile(text: string | null | undefined): ProjectProgress | null {
	try {
		return parse(typeof text === "string" ? text.slice(0, MAX_INPUT) : "");
	} catch {
		return null;
	}
}

function parse(text: string): ProjectProgress | null {
	if (!text.trim()) return null;
	const head = text.match(FRONTMATTER);
	const fields = head ? frontmatter(head[1]!) : {};
	const body = head ? text.slice(head[0].length) : text;

	const state = (PROGRESS_STATES as readonly string[]).includes(fields.state?.toLowerCase() ?? "") ? (fields.state!.toLowerCase() as ProgressState) : null;
	const phaseNumber = Number(fields.current_phase);
	const currentPhase = /^\d+$/.test(fields.current_phase ?? "") && phaseNumber >= 1 ? phaseNumber : null;
	const updated = fields.updated && !Number.isNaN(Date.parse(fields.updated)) ? fields.updated : null;
	const lastAction = fields.last_action ? clip(fields.last_action) : null;

	const phases: ProgressPhase[] = [{ title: null, steps: [] }];
	let count = 0;
	let last: ProgressStep | null = null;
	let inFence = false;
	for (const raw of body.split(/\r?\n/)) {
		if (/^\s*(```|~~~)/.test(raw)) inFence = !inFence;
		if (inFence) continue;
		const line = raw.trimEnd();
		const indented = /^\s+\S/.test(line);
		if (!indented) {
			const phase = line.match(PHASE);
			if (phase) {
				phases.push({ title: clip(phase[2]!.trim()) || `Phase ${phase[1] ?? phases.length}`, steps: [] });
				last = null;
				continue;
			}
			const step = line.match(STEP);
			if (step) {
				last = null;
				if (count >= PROGRESS_MAX_STEPS) continue;
				let words = step[2]!.trim();
				const number = words.match(NUMBER);
				if (number) words = words.slice(number[0].length);
				last = { n: number ? Number(number[1]) : null, text: clip(words.trim()), status: MARKERS[step[1]!] ?? "pending", note: null, commit: words.match(COMMIT)?.[1]?.toLowerCase() ?? null };
				phases.at(-1)!.steps.push(last);
				count++;
				continue;
			}
			// Any other line at the margin ends the step above it.
			if (line.trim()) last = null;
			continue;
		}
		if (!last) continue;
		const words = line.trim();
		const note = words.match(/^(?:[-*]\s+)?note\s*:\s*(.*)$/i);
		if (note) last.note = clip(last.note ? `${last.note}\n${note[1]!.trim()}` : note[1]!.trim());
		else if (last.note !== null) last.note = clip(`${last.note} ${words}`);
	}

	const kept = phases.filter((phase, i) => i > 0 || phase.steps.length > 0);
	if (!head && kept.every((phase) => phase.steps.length === 0)) return null;
	return { state, currentPhase, updated, lastAction, phases: kept };
}

/** Where the work in a progress file stands, counted across all phases. */
export interface ProgressSummary {
	done: number;
	total: number;
	/** The step being worked on (`[~]`), else the first one not done. */
	current: ProgressStep | null;
	/** Only when the file has phases (headings): which one is current, 1-based, of how many. */
	phase: { current: number; total: number; title: string } | null;
	/** `state: blocked`, or a step marked `[!]`. */
	blocked: boolean;
}

export function summarizeProgress(progress: ProjectProgress): ProgressSummary {
	const steps = progress.phases.flatMap((phase) => phase.steps);
	const done = steps.filter((step) => step.status === "done").length;
	const current = steps.find((step) => step.status === "in_progress") ?? steps.find((step) => step.status !== "done") ?? null;
	const blocked = progress.state === "blocked" || steps.some((step) => step.status === "blocked");
	const titled = progress.phases.filter((phase) => phase.title !== null);
	let phase: ProgressSummary["phase"] = null;
	if (titled.length > 0) {
		const holding = current ? titled.findIndex((p) => p.steps.includes(current)) : -1;
		const written = progress.currentPhase !== null && progress.currentPhase <= titled.length ? progress.currentPhase - 1 : -1;
		// The step being worked on says where the work is; the frontmatter is the fallback (it may lag behind).
		const index = holding >= 0 ? holding : written >= 0 ? written : progress.state === "done" || done === steps.length ? titled.length - 1 : 0;
		phase = { current: index + 1, total: titled.length, title: titled[index]!.title! };
	}
	return { done, total: steps.length, current, phase, blocked };
}
