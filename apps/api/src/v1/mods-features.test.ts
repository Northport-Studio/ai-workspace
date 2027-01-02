/**
 * D5: mods are add-ons only. Insights, feedback, preview, research and photos are part of Yard and switched in Settings ›
 * Features, for the org and for a project; off takes their box commands, agent rules and pages away and keeps their
 * data, on brings them back. The composer, sidebar, messages and checklist are always on. None of these is a mod.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { FeatureStateList, ModSummary } from "@yard/shared/contract";
import { BoxCliOp } from "@yard/shared/protocol";
import { BoxCli } from "../lib/box-cli.ts";
import { buildPrompt, type PromptInput } from "../lib/chat/prompt.ts";
import { RequestError } from "@yard/shared";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("Yard's features, switched in Settings › Features", () => {
	let t: TestApp;
	let alex: TestUser;
	let orgId: string;
	let wsId: string;
	let runnerId: string;
	let base: string;
	let cli: BoxCli;
	const json = okJson;
	/** What is off in the project, less Photos, which is off until somebody uses it. */
	const off = async () => (await json<{ featuresOff: string[] }>(alex.get(`${base}/active-mods`))).featuresOff.filter((f) => f !== "photos");
	const setFeature = (feature: string, enabled: boolean | null, project?: string) => json<FeatureStateList>(alex.put(`/v1/orgs/${orgId}/features/${feature}`, { enabled, project: project ?? null }));
	/** A command from the workspace's box in an agent turn: its error code, or ok. */
	async function box(request: Record<string, unknown>): Promise<string> {
		const session = t.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
		try {
			// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
			await (cli as any).run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(request) });
			return "ok";
		} catch (err) {
			if (err instanceof RequestError) return err.code;
			throw err;
		}
	}
	const prompt = (featuresOff: string[]) => {
		const input: PromptInput = { mode: "chat", message: "hi", workspaceName: "Shop", repos: [], context: { refs: [], lines: [], repos: [], empty: false }, attachments: [], history: [], sender: "Alex", featuresOff };
		return buildPrompt(input);
	};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		runnerId = await t.addRunner(orgId, { name: "northport-01" });
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
		base = `/v1/workspaces/${wsId}`;
		cli = new BoxCli(t.deps);
	});
	afterAll(() => t.close());

	test("the Mods list has add-ons only; Yard's own parts are not mods and can't be switched as one", async () => {
		const { mods } = await json<{ mods: ModSummary[] }>(alex.get(`${base}/mods`));
		const ids = mods.map((m) => m.id);
		for (const id of ["calendar", "insights", "feedback", "preview", "composer", "sidebar", "messages", "checklist", "plan", "docs", "running"]) expect(ids, id).not.toContain(id);
		expect(mods.every((m) => !m.foldedInto)).toBe(true);
		for (const id of ["composer", "checklist"]) {
			const res = await alex.put(`${base}/mods/${id}/enabled`, { scope: "workspace", enabled: false });
			expect(res.status, id).toBe(409);
			expect(await res.json()).toMatchObject({ code: "mod_core" });
		}
		expect(await off()).toEqual([]);
	});

	test("an old client's mod switch of a feature lands on its switch, and reads come from it (CLI ≤ 0.73)", async () => {
		const project = async () => (await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${wsId}`))).features.find((f) => f.key === "insights")!;
		// The workspace scope is the project's switch.
		const offed = await json<ModSummary>(alex.put(`${base}/mods/insights/enabled`, { scope: "workspace", enabled: false }));
		expect(offed).toMatchObject({ id: "insights", on: false, source: "byyard", installs: [{ scope: "workspace", scopeId: wsId, enabled: false }] });
		expect(await project()).toMatchObject({ enabled: false, org: true, project: false });
		expect(await off()).toEqual(["insights"]);
		expect((await json<ModSummary>(alex.get(`${base}/mods/insights`))).on).toBe(false);
		// Nothing is written to the old installs.
		const { modInstall } = await import("../db/schema/index.ts");
		const { eq } = await import("drizzle-orm");
		expect(await t.deps.db.select().from(modInstall).where(eq(modInstall.modId, "insights"))).toEqual([]);
		// The org scope is the org's switch; a person's own switch hides it for them alone.
		await json(alex.put(`${base}/mods/insights/enabled`, { scope: "workspace", enabled: true }));
		await json(alex.put(`${base}/mods/preview/enabled`, { scope: "org", enabled: false }));
		expect((await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features`))).features.find((f) => f.key === "preview")).toMatchObject({ enabled: false, org: false });
		await json(alex.put(`${base}/mods/preview/enabled`, { scope: "org", enabled: true }));
		await json(alex.put(`${base}/mods/feedback/enabled`, { scope: "user", enabled: false }));
		expect(await off()).toEqual(["feedback"]);
		expect((await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${wsId}`))).features.find((f) => f.key === "feedback")).toMatchObject({ enabled: true, org: true });
		const sam = await t.addMember(alex, orgId, "sam@northport.dev", "Sam");
		expect((await sam.put(`${base}/mods/preview/enabled`, { scope: "org", enabled: false })).status).toBe(403);
		await json(alex.put(`${base}/mods/feedback/enabled`, { scope: "user", enabled: true }));
		expect(await off()).toEqual([]);
		// The project follows the org again, for the tests after.
		await setFeature("insights", null, wsId);
	});

	test("every feature but Photos is on until it is switched off; the list names the five", async () => {
		const { features } = await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${wsId}`));
		expect(features.map((f) => f.key)).toEqual(["insights", "feedback", "preview", "research", "photos"]);
		expect(features.filter((f) => f.key !== "photos").every((f) => f.enabled && f.org && f.project === null)).toBe(true);
		expect(features.find((f) => f.key === "photos")).toMatchObject({ enabled: false, org: false, project: null });
	});

	test("Photos is off by default, on in a project that already has photos, and an explicit switch wins over both", async () => {
		const shots = await t.addWorkspace(orgId, alex, { slug: "shots", name: "Shots", runnerId });
		const at = async (project: string) => (await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${project}`))).features.find((f) => f.key === "photos")!;
		const list = (project: string) => alex.get(`/v1/projects/${project}/photos`);
		expect(await at(shots)).toMatchObject({ enabled: false, project: null });
		expect((await list(shots)).status).toBe(404);

		// The project gets a photo (as an import or the files index writes one): on there, and only there.
		const { photo } = await import("../db/schema/index.ts");
		await t.deps.db.insert(photo).values({ orgId, projectId: shots, path: "photos/a.jpg", sha256: "1".repeat(64) });
		expect(await at(shots)).toMatchObject({ enabled: true, org: false, project: null });
		expect((await list(shots)).status).toBe(200);
		expect(await at(wsId)).toMatchObject({ enabled: false });

		// The org says no for everyone: off there too, until the project says yes.
		await setFeature("photos", false);
		expect(await at(shots)).toMatchObject({ enabled: false });
		await setFeature("photos", true, shots);
		expect(await at(shots)).toMatchObject({ enabled: true, project: true });
		// The org says yes: on everywhere. Back to the default: where the photos are.
		await setFeature("photos", null, shots);
		await setFeature("photos", true);
		expect(await at(wsId)).toMatchObject({ enabled: true, org: true });
		await setFeature("photos", null);
		expect(await at(wsId)).toMatchObject({ enabled: false });
		expect(await at(shots)).toMatchObject({ enabled: true, org: false });
	});

	test("a new project made with the Photos part has Photos on; without it, off", async () => {
		t.deps.links.isOnline = () => true;
		t.deps.links.call = (async () => ({})) as never;
		const make = async (name: string, parts?: string[]) => (await json<{ project: { id: string } }>(alex.post(`/v1/orgs/${orgId}/projects`, { name, parts, runnerId }))).project;
		const photos = async (project: string) => (await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${project}`))).features.find((f) => f.key === "photos")!;
		expect(await photos((await make("With photos", ["items", "photos"])).id)).toMatchObject({ enabled: true, project: true });
		expect(await photos((await make("Without photos", ["items"])).id)).toMatchObject({ enabled: false, project: null });
		expect(await photos((await make("Nothing picked")).id)).toMatchObject({ enabled: false, project: null });
	});

	test("a switch kept for the removed calendar breaks nothing and is not listed", async () => {
		const { featureSwitch } = await import("../db/schema/index.ts");
		await t.deps.db.insert(featureSwitch).values({ orgId, feature: "calendar", scope: "org", scopeId: orgId, enabled: false });
		const { features } = await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features?project=${wsId}`));
		expect(features.map((f) => f.key as string)).not.toContain("calendar");
		expect(await off()).toEqual([]);
		expect((await alex.put(`/v1/orgs/${orgId}/features/calendar`, { enabled: true })).status).toBe(400);
		expect((await alex.get(`/v1/workspaces/${wsId}/calendar`)).status).toBe(404);
	});

	test("off for the org hides a feature's box commands and rules, and back on brings them", async () => {
		expect(await box({ op: "insights.list" })).not.toBe("feature_off");
		await setFeature("insights", false);
		expect(await off()).toEqual(["insights"]);
		expect(await box({ op: "insights.list" })).toBe("feature_off");
		// The core and the other features carry on.
		expect(await box({ op: "mods.list" })).toBe("ok");
		await setFeature("insights", true);
		expect(await off()).toEqual([]);
		expect(await box({ op: "insights.list" })).not.toBe("feature_off");
	});

	test("a project follows the org until it sets its own, and follows it again after", async () => {
		await setFeature("feedback", false);
		expect(await off()).toEqual(["feedback"]);
		let list = await setFeature("feedback", true, wsId);
		expect(list.features.find((f) => f.key === "feedback")).toMatchObject({ enabled: true, org: false, project: true });
		expect(await off()).toEqual([]);
		list = await setFeature("feedback", null, wsId);
		expect(list.features.find((f) => f.key === "feedback")).toMatchObject({ enabled: false, project: null });
		expect(await off()).toEqual(["feedback"]);
		await setFeature("feedback", true);
		expect(await off()).toEqual([]);
	});

	test("a person can hide a feature for themselves alone, and cannot turn on what the org turned off", async () => {
		const mine = (enabled: boolean | null) => json<FeatureStateList>(alex.put(`/v1/orgs/${orgId}/features/research`, { enabled, me: true }));
		let list = await mine(false);
		expect(list.features.find((f) => f.key === "research")).toMatchObject({ enabled: true, org: true, user: false });
		expect(await off()).toEqual(["research"]);
		// The org's answer is still on: only Alex's own switch hides it.
		list = await json<FeatureStateList>(alex.get(`/v1/orgs/${orgId}/features`));
		expect(list.features.find((f) => f.key === "research")).toMatchObject({ enabled: true, user: false });
		list = await mine(null);
		expect(list.features.find((f) => f.key === "research")).toMatchObject({ user: null });
		expect(await off()).toEqual([]);
		await setFeature("research", false);
		await mine(true);
		expect(await off()).toEqual(["research"]);
		await setFeature("research", true);
	});

	test("the checklist is always on: its view is among the active ones, its actions keep their names", async () => {
		const { mods } = await json<{ mods: { id: string; views: unknown[] }[] }>(alex.get(`${base}/active-mods`));
		expect(mods.find((m) => m.id === "checklist")?.views.length).toBeGreaterThan(0);
	});

	test("Prototypes and Monitors are part of Yard: the agent is told of them whatever is off", () => {
		for (const off of [[], ["feedback", "insights", "photos", "preview"]]) {
			expect(prompt(off)).toContain("# Prototypes");
			expect(prompt(off)).toContain("# Monitors");
		}
	});
});
