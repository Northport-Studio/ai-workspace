/**
 * The commands that catch the CLI up with the web app, against a real API: `yard mod list|show|off|on`,
 * `yard feature list|off|on`, `yard agent list`, `yard search`, `yard context preview` and `yard computer list|show`.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { tempDir } from "@yard/shared/testing";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const CLI = join(import.meta.dir, "cli.ts");
let stack: TestStack;
let alex: Person;
let wsId: string;
let key: string;
let runnersKey: string;
let home: string;

async function yard(args: string[], env: Record<string, string> = {}) {
	const proc = Bun.spawn(["bun", CLI, ...args, "--server", stack.url], {
		env: { ...process.env, YARD_CONFIG_DIR: home, YARD_CREDENTIAL_STORE: "file", YARD_API_KEY: key, YARD_WORKSPACE: "", ...env },
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err };
}

beforeAll(async () => {
	home = tempDir("yard-mods-cli-");
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const { runnerId } = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Growth", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	key = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "mods cli", scopes: ["read", "write"] } })).secret;
	runnersKey = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "computers cli", scopes: ["read", "runners"] } })).secret;
});
afterAll(() => stack.stop());

describe("yard mod and yard feature", () => {
	test("list mods, turn one off and on for the workspace; list features and turn one off and on", async () => {
		const listed = await yard(["mod", "list", "--workspace", "growth", "--json"]);
		expect(listed.code).toBe(0);
		const mods = (JSON.parse(listed.out) as { mods: { id: string; on: boolean; source: string }[] }).mods;
		expect(mods.length).toBeGreaterThan(0);
		const mod = mods.find((m) => m.on) ?? mods[0]!;

		const shown = await yard(["mod", "show", mod.id, "--workspace", "growth"]);
		expect(shown.code).toBe(0);
		expect(shown.out).toContain(mod.id);

		const off = await yard(["mod", "off", mod.id, "--workspace", "growth"]);
		expect(off.code).toBe(0);
		expect(off.out).toContain("off for");
		const after = JSON.parse((await yard(["mod", "list", "--workspace", "growth", "--json"])).out) as { mods: { id: string; on: boolean }[] };
		expect(after.mods.find((m) => m.id === mod.id)?.on).toBe(false);
		expect((await yard(["mod", "on", mod.id, "--workspace", "growth"])).code).toBe(0);

		const features = await yard(["feature", "list", "--workspace", "growth", "--json"]);
		expect(features.code).toBe(0);
		const rows = JSON.parse(features.out) as { feature: string; on: boolean; project: boolean | null }[];
		expect(rows.map((r) => r.feature)).toEqual(["calendar", "insights", "feedback", "preview", "research"]);
		// The always-on parts have no switch; a folded mod is no feature at all.
		expect((await yard(["feature", "off", "composer", "--workspace", "growth"])).err).toContain("always on");
		expect((await yard(["feature", "off", "plan", "--workspace", "growth"])).err).toContain("which feature?");
		expect((await yard(["feature", "off", "calendar", "--workspace", "growth"])).code).toBe(0);
		const offRows = JSON.parse((await yard(["feature", "list", "--workspace", "growth", "--json"])).out) as { feature: string; on: boolean; project: boolean | null }[];
		expect(offRows.find((r) => r.feature === "calendar")).toMatchObject({ on: false, project: false });
		expect((await yard(["feature", "inherit", "calendar", "--workspace", "growth"])).code).toBe(0);
		const back = JSON.parse((await yard(["feature", "list", "--workspace", "growth", "--json"])).out) as { feature: string; on: boolean; project: boolean | null }[];
		expect(back.find((r) => r.feature === "calendar")).toMatchObject({ on: true, project: null });

		const lost = await yard(["mod", "list"]);
		expect(lost.code).toBe(1);
		expect(lost.err).toContain("which workspace?");
		expect((await yard(["mod"])).out).toContain("yard mod list");
		expect((await yard(["feature"])).out).toContain("yard feature list");
	}, 90_000);
});

describe("yard agent, search and context", () => {
	test("agents are listed; search finds an entity and context preview sizes it", async () => {
		const agents = await yard(["agent", "list", "--workspace", "growth", "--json"]);
		expect(agents.code).toBe(0);
		expect(Array.isArray(JSON.parse(agents.out))).toBe(true);

		await alex.json(`/v1/workspaces/${wsId}/entities`, { json: { kind: "stat", components: { Title: { text: "Weekly signups" } } } });
		let ref = "";
		await until(async () => {
			const found = await yard(["search", "Weekly signups", "--workspace", "growth", "--json"]);
			ref = (JSON.parse(found.out) as { results: { ref: string; title: string }[] }).results.find((r) => r.title.includes("Weekly signups"))?.ref ?? "";
			return !!ref;
		}, 20_000, "search finds the entity");

		const preview = await yard(["context", "preview", ref, "--workspace", "growth"]);
		expect(preview.code).toBe(0);
		expect(preview.out).toContain("tokens  in all");

		expect((await yard(["agent"])).out).toContain("yard agent list");
		expect((await yard(["context"])).out).toContain("yard context list");
	}, 90_000);
});

describe("yard computer", () => {
	test("lists the organization's computers and shows one; a key without the runners scope is told so", async () => {
		const listed = await yard(["computer", "list", "--json"], { YARD_API_KEY: runnersKey });
		expect(listed.code).toBe(0);
		const all = JSON.parse(listed.out) as { id: string; name: string }[];
		expect(all.length).toBeGreaterThan(0);

		const shown = await yard(["computer", "show", all[0]!.id], { YARD_API_KEY: runnersKey });
		expect(shown.code).toBe(0);
		expect(shown.out).toContain(all[0]!.name);
		expect(shown.out).toContain("has ");

		expect((await yard(["computer", "list"])).code).toBe(1);
	}, 60_000);
});
