// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import type { WorkspaceApps } from "@yard/shared/contract";
import { appItems, askAboutLog, computerDetail, idleFor, IDLE_AFTER_MS, runningCount, serverItems, serverTitle, upFor } from "./running.ts";

/*
 * The Running page's rows: dev servers from projects' background processes, the workspace's apps and the previews of
 * open projects, which are idle, the computers' lines, and what "Ask AI about this log" asks.
 */

type Container = components["schemas"]["Container"];
const NOW = Date.parse("2026-12-07T12:00:00Z");
const ago = (minutes: number) => new Date(NOW - minutes * 60_000).toISOString();

function project(over: Partial<Omit<Container, "background">> & { background?: Partial<Container["background"][number]>[] }): Container {
	const { background = [], ...rest } = over;
	return {
		id: "ctr_1",
		slug: "landing-page",
		title: "Landing page",
		chatId: "cht_1",
		closedAt: null,
		activity: null,
		...rest,
		background: background.map((p, i) => ({ id: `bg_${i}`, pid: 100 + i, command: "bun run dev", startedAt: ago(12), state: "running", turnId: "trn_1", ...p })),
	} as unknown as Container;
}

const instance = (state: string, url: string | null, updatedAt = ago(30)) => ({ id: "hin", state, urls: url ? [{ port: "web", url, visibility: "team", kind: "edge" }] : [], sourceSha: null, runnerId: "rnr", startedBy: "Sam", error: null, updatedAt });

describe("serverItems", () => {
	test("a running background process that listens is a dev server row, with its project, computer and age", () => {
		const [row, ...rest] = serverItems([project({ background: [{ ports: [5173] }, { ports: [] }, { ports: [6006], state: "exited" }] })], () => "Studio Mac", NOW);
		expect(rest).toEqual([]);
		expect(row).toMatchObject({ kind: "server", title: "bun run dev :5173", detail: "Landing page · Studio Mac · up 12 min", port: 5173, chatId: "cht_1", processId: "bg_0", idle: false });
	});

	test("closed projects are left out; an old server is idle unless its agent works", () => {
		const old = ago(IDLE_AFTER_MS / 60_000 + 180);
		expect(serverItems([project({ closedAt: ago(1), background: [{ ports: [1] }] })], () => null, NOW)).toEqual([]);
		const [resting] = serverItems([project({ background: [{ ports: [4173], command: "vite preview", startedAt: old }] })], () => null, NOW);
		expect(resting).toMatchObject({ idle: true, detail: "Landing page · idle for 4 hours" });
		const [working] = serverItems([project({ activity: { text: "Writing", steps: [], writingSpec: false }, background: [{ ports: [4173], startedAt: old }] })], () => null, NOW);
		expect(working?.idle).toBe(false);
	});
});

describe("appItems", () => {
	const view = {
		runsOn: { id: "rnr", name: "Mac mini", domain: null, edgeDomain: null, online: true, kind: "org" },
		blocked: null,
		hidden: [],
		apps: [
			{ repo: "tools", name: "invoices", spec: { kind: "service" }, instance: instance("running", "https://invoices.sam.yrd.sh") },
			{ repo: "tools", name: "db", spec: { kind: "database" }, instance: instance("running", null) },
			{ repo: "tools", name: "off", spec: { kind: "service" }, instance: instance("stopped", null) },
			{ repo: "tools", name: "never", spec: { kind: "service" }, instance: null },
		],
		previews: [{ containerId: "ctr_2", slug: "search", title: "Search across sheets", repo: "atlas", name: "storybook", instance: instance("sleeping", "https://sb.yrd.sh") }],
	} as unknown as WorkspaceApps;

	test("the workspace's running apps, then project previews; stopped and never-started apps are left out", () => {
		const rows = appItems(view, NOW);
		expect(rows.map((row) => row.key)).toEqual(["app:tools/invoices", "app:tools/db", "app:ctr_2:atlas/storybook"]);
		expect(rows[0]).toMatchObject({ title: "invoices invoices.sam.yrd.sh", detail: "Your tool · always on · Mac mini · up 30 min", url: "https://invoices.sam.yrd.sh", containerId: null });
		expect(rows[1]).toMatchObject({ database: true, detail: "Your tool · always on · database · Mac mini · up 30 min" });
		expect(rows[2]).toMatchObject({ containerId: "ctr_2", project: "Search across sheets", idle: true, detail: "Search across sheets · Mac mini · asleep" });
		expect(appItems(null, NOW)).toEqual([]);
	});
});

describe("the small words", () => {
	test("ages, titles and computers", () => {
		expect(upFor(ago(0), NOW)).toBe("just started");
		expect(upFor(ago(41), NOW)).toBe("up 41 min");
		expect(upFor(ago(60 * 50), NOW)).toBe("up 2 days");
		expect(idleFor(ago(60), NOW)).toBe("idle for 1 hour");
		expect(serverTitle("bun run dev\n--host", [5173, 5174])).toBe("bun run dev :5173");
		expect(serverTitle("x".repeat(80), undefined)).toHaveLength(60);
		expect(computerDetail({ home: true, owner: "Org", online: true }, 3)).toBe("This workspace's computer · 3 agents working");
		expect(computerDetail({ home: false, owner: "Sam's", online: true }, 1)).toBe("Sam's · 1 agent working");
		expect(computerDetail({ home: false, owner: "Org", online: false }, null)).toBe("Org · offline");
		expect(computerDetail({ home: false, owner: "Org", online: true }, null)).toBe("Org");
	});

	test("Ask AI about this log sends the last 40 lines in a fenced block", () => {
		const lines = Array.from({ length: 50 }, (_, i) => `line ${i}`);
		const text = askAboutLog("bun run dev :5173", lines);
		expect(text).toStartWith("About the log of bun run dev :5173 (its last 40 lines):");
		expect(text).toContain("```\nline 10\n");
		expect(text).not.toContain("line 9\n");
		expect(askAboutLog("postgres", [])).toBe("About postgres: ");
	});

	test("the sidebar's count adds dev servers to running apps", () => {
		expect(runningCount([project({ background: [{ ports: [5173] }, { ports: [] }] }), project({ closedAt: ago(1), background: [{ ports: [1] }] })], 2)).toBe(3);
	});
});
