/**
 * The Local models mod as an imported mod (round 3): its folder from the repo, put in as a workspace's imported files
 * (`mod_source`, what a GitHub install stores), works with nothing of its in core. Consent first; then the local agent
 * is offered to the crew. Tickets was folded into Items (D5) and its folder is gone; a source check proves Local
 * models ships no Svelte or API code, and that core names neither it nor the old Tickets mod.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ActiveMod, ModSetupDto } from "@yard/shared/contract";
import { modSource } from "../db/schema/index.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

const repo = join(import.meta.dir, "../../../..");
type ActiveModList = { mods: ActiveMod[] };

/** Every file under `dir`, by its path inside it. */
const walk = (dir: string, at = dir): string[] =>
	readdirSync(at).flatMap((name) => {
		const path = join(at, name);
		return statSync(path).isDirectory() ? (name === "node_modules" ? [] : walk(dir, path)) : [relative(dir, path)];
	});
const folder = (id: string) => Object.fromEntries(walk(join(repo, "mods", id)).map((path) => [path, readFileSync(join(repo, "mods", id, path), "utf8")]));

describe("Local models, imported", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let base: string;
	const json = okJson;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		const id = "local-models";
		await t.deps.db.insert(modSource).values({ orgId, modId: id, home: "workspace", homeId: wsId, files: folder(id), rev: 1 });
		await json(alex.put(`${base}/mods/${id}/enabled`, { scope: "workspace", enabled: true }));
	});
	afterAll(() => t.close());

	test("setup asks for the mod's needs first, and its agent is not offered before an admin allows them", async () => {
		const local = await json<ModSetupDto>(mia.get(`${base}/mods/local-models/setup`));
		expect(local.steps[0]).toMatchObject({ type: "consent" });
		// Its address and key are asked by its own setup steps; consent is for the agent.
		expect(local.consent?.needs).toEqual(["agent: local"]);
		expect(local.steps.some((step) => step.type === "field")).toBe(true);
		const catalog = await json<{ agents: { provider: string }[] }>(alex.get(`/v1/agent/catalog?workspace=${wsId}`));
		expect(catalog.agents.some((a) => a.provider === "mod:local-models.local")).toBe(false);

		expect((await json<ModSetupDto>(alex.put(`${base}/mods/local-models/consent`, { allow: true }))).consent?.allowed.length).toBeGreaterThan(0);
	});

	test("allowed, its local agent is offered to the crew", async () => {
		const active = await json<ActiveModList>(mia.get(`${base}/active-mods`));
		expect(active.mods.find((m) => m.id === "local-models")?.agents).toEqual([expect.objectContaining({ provider: "mod:local-models.local", label: "Local model" })]);
	});
});

describe("Tickets is not a mod", () => {
	test("its folder is gone: it is Items now", () => {
		expect(() => statSync(join(repo, "mods", "tickets"))).toThrow();
	});
});

describe("neither mod is in core", () => {
	// The docs topic list links every docs page, the mods' feature pages too; that is navigation, not core naming a mod.
	// The handover list (`mod/fold.ts`, DM42) names every mod by id to say where it goes: data, not core running it.
	// The redirect table (`redirects.ts`, DM40) names the old `/w/[ws]/tickets` URL to send it to Items: data too.
	const source = (dir: string) =>
		walk(join(repo, dir)).filter(
			(path) =>
				/\.(ts|svelte|json)$/.test(path) &&
				!/\.test\.ts$/.test(path) &&
				!path.includes("generated") &&
				!path.endsWith("lib/docs/topics.ts") &&
				!path.endsWith("mod/fold.ts") &&
				// the catalog's sample Mods page lists Tickets among the folded mods
				!/catalog\/stories\/(mods-fold\.story|ModsFoldData)\.ts$/.test(path) &&
				path !== "redirects.ts",
		);

	test("each ships only files Yard reads at runtime: no Svelte, no api/, nothing built", () => {
		for (const id of ["local-models"]) {
			const files = walk(join(repo, "mods", id));
			expect(files.filter((path) => path.endsWith(".svelte") || path.startsWith("api/") || path.startsWith("pages/") || path.startsWith("dist/"))).toEqual([]);
		}
	});

	test("core's source never names either mod", () => {
		const named = /local-models|openai-acp|mods\/tickets|["'`]tickets["'`.]|tickets\.(add|dispatch|agent|from-notes)/;
		const hits: string[] = [];
		for (const dir of ["apps/api/src", "apps/web/src", "packages/shared/src", "packages/shared/ui"]) {
			for (const path of source(dir)) if (named.test(readFileSync(join(repo, dir, path), "utf8"))) hits.push(`${dir}/${path}`);
		}
		expect(hits).toEqual([]);
	});
});
