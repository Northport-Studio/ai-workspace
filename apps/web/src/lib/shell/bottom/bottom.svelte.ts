/**
 * The bottom panel's parts (F43): which tab it shows (Terminal, Output, Problems), whether it fills the main area,
 * and what Output and Problems list. Whether it is open and how tall is the shell frame's (`ShellFrame.bottomOpen`,
 * `bottomHeight`, `setBottom`), so it follows the person; `LocalBottomFrame` stands in where there is no shell frame
 * (the catalog, tests).
 *
 * Anything on the page writes to them: `output.append("build", "…")`, `problems.set("tsc", [...])`.
 */
import { untrack } from "svelte";
import { BOTTOM, clampBottom } from "#lib/shell/frame.svelte.ts";

export type BottomTabId = "terminal" | "output" | "problems";
export const BOTTOM_TABS: { id: BottomTabId; label: string }[] = [
	{ id: "terminal", label: "Terminal" },
	{ id: "output", label: "Output" },
	{ id: "problems", label: "Problems" },
];

/** What the bottom panel reads off the shell frame. */
export interface BottomFrame {
	bottomOpen: boolean;
	bottomHeight: number;
	setBottom(change: { open?: boolean; height?: number }, mainHeight?: number): void;
}

export class LocalBottomFrame implements BottomFrame {
	bottomOpen = $state(false);
	bottomHeight = $state<number>(BOTTOM.height);
	constructor(open = false, height: number = BOTTOM.height) {
		this.bottomOpen = open;
		this.bottomHeight = height;
	}
	setBottom(change: { open?: boolean; height?: number }, mainHeight = 0): void {
		if (change.open !== undefined) this.bottomOpen = change.open;
		if (change.height !== undefined) this.bottomHeight = clampBottom(change.height, mainHeight);
	}
}

/** The panel's own choices: the tab, maximized. */
export class BottomView {
	active = $state<BottomTabId>("terminal");
	maximized = $state(false);

	/** `bottom.toggle`: opens on the tab it had, or closes. */
	toggle(frame: BottomFrame): void {
		const open = !untrack(() => frame.bottomOpen);
		frame.setBottom({ open });
		if (!open) this.maximized = false;
	}

	/** `bottom.terminal` and the like: open on that tab (a second press on the open tab closes the panel). */
	show(frame: BottomFrame, tab: BottomTabId): void {
		if (untrack(() => frame.bottomOpen) && untrack(() => this.active) === tab) return this.toggle(frame);
		this.active = tab;
		frame.setBottom({ open: true });
	}
}

export type OutputLevel = "info" | "warn" | "error";
export interface OutputLine {
	at: number;
	level: OutputLevel;
	text: string;
}
export interface OutputChannel {
	id: string;
	label: string;
	lines: OutputLine[];
}

/** Lines kept per channel. */
export const OUTPUT_MAX = 2000;

export class OutputLog {
	channels = $state.raw<OutputChannel[]>([]);
	/** The channel shown, or the first. */
	current = $state<string | null>(null);

	get shown(): OutputChannel | undefined {
		return this.channels.find((c) => c.id === this.current) ?? this.channels[0];
	}

	append(channel: string, text: string, level: OutputLevel = "info", label = channel, at = Date.now()): void {
		const list = untrack(() => this.channels);
		const lines = text.split("\n").map((line) => ({ at, level, text: line }));
		const found = list.find((c) => c.id === channel);
		const next: OutputChannel = found ? { ...found, lines: [...found.lines, ...lines].slice(-OUTPUT_MAX) } : { id: channel, label, lines: lines.slice(-OUTPUT_MAX) };
		this.channels = found ? list.map((c) => (c === found ? next : c)) : [...list, next];
	}

	clear(channel = untrack(() => this.shown?.id)): void {
		this.channels = untrack(() => this.channels).map((c) => (c.id === channel ? { ...c, lines: [] } : c));
	}
}

export type ProblemSeverity = "error" | "warning" | "info";
export interface Problem {
	severity: ProblemSeverity;
	message: string;
	/** Where: a path, and a line in it. */
	file?: string;
	line?: number;
	href?: string;
}

const RANK: Record<ProblemSeverity, number> = { error: 0, warning: 1, info: 2 };

export class ProblemList {
	/** By source (`tsc`, `lint`, a mod): a source sets its whole list again each time. */
	bySource = $state.raw<Record<string, Problem[]>>({});

	set(source: string, list: Problem[]): void {
		const { [source]: _, ...rest } = untrack(() => this.bySource);
		this.bySource = list.length ? { ...rest, [source]: list } : rest;
	}

	/** Every problem, errors first, then by file and line. */
	get all(): (Problem & { source: string })[] {
		return Object.entries(this.bySource)
			.flatMap(([source, list]) => list.map((p) => ({ ...p, source })))
			.sort((a, b) => RANK[a.severity] - RANK[b.severity] || (a.file ?? "").localeCompare(b.file ?? "") || (a.line ?? 0) - (b.line ?? 0));
	}

	get count(): number {
		return Object.values(this.bySource).reduce((n, list) => n + list.length, 0);
	}
}

/** The app's Output and Problems. */
export const output = new OutputLog();
export const problems = new ProblemList();
