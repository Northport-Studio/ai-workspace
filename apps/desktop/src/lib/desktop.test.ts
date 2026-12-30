import { describe, expect, test } from "bun:test";
import type { DesktopState } from "@yard/shared/desktop";
import { type LocalRun, localRuns, recentProjects, trayState } from "./desktop.svelte.ts";

const run = (workspace: string, startedAt: string): LocalRun => ({ id: `${workspace}-${startedAt}`, workspace, kind: "run", state: "running", url: null, startedAt });

function desk(over: Partial<DesktopState> & { runs?: LocalRun[] } = {}): DesktopState {
	return {
		runner: { workspaces: [{ id: "a", org: "o", busy: [] }, { id: "b", org: "o", busy: [] }, { id: "c", org: "o", busy: [] }], connected: true, control: { paused: false }, agents: { working: 0, queued: 0, limit: 2 } },
		workspaceNames: { a: "Alpha", b: "Beta" },
		problem: null,
		control: null,
		...over,
	} as unknown as DesktopState;
}

describe("desktop window state", () => {
	test("an older backend has no runs", () => {
		expect(localRuns(desk())).toEqual([]);
		expect(localRuns(null)).toEqual([]);
	});

	test("recent projects: last run first, then the rest, by name", () => {
		const s = desk({ runs: [run("b", "2026-12-01T00:00:00Z"), run("c", "2026-12-02T00:00:00Z")] });
		expect(recentProjects(s)).toEqual([
			{ id: "c", name: "c" },
			{ id: "b", name: "Beta" },
			{ id: "a", name: "Alpha" },
		]);
		expect(recentProjects(desk({ runner: null }))).toEqual([]);
	});

	test("tray state", () => {
		expect(trayState(null)).toBe("offline");
		expect(trayState(desk())).toBe("online");
		const paused = desk();
		paused.runner!.control.paused = true;
		expect(trayState(paused)).toBe("paused");
	});
});
