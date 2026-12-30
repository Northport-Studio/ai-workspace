// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { describe, expect, test } from "bun:test";
import type { HostedApp, HostedAppConfig } from "@yard/shared/contract";
import { type AppPageClient, AppPageState, type AppSaveAnswer, dataFiles, portAddress, tabOf } from "./app-page.svelte.ts";

const app = (over: Partial<HostedApp> = {}): HostedApp => ({
	id: "obj_1",
	projectId: "p1",
	projectKey: "SHED",
	projectName: "Shed",
	name: "remap",
	title: "Remap",
	subdomain: "remap",
	url: "https://remap.northport.run",
	access: "org",
	persistence: "reset_daily",
	stopAfterDays: null,
	runsOn: { id: "box", name: "box", online: true },
	status: "live",
	error: null,
	uptime: { days: [], percent: 100 },
	updatedAt: "2026-12-30T10:00:00Z",
	...over,
});

const config = (yaml: string, over: Partial<HostedAppConfig> = {}): HostedAppConfig => ({ online: true, yaml, mtimeMs: 5, error: null, kind: "service", source: null, ports: [], volumes: [], seed: "seed", ...over });

function fake(save: AppSaveAnswer = { ok: true, mtimeMs: 9 }) {
	const calls: string[] = [];
	let yaml = "name: remap\n";
	const client: AppPageClient = {
		app: async () => app(),
		config: async () => config(yaml),
		deploys: async () => ({ deploys: [] }),
		files: async () => ({ files: [{ path: "seed/db.json", dir: false, size: 10, mtimeMs: 1 }, { path: ".meta/deploys.json", dir: false, size: 3, mtimeMs: 1 }, { path: "seed", dir: true, size: 0, mtimeMs: 1 }, { path: "app.yaml", dir: false, size: 3, mtimeMs: 1 }] }),
		save: async (_id, content, base) => {
			calls.push(`save ${base} ${content}`);
			if (save.ok) yaml = content;
			return save;
		},
		restart: async () => (calls.push("restart"), app({ status: "deploying" })),
		wake: async () => app(),
		stop: async () => app({ status: "stopped" }),
	};
	return { client, calls };
}

describe("the app page (A71)", () => {
	test("?tab= picks a tab; anything else is the Overview", () => {
		expect(tabOf("ports")).toBe("ports");
		expect(tabOf("nope")).toBe("overview");
		expect(tabOf(null)).toBe("overview");
	});

	test("the Data tab lists seed and .meta files, not folders or app.yaml", () => {
		const files = [{ path: "seed/b.json", dir: false, size: 1, mtimeMs: 1 }, { path: "seed/a.json", dir: false, size: 1, mtimeMs: 1 }, { path: "seed", dir: true, size: 0, mtimeMs: 1 }, { path: "app.yaml", dir: false, size: 1, mtimeMs: 1 }];
		expect(dataFiles(files, "seed").seed.map((f) => f.path)).toEqual(["seed/a.json", "seed/b.json"]);
		expect(dataFiles(files, null).seed).toEqual([]);
	});

	test("a port's address: the app's own for the first public http port, -<name> for others, none for tcp or private", () => {
		const a = app();
		expect(portAddress(a, { name: "web", public: true, protocol: "http" }, true)).toBe("https://remap.northport.run");
		expect(portAddress(a, { name: "admin", public: true, protocol: "http" }, false)).toBe("https://remap-admin.northport.run");
		expect(portAddress(a, { name: "db", public: true, protocol: "tcp" }, false)).toBeNull();
		expect(portAddress(a, { name: "x", public: false, protocol: "http" }, false)).toBeNull();
		expect(portAddress(app({ url: null }), { name: "web", public: true, protocol: "http" }, true)).toBeNull();
	});

	test("opens, edits and saves app.yaml with its base, then reads what it says again", async () => {
		const { client, calls } = fake();
		const notes: string[] = [];
		const s = new AppPageState({ client, notify: (t) => notes.push(t) });
		await s.open("obj_1");
		expect(s.app?.title).toBe("Remap");
		expect(s.draft).toBe("name: remap\n");
		expect(s.data.seed.map((f) => f.path)).toEqual(["seed/db.json"]);
		expect(s.data.meta.map((f) => f.path)).toEqual([".meta/deploys.json"]);
		expect(s.dirty).toBe(false);
		s.setDraft("name: remap2\n");
		expect(s.dirty).toBe(true);
		expect(await s.save()).toBe(true);
		expect(calls).toEqual(["save 5 name: remap2\n"]);
		expect(s.dirty).toBe(false);
		expect(notes[0]).toContain("Saved app.yaml");
	});

	test("a refused save keeps the text and says why; Revert goes back", async () => {
		const { client } = fake({ ok: false, reason: "invalid", errors: [{ path: "build.ports.0.port", message: "too big" }], mtimeMs: 5 });
		const s = new AppPageState({ client });
		await s.open("obj_1");
		s.setDraft("bad");
		expect(await s.save()).toBe(false);
		expect(s.saveErrors).toEqual(["build.ports.0.port: too big"]);
		expect(s.draft).toBe("bad");
		s.revert();
		expect(s.draft).toBe("name: remap\n");
		expect(s.saveErrors).toEqual([]);
	});

	test("a conflict says the file changed", async () => {
		const { client } = fake({ ok: false, reason: "conflict", errors: [], mtimeMs: 8 });
		const s = new AppPageState({ client });
		await s.open("obj_1");
		s.setDraft("x");
		await s.save();
		expect(s.conflict).toBe(true);
		expect(s.saveErrors[0]).toContain("changed since");
	});

	test("Restart updates the app", async () => {
		const { client, calls } = fake();
		const s = new AppPageState({ client });
		await s.open("obj_1");
		await s.restart();
		expect(calls).toContain("restart");
		expect(s.app?.status).toBe("deploying");
	});

	test("a deploy or move on the page shows the app it left at once; another app's is ignored", async () => {
		const { client } = fake();
		const s = new AppPageState({ client });
		await s.open("obj_1");
		s.put(app({ status: "deploying", runsOn: { id: "box-2", name: "box-2", online: true } }));
		expect(s.app?.runsOn?.name).toBe("box-2");
		expect(s.app?.status).toBe("deploying");
		s.put(app({ id: "obj_2", title: "Other" }));
		expect(s.app?.title).toBe("Remap");
	});
});
