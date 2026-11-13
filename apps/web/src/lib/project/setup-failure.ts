/**
 * A failed setup's detail (`SetupFailureDetail`) as a person reads and copies it: the git command, where it ran, how it
 * ended, the output, and in direct mode the git, git-lfs, PATH and HOME it had. Plain logic, tested on its own.
 */
import type { components } from "@yard/shared/client";

type Detail = NonNullable<components["schemas"]["SetupFailureDetail"]>;

/** `1.2 s`, `2 min 5 s`. */
export function durationText(ms: number): string {
	if (ms < 1000) return `${ms} ms`;
	if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`;
	const s = Math.round(ms / 1000);
	return `${Math.floor(s / 60)} min ${s % 60} s`;
}

/** How the command ended: "exit 128 after 3.4 s", "stopped after 2 min 0 s (time limit)". */
export function endedText(detail: Detail): string | null {
	const after = detail.durationMs !== undefined ? ` after ${durationText(detail.durationMs)}` : "";
	if (detail.timedOut) return `stopped${after} (time limit)`;
	if (detail.code !== undefined && detail.code !== null) return `exit ${detail.code}${after}`;
	return after ? `ended${after}` : null;
}

/** The labelled facts above the output, in the order they are shown. Empty ones are left out. */
export function detailRows(detail: Detail): { label: string; value: string }[] {
	const rows: { label: string; value: string }[] = [];
	const add = (label: string, value: string | null | undefined) => {
		if (value) rows.push({ label, value });
	};
	add("Step", [detail.step, detail.repo].filter(Boolean).join(" · ") || null);
	add("Command", detail.args?.length ? detail.args.join(" ") : null);
	add("Folder", detail.cwd);
	add("Ended", endedText(detail));
	add("git", detail.git ?? null);
	add("git-lfs", detail.gitLfs);
	add("HOME", detail.home);
	add("PATH", detail.path);
	return rows;
}

/** What Copy puts on the clipboard: every row, then the output. */
export function detailText(detail: Detail): string {
	const rows = detailRows(detail).map((row) => `${row.label}: ${row.value}`);
	return [...rows, "", detail.output ?? ""].join("\n").trim();
}
