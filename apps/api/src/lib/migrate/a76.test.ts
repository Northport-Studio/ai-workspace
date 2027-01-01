/** A76: prototypes-to-yproto and hosting-to-apps write each bundle once, keep addresses and secrets, leave v1 in place. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { AppBundle, PrototypeManifestV2 } from "@yard/shared/objects";
import { and, eq } from "drizzle-orm";
import { app, appConfig, appEnv, hostedInstance, object, repo, secret, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { hostingToAppsJob, migrateProjectApps } from "./jobs/hosting-to-apps.ts";
import { migrateProjectPrototypes, prototypesToYprotoJob } from "./jobs/prototypes-to-yproto.ts";
import { JOBS } from "./registry.ts";
import { runJob } from "./run.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;
let ws: string;
let runnerId: string;
let online = true;
/** The stand-in runner's project directory: file path → text, and the directories. */
const files = new Map<string, string>();
const dirs = new Set<string>();
const writes: string[] = [];

const parentsOf = (p: string) => p.split("/").slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join("/"));
const put = (p: string, text: string) => {
	files.set(p, text);
	for (const d of parentsOf(p)) dirs.add(d);
};
const childrenOf = (dir: string) => {
	const names = new Set<string>();
	for (const p of [...files.keys(), ...dirs]) if (p.startsWith(`${dir}/`)) names.add(p.slice(dir.length + 1).split("/")[0]!);
	return [...names].sort().map((name) => ({ path: `${dir}/${name}`, name, dir: dirs.has(`${dir}/${name}`), size: 0, mtimeMs: 1 }));
};

async function fakeRunner(_runner: string, method: string, params: Record<string, unknown>): Promise<unknown> {
	const p = params.path as string;
	switch (method) {
		case "fs.stat": {
			const exists = files.has(p) || dirs.has(p);
			return { exists, entry: exists ? { path: p, name: p.split("/").pop(), dir: dirs.has(p), size: 0, mtimeMs: 1 } : null };
		}
		case "fs.list":
			return { entries: childrenOf(p), truncated: false };
		case "fs.read":
			return { content: files.get(p)!, encoding: "utf8", size: files.get(p)!.length, truncated: false };
		case "fs.mkdir":
			dirs.add(p);
			for (const d of parentsOf(p)) dirs.add(d);
			return {};
		case "fs.remove":
			for (const k of [...files.keys()]) if (k === p || k.startsWith(`${p}/`)) files.delete(k);
			for (const k of [...dirs]) if (k === p || k.startsWith(`${p}/`)) dirs.delete(k);
			return {};
		case "fs.transfer": {
			const from = params.fromPath as string;
			const to = `${params.toDir as string}/${from.split("/").pop()}`;
			writes.push(to);
			if (dirs.has(from)) dirs.add(to);
			for (const [k, v] of [...files]) if (k === from || k.startsWith(`${from}/`)) put(to + k.slice(from.length), v);
			for (const d of [...dirs]) if (d.startsWith(`${from}/`)) dirs.add(to + d.slice(from.length));
			return {};
		}
		case "objects.read": {
			const at = `${params.bundle as string}/${p}`;
			return { content: files.get(at)!, encoding: "utf8", size: 0, truncated: false, mtimeMs: 1, schema: null };
		}
		case "objects.write": {
			const at = `${params.bundle as string}/${p}`;
			if (!dirs.has(params.bundle as string)) throw new Error("no bundle");
			if (p === "prototype.json" && !PrototypeManifestV2.safeParse(JSON.parse(params.content as string)).success) return { ok: false, reason: "invalid", errors: [], mtimeMs: null };
			writes.push(at);
			put(at, params.content as string);
			return { ok: true, size: 1, mtimeMs: 1 };
		}
		case "objects.create": {
			const stem = params.stem as string;
			let path = `.yard/apps/${stem}.app`;
			for (let n = 2; dirs.has(path); n++) path = `.yard/apps/${stem}-${n}.app`;
			const name = path.slice(".yard/apps/".length, -".app".length);
			const bundle = AppBundle.parse({ schema: "yard/app@1", ...(params.identity as object), name, title: params.title });
			writes.push(`${path}/app.yaml`);
			put(`${path}/app.yaml`, JSON.stringify(bundle));
			dirs.add(path);
			return { path, kind: "app", stem: name, title: params.title };
		}
	}
	throw new Error(`unexpected ${method}`);
}

const v1Manifest = {
	title: "Asset list",
	rounds: [
		{
			round: 1,
			screens: [
				{ id: "list", name: "List", page: "round-1/list.html", image: "round-1/shots/list.png" },
				{ id: "detail", name: "Detail", page: "round-1/detail.html", image: "round-1/shots/detail.png" },
			],
		},
	],
};

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@a76.dev");
	orgId = await t.createOrg(owner, "A76");
	runnerId = await t.addRunner(orgId);
	ws = await t.addWorkspace(orgId, owner, { slug: "alpha", name: "Alpha" });
	await t.deps.db.update(workspace).set({ runnerId, layoutVersion: 2 }).where(eq(workspace.id, ws));
	t.deps.links.call = fakeRunner as never;
	t.deps.links.isOnline = ((id: string) => online && id === runnerId) as never;
	put("prototypes/assets/prototype.json", JSON.stringify(v1Manifest));
	put("prototypes/assets/round-1/list.html", "<p>list</p>");
	put("prototypes/assets/round-1/detail.html", "<p>detail</p>");
	put("prototypes/assets/round-1/shots/list.png", "png");
	put("prototypes/assets/round-1/shots/detail.png", "png");
	put("prototypes/half-made/notes.md", "no manifest yet");
});
afterAll(() => t.close());

const at = () => ({ id: ws, orgId, runnerId, slug: "alpha" });
const links = () => ({ db: t.deps.db, links: t.deps.links });

describe("A76 migrators", () => {
	test("are registered after flows-to-automations", () => {
		const names = JOBS.map((j) => j.name);
		expect(names.indexOf("prototypes-to-yproto")).toBe(names.indexOf("flows-to-automations") + 1);
		expect(names.indexOf("hosting-to-apps")).toBe(names.indexOf("flows-to-automations") + 2);
	});

	test("an offline runner's project is not offered, so its run stays pending", async () => {
		online = false;
		expect(await prototypesToYprotoJob.scopes(t.deps)).not.toContain(ws);
		expect(await hostingToAppsJob.scopes(t.deps)).not.toContain(ws);
		online = true;
		expect(await prototypesToYprotoJob.scopes(t.deps)).toContain(ws);
	});

	test("prototypes-to-yproto: the bundle is written once, screen ids kept, v1 left as it is", async () => {
		const before = new Map([...files].filter(([k]) => k.startsWith("prototypes/")));
		const first = await migrateProjectPrototypes(links(), at());
		expect(first.map((o) => [o.slug, o.state])).toEqual([
			["assets", "written"],
			["half-made", "invalid"],
		]);
		const bundle = ".yard/prototypes/assets.yproto";
		const manifest = PrototypeManifestV2.parse(JSON.parse(files.get(`${bundle}/prototype.json`)!));
		expect(manifest.rounds[0]!.tracks[0]!.clips.map((c) => [c.id, c.src])).toEqual([
			["list", "round-1/list.html"],
			["detail", "round-1/detail.html"],
		]);
		expect(files.get(`${bundle}/round-1/shots/list.png`)).toBe("png");
		expect(new Map([...files].filter(([k]) => k.startsWith("prototypes/")))).toEqual(before);

		const wrote = writes.length;
		const second = await migrateProjectPrototypes(links(), at());
		expect(second[0]!.state).toBe("exists");
		expect(writes.length).toBe(wrote);
		const rows = await t.deps.db.select().from(object).where(and(eq(object.projectId, ws), eq(object.kind, "prototype")));
		expect(rows.map((r) => r.path)).toEqual([bundle]);

		expect(await runJob(t.deps, prototypesToYprotoJob, ws, "test")).toBe("done");
		expect(await runJob(t.deps, prototypesToYprotoJob, ws, "test")).toBe("skipped");
		expect(writes.length).toBe(wrote);
	});

	test("hosting-to-apps: one bundle and app row per config, address, tokens and sealed ids unchanged", async () => {
		const [r] = await t.deps.db.insert(repo).values({ orgId, slug: "atlas", fullName: "acme/atlas", cloneUrl: "https://example.test/acme/atlas.git" } as never).returning();
		const spec = { kind: "service", start: "bun run start", ports: [{ name: "web", port: 3000, public: true }] };
		const [web] = await t.deps.db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: ws, repoId: r!.id, name: "web", spec } as never).returning();
		const [off] = await t.deps.db.insert(appConfig).values({ scope: "workspace", orgId, workspaceId: ws, repoId: r!.id, name: "old", spec, disabled: true } as never).returning();
		const [inst] = await t.deps.db
			.insert(hostedInstance)
			.values({ workspaceId: ws, repoId: r!.id, appName: "web", runnerId, subdomain: "web-alpha-x7k2", state: "running", urls: [{ port: 3000, url: "https://web-alpha-x7k2.yrd.sh", visibility: "team" }] } as never)
			.returning();
		const [sealed] = await t.deps.db.insert(secret).values({ scope: "org", ownerId: orgId, name: "app-env:aen_test", ciphertext: "c1pher", nonce: "n0nce" } as never).returning();
		const [env] = await t.deps.db.insert(appEnv).values({ scope: "workspace", orgId, workspaceId: ws, repoId: r!.id, appName: "web", name: "API_KEY", secret: true } as never).returning();
		const snapshot = async () => ({
			configs: await t.deps.db.select().from(appConfig).where(eq(appConfig.workspaceId, ws)),
			inst: await t.deps.db.select().from(hostedInstance).where(eq(hostedInstance.id, inst!.id)),
			secrets: await t.deps.db.select().from(secret).where(eq(secret.id, sealed!.id)),
			env: await t.deps.db.select().from(appEnv).where(eq(appEnv.id, env!.id)),
		});
		const before = await snapshot();

		const first = await migrateProjectApps(links(), at());
		expect(first.map((o) => [o.configId, o.state, o.path, o.subdomain])).toEqual([[web!.id, "written", ".yard/apps/web.app", "web-alpha-x7k2"]]);
		const bundle = AppBundle.parse(JSON.parse(files.get(".yard/apps/web.app/app.yaml")!));
		expect([bundle.name, bundle.source?.repo, bundle.subdomain, bundle.access, bundle.build.start]).toEqual(["web", "atlas", "web-alpha-x7k2", "org", "bun run start"]);
		const rows = await t.deps.db.select().from(app).where(eq(app.projectId, ws));
		expect(rows.map((a) => [a.legacyAppConfigId, a.subdomain, a.status, a.runsOn])).toEqual([[web!.id, "web-alpha-x7k2", "live", runnerId]]);
		expect(rows.some((a) => a.legacyAppConfigId === off!.id)).toBe(false);

		const wrote = writes.length;
		const second = await migrateProjectApps(links(), at());
		expect(second.map((o) => o.state)).toEqual(["done"]);
		expect(writes.length).toBe(wrote);
		expect(await t.deps.db.select().from(app).where(eq(app.projectId, ws))).toHaveLength(1);
		expect(await t.deps.db.select().from(object).where(and(eq(object.projectId, ws), eq(object.kind, "app")))).toHaveLength(1);
		expect(await snapshot()).toEqual(before);

		// A run cut off after the bundle but before its row: the bundle is found again, not made twice.
		await t.deps.db.delete(app).where(eq(app.legacyAppConfigId, web!.id));
		const resumed = await migrateProjectApps(links(), at());
		expect(resumed.map((o) => [o.state, o.path])).toEqual([["reused", ".yard/apps/web.app"]]);
		expect(writes.length).toBe(wrote);
		expect(await snapshot()).toEqual(before);

		expect(await runJob(t.deps, hostingToAppsJob, ws, "test")).toBe("done");
		expect(await runJob(t.deps, hostingToAppsJob, ws, "test")).toBe("skipped");
		expect(writes.length).toBe(wrote);
	});
});
