/**
 * The Problems panel (plan A20): what is wrong in the code on screen, from two places. The editor's own markers for
 * the open files (Monaco's syntax check), and the failures of the project's test runs (`Container.testRuns`), which are
 * linked to their run: while the project's agent works, "Claude is fixing 2 of these in run #1201" with Open run.
 */
import type { Run, TestRun } from "@yard/shared/contract";
import type { EditorMarker } from "./CodeEditor.svelte";

export type ProblemSeverity = "error" | "warning" | "info";

export interface Problem {
	id: string;
	severity: ProblemSeverity;
	message: string;
	path: string;
	/** 1-based; null when the source only names the file (a failing test). */
	line: number | null;
	col: number | null;
	source: "editor" | "test";
	/** The test run it came from. */
	testRun?: string;
}

/** "src/buffer.ts:12:4", or the path alone. */
export function problemPlace(p: Pick<Problem, "path" | "line" | "col">): string {
	return p.line ? `${p.path}:${p.line}${p.col ? `:${p.col}` : ""}` : p.path;
}

/** The failures of the last run of each command (going runs and the last ended ones), as rows. */
export function testProblems(runs: readonly TestRun[], repo: string | null): Problem[] {
	const latest = new Map<string, TestRun>();
	for (const run of runs) {
		if (repo && run.repo && run.repo !== repo) continue;
		const key = `${run.repo ?? ""}:${run.command}`;
		const had = latest.get(key);
		if (!had || had.startedAt < run.startedAt) latest.set(key, run);
	}
	const out: Problem[] = [];
	for (const run of latest.values())
		for (const [i, failure] of run.failures.entries())
			out.push({ id: `test:${run.id}:${i}`, severity: "error", message: `${failure.name} failed (${run.label})`, path: failure.file, line: null, col: null, source: "test", testRun: run.id });
	return out;
}

const ORDER: Record<ProblemSeverity, number> = { error: 0, warning: 1, info: 2 };

export interface ProblemsInput {
	/** The project's test runs, from its container row. */
	testRuns: () => readonly TestRun[];
	/** The repository of the worktree on screen: only its runs count. Null counts every run. */
	repo: () => string | null;
	/** The agent working in the project now, by name; null while none is. */
	agent: () => string | null;
	/** The run that agent is in, when the index has it. */
	run: () => Pick<Run, "id" | "number"> | null;
}

export class CodeProblems {
	/** Monaco's markers per open path. */
	#markers = $state.raw<Record<string, EditorMarker[]>>({});

	constructor(private readonly input: ProblemsInput) {}

	setMarkers(path: string, markers: EditorMarker[]): void {
		const had = this.#markers[path];
		if (!markers.length && !had) return;
		this.#markers = { ...this.#markers, [path]: markers };
	}

	/** Errors first, then warnings, then notes; by file and line inside each. */
	get rows(): Problem[] {
		const out: Problem[] = [];
		for (const [path, markers] of Object.entries(this.#markers))
			for (const [i, m] of markers.entries()) out.push({ id: `editor:${path}:${i}`, severity: m.severity, message: m.message, path, line: m.line, col: m.col, source: "editor" });
		out.push(...testProblems(this.input.testRuns(), this.input.repo()));
		return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.path.localeCompare(b.path) || (a.line ?? 0) - (b.line ?? 0));
	}

	get counts(): { errors: number; warnings: number } {
		const rows = this.rows;
		return { errors: rows.filter((r) => r.severity === "error").length, warnings: rows.filter((r) => r.severity === "warning").length };
	}

	/** "Claude is fixing 2 of these in run #1201": the failing tests while the project's agent works; null otherwise. */
	get fixing(): { text: string; runId: string | null } | null {
		const agent = this.input.agent();
		if (!agent) return null;
		const tests = this.rows.filter((r) => r.source === "test").length;
		if (!tests) return null;
		const run = this.input.run();
		return { text: `${agent} is fixing ${tests} of these${run ? ` in run #${run.number}` : ""}`, runId: run?.id ?? null };
	}

	/** F8: the problem after `current` (by id), round; the first without one. */
	next(current: string | null): Problem | null {
		const rows = this.rows;
		if (!rows.length) return null;
		const at = current ? rows.findIndex((r) => r.id === current) : -1;
		return rows[(at + 1) % rows.length]!;
	}
}
