/**
 * Plan 05: Yard's features are By Yard mods. Turning one off takes its pages, rows, box commands and agent rules away
 * and leaves the core and the feature's data alone; turning it on brings it all back; a copy stays the feature.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModDetail, ModDraftDto, ModSummary } from "@yard/shared/contract";
import { BoxCliOp } from "@yard/shared/protocol";
import { BoxCli } from "../lib/box-cli.ts";
import { buildPrompt, type PromptInput } from "../lib/chat/prompt.ts";
import { RequestError } from "@yard/shared";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("Yard's features as mods", () => {
	let t: TestApp;
	let alex: TestUser;
	let wsId: string;
	let runnerId: string;
	let base: string;
	let cli: BoxCli;
	const json = okJson;
	const off = async () => (await json<{ featuresOff: string[] }>(alex.get(`${base}/active-mods`))).featuresOff;
	const turn = (mod: string, enabled: boolean) => json<ModSummary>(alex.put(`${base}/mods/${mod}/enabled`, { scope: "workspace", enabled }));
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
		const orgId = await t.createOrg(alex, "Northport");
		runnerId = await t.addRunner(orgId, { name: "northport-01" });
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
		base = `/v1/workspaces/${wsId}`;
		cli = new BoxCli(t.deps);
	});
	afterAll(() => t.close());

	test("every feature is a By Yard mod, on by default", async () => {
		const { mods } = await json<{ mods: ModSummary[] }>(alex.get(`${base}/mods`));
		for (const id of ["actions", "insights", "health-checks", "feedback", "prototypes", "messages", "docs", "sidebar", "composer", "preview", "running"]) {
			expect(mods.find((m) => m.id === id)).toMatchObject({ source: "byyard", on: true });
		}
		// Folded into core apps (plan O59): not on as mods, but their features stay on.
		expect(mods.find((m) => m.id === "plan")).toMatchObject({ source: "byyard", on: false, foldedInto: "items" });
		expect(mods.find((m) => m.id === "everything")).toMatchObject({ source: "byyard", on: false, foldedInto: "files" });
		expect(mods.find((m) => m.id === "hosting")).toMatchObject({ source: "byyard", on: false, foldedInto: "apps" });
		expect(await off()).toEqual([]);
	});

	test("a feature's page is its mod's page view: on, the view is there; off, it goes (plan 17)", async () => {
		const pageOf = async () => {
			const { mods } = await json<{ mods: { id: string; views: { path: string; view: { id?: string; slots: unknown } }[] }[] }>(alex.get(`${base}/active-mods`));
			return mods.find((m) => m.id === "actions")?.views.find((v) => v.path === "views/page.json") ?? null;
		};
		expect(await pageOf()).toMatchObject({ view: { id: "page", slots: ["pane.tab"] } });
		await turn("actions", false);
		expect(await pageOf()).toBeNull();
		await turn("actions", true);
		expect(await pageOf()).not.toBeNull();
	});

	test("turning Health checks off takes its commands and rules away, and the core keeps working; on brings them back", async () => {
		const before = await box({ op: "monitors.flows.list" });
		expect(before).not.toBe("feature_off");
		expect(prompt([])).toContain("# Monitors");

		await turn("health-checks", false);
		expect(await off()).toEqual(["health"]);
		expect(await box({ op: "monitors.flows.list" })).toBe("feature_off");
		expect(prompt(["health"])).not.toContain("# Monitors");
		// The core, and the other features, carry on.
		expect(await box({ op: "insights.list" })).not.toBe("feature_off");
		expect(await box({ op: "mods.list" })).toBe("ok");
		expect(prompt(["health"])).toContain("# Setting up apps");

		await turn("health-checks", true);
		expect(await off()).toEqual([]);
		expect(await box({ op: "monitors.flows.list" })).toBe(before);
	});

	test("the shell's parts are mods too: off, each is listed off for the page to hide, and back on when turned on", async () => {
		// Everything folded into Files (plan O59): it is no longer a part that turns off.
		for (const mod of ["sidebar", "composer", "preview", "running"]) await turn(mod, false);
		expect([...(await off())].sort()).toEqual(["composer", "preview", "running", "sidebar"]);
		// They own no routes: the core and the other features carry on.
		expect(await box({ op: "mods.list" })).toBe("ok");
		expect(await box({ op: "insights.list" })).not.toBe("feature_off");
		for (const mod of ["sidebar", "composer", "preview", "running"]) await turn(mod, true);
		expect(await off()).toEqual([]);
	});

	test("Prototypes is a mod: on, the agent is told how to make one; off, that goes, and on brings it back", async () => {
		expect(prompt(await off())).toContain("# Prototypes");
		await turn("prototypes", false);
		expect(await off()).toContain("prototypes");
		expect(prompt(await off())).not.toContain("# Prototypes");
		await turn("prototypes", true);
		expect(await off()).not.toContain("prototypes");
		expect(prompt(await off())).toContain("# Prototypes");
	});

	test("each feature's rules leave the prompt with it", () => {
		expect(prompt(["hosting"])).not.toContain("# Setting up apps");
		expect(prompt(["feedback"])).not.toContain("# Connecting an app to this workspace's feedback");
		expect(prompt([]).length).toBeGreaterThan(prompt(["actions", "insights", "health", "feedback", "prototypes", "hosting", "plan", "messages", "canvas", "docs"]).length);
	});

	test("a copy of Health checks, changed through a draft, is still the feature", async () => {
		const draft = await json<ModDraftDto>(alex.post(`${base}/mods/health-checks/drafts`, { summary: "Our own rules", files: { "rules.md": "Name every check after the page it watches." } }));
		await json(alex.post(`${base}/mods/health-checks/drafts/${draft.id}/decision`, { decision: "approve" }));
		const copy = await json<ModDetail>(alex.get(`${base}/mods/health-checks`));
		expect(copy).toMatchObject({ source: "local", copiedFrom: { id: "health-checks" } });
		expect(await off()).toEqual([]);
		await turn("health-checks", false);
		expect(await off()).toEqual(["health"]);
		await turn("health-checks", true);
		expect(await off()).toEqual([]);
	});
});
