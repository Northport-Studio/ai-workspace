// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { components } from "@yard/shared/client";
import type { Project, WorkspaceApps } from "@yard/shared/contract";
import type { RunningApi } from "./running-api.ts";
import { RunningView, runningEntries } from "./running.svelte.ts";

/* W44: Runs › Running lists every project's servers and apps, stops and restarts through the right project, and Ask about this only builds text. */

type Container = components["schemas"]["Container"];
const NOW = Date.parse("2026-12-30T12:00:00Z");
const ago = (m: number) => new Date(NOW - m * 60_000).toISOString();
const proj = (id: string, name: string): Project => ({ id, orgId: "org_1", slug: id, name, key: name.toUpperCase().slice(0, 4), colour: "blue", itemSeq: 1, migrationState: "live", createdAt: ago(1000) });
const container = (id: string, port: number): Container =>
	({ id, slug: id, title: `Work ${id}`, chatId: `cht_${id}`, closedAt: null, activity: null, background: [{ id: "bg_0", pid: 1, command: "bun run dev", startedAt: ago(10), state: "running", turnId: "t", ports: [port] }] }) as unknown as Container;
const apps = (name: string): WorkspaceApps =>
	({ apps: [{ repo: "web", name, spec: { kind: "web" }, instance: { id: "h", state: "running", urls: [{ port: "web", url: `https://${name}.yrd.sh`, visibility: "team", kind: "edge" }], sourceSha: null, runnerId: null, startedBy: "Sam", error: null, updatedAt: ago(30) } }], previews: [], runsOn: { name: "box-eu" } }) as unknown as WorkspaceApps;

function fake() {
	const calls: string[] = [];
	const http: RunningApi = {
		containers: async (p) => [container(`c_${p}`, p === "ws_a" ? 5173 : 3000)],
		apps: async (p) => apps(p === "ws_a" ? "docs" : "shop"),
		machines: async () => [],
		logs: async () => [{ seq: 1, t: NOW, stream: "run", text: "listening on :3000" }] as never,
		stop: async (p, item) => void calls.push(`stop ${p} ${item.key}`),
		restart: async (p, item) => void calls.push(`restart ${p} ${item.name}`),
		signedUrl: async (id, port) => `https://preview/${id}/${port}`,
	};
	return { http, calls };
}

describe("runningEntries", () => {
	test("each project's servers then apps, keyed by project", () => {
		const read = new Map([["ws_a", { containers: [container("c1", 5173)], apps: apps("docs") }]]);
		const rows = runningEntries([proj("ws_a", "Shed")], read, null, NOW);
		expect(rows.map((r) => r.item.kind)).toEqual(["server", "app"]);
		expect(rows[0]!.key).toBe("ws_a|srv:c1:bg_0");
		expect(rows[0]!.item.detail).toContain("box-eu");
	});
});

describe("RunningView", () => {
	test("loads every project of the scope; Stop and Restart go to the entry's project", async () => {
		const { http, calls } = fake();
		const view = new RunningView(http, () => ({ org: "org_1", projects: [proj("ws_a", "Shed"), proj("ws_b", "Ferry")], canEdit: true }));
		await view.load();
		expect(view.entries).toHaveLength(4);
		const shop = view.entries.find((e) => e.item.kind === "app" && e.item.name === "shop")!;
		await view.restart(shop);
		await view.stop(view.entries[0]!);
		expect(calls).toEqual(["restart ws_b shop", "stop ws_a srv:c_ws_a:bg_0"]);
	});

	test("Open on phone signs a dev server's address and makes its QR code", async () => {
		const { http } = fake();
		const view = new RunningView(http, () => ({ org: "org_1", projects: [proj("ws_a", "Shed")], canEdit: true }));
		await view.load();
		await view.openOnPhone(view.entries[0]!);
		expect(view.phone?.url).toBe("https://preview/c_ws_a/5173");
		expect(view.phone?.modules.length).toBeGreaterThan(20);
	});

	test("Ask about this names the entry; a viewer cannot restart", async () => {
		const { http } = fake();
		const view = new RunningView(http, () => ({ org: "org_1", projects: [proj("ws_a", "Shed")], canEdit: false }));
		await view.load();
		const app = view.entries.find((e) => e.item.kind === "app")!;
		expect(view.canRestart(app)).toBe(false);
		expect(view.askText(app)).toContain("docs");
		expect(view.askText(null)).toContain("About what runs");
	});
});
