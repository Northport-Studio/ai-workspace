/**
 * The Tickets and Local models mods as imported mods (round 3): their folders from the repo, put in as a workspace's
 * imported files (`mod_source`, what a GitHub install stores), work with nothing of theirs in core. Consent first;
 * then the board's page is one frame with its script and styles inlined, the sidebar row counts what needs you,
 * `tickets.add` hands a ticket to an agent or a rule by name, dispatch starts nothing it should not, and the local
 * agent is offered to the crew. A source check proves neither mod ships Svelte or API code and core names neither.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ActiveMod, ModRunResult, ModSetupDto, StoredEntityList } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { crewRule, modSource, task } from "../db/schema/index.ts";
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

describe("Tickets and Local models, imported", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let orgId: string;
	let wsId: string;
	let base: string;
	const json = okJson;
	const approved = async (who: TestUser, action: string, args: Record<string, unknown>) => {
		const issued = await json<{ id: string }>(who.post(`${base}/mod-actions/${action}/approvals`, { with: args }));
		return json<ModRunResult>(who.post(`${base}/mod-actions/${action}/run`, { with: args, approval: issued.id }));
	};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		for (const id of ["tickets", "local-models"]) {
			// Tickets is folded into Items (plan O59); a local copy without `foldedInto` still runs as a mod, as tested here.
			const files = folder(id);
			const { foldedInto: _folded, ...manifest } = JSON.parse(files["mod.json"]!) as Record<string, unknown>;
			files["mod.json"] = JSON.stringify(manifest);
			await t.deps.db.insert(modSource).values({ orgId, modId: id, home: "workspace", homeId: wsId, files, rev: 1 });
			await json(alex.put(`${base}/mods/${id}/enabled`, { scope: "workspace", enabled: true }));
		}
	});
	afterAll(() => t.close());

	test("setup asks for each mod's needs first, and nothing is reachable before an admin allows them", async () => {
		const tickets = await json<ModSetupDto>(mia.get(`${base}/mods/tickets/setup`));
		expect(tickets.steps[0]).toMatchObject({ type: "consent" });
		expect(tickets.consent?.allowed).toEqual([]);
		expect(tickets.consent?.needs).toEqual(["read: task", "read: project", "read: agent", "read: computer", "read: person", "core.task.create", "core.task.set", "core.task.start", "core.task.attach", "core.task.detach", "core.project.approve", "core.project.reply"]);
		const local = await json<ModSetupDto>(mia.get(`${base}/mods/local-models/setup`));
		expect(local.steps[0]).toMatchObject({ type: "consent" });
		// Its address and key are asked by its own setup steps; consent is for the agent.
		expect(local.consent?.needs).toEqual(["agent: local"]);
		expect(local.steps.some((step) => step.type === "field")).toBe(true);
		// The board's reads are refused, and so is a core call from its frame.
		expect((await mia.get(`${base}/entities?kind=task&caller=tickets`)).status).toBe(403);
		expect((await mia.post(`${base}/mod-actions/core.task.create/approvals`, { with: { title: "Too early" }, caller: "tickets" })).status).toBe(403);
		const catalog = await json<{ agents: { provider: string }[] }>(alex.get(`/v1/agent/catalog?workspace=${wsId}`));
		expect(catalog.agents.some((a) => a.provider === "mod:local-models.local")).toBe(false);

		for (const id of ["tickets", "local-models"]) expect((await json<ModSetupDto>(alex.put(`${base}/mods/${id}/consent`, { allow: true }))).consent?.allowed.length).toBeGreaterThan(0);
	});

	test("the board is one frame with its own script and styles; the sidebar row has a badge and a hover of views", async () => {
		const active = await json<ActiveModList>(mia.get(`${base}/active-mods`));
		const mod = active.mods.find((m) => m.id === "tickets")!;
		const page = mod.views.find((v) => v.path === "views/page.json")!.view as { slots: string[]; body: { type: string; src?: string }[] };
		expect(page.slots).toEqual(["pane.tab"]);
		expect(page.body).toEqual([expect.objectContaining({ type: "frame", src: "frames/board.html" })]);
		const html = mod.frames["frames/board.html"]!;
		expect(html).toContain("ticketsBoard");
		expect(html).toContain("var(--surface)");
		expect(html).not.toContain('src="board.js"');
		// The ticket page is a script of its own, inlined before the board's: it opens the description doc in place.
		expect(html).not.toContain('src="ticket.js"');
		expect(html.indexOf("ticketsPage")).toBeLessThan(html.indexOf("ticketsBoard"));
		expect(html).toContain("yard.doc(");
		// A frame cannot submit a form: a ticket is written in Yard's sidebar (`yard.compose`).
		expect(html).not.toContain("<form");
		expect(html).toContain("yard.compose");
		expect(mod.nav[0]).toMatchObject({ id: "tickets", page: "/tickets", badge: { tone: "warn" }, hover: "views/hover.json" });
		expect(mod.views.some((v) => v.path === "views/hover.json")).toBe(true);
		expect(active.mods.find((m) => m.id === "local-models")?.agents).toEqual([expect.objectContaining({ provider: "mod:local-models.local", label: "Local model" })]);
		// Allowed now: the frame reads tasks, projects, agents and computers (Runs on) as the person looking.
		for (const kind of ["task", "project", "agent", "computer"]) expect((await mia.get(`${base}/entities?kind=${kind}&caller=tickets`)).status).toBe(200);
	});

	test("tickets.add: to the Inbox, to a rule by name to start when free, and a name that is nobody is refused", async () => {
		const inbox = await approved(mia, "tickets.add", { title: "Fix the footer" });
		expect(inbox.status).toBe("done");
		const [plain] = await t.deps.db.select().from(task).where(eq(task.title, "Fix the footer"));
		expect(plain?.agent ?? null).toBeNull();
		expect(plain?.createdBy).toBe(mia.id);

		const [rule] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Writing code", agentIds: ["wag_missing"], isDefault: true, position: 0 }).returning();
		const handed = await approved(mia, "tickets.add", { title: "Add dark mode", agent: "Writing code", whenFree: true });
		expect(handed.status).toBe("done");
		const [row] = await t.deps.db.select().from(task).where(eq(task.title, "Add dark mode"));
		expect(row?.agent).toMatchObject({ ruleId: rule!.id, whenFree: true });

		// A label and a priority from quick add (`# api ! high`) are the task's area and impact, on the entity as Tags and Priority.
		expect((await approved(mia, "tickets.add", { title: "Retry webhooks", label: "api", priority: "high" })).status).toBe("done");
		const [labelled] = await t.deps.db.select().from(task).where(eq(task.title, "Retry webhooks"));
		expect(labelled).toMatchObject({ area: "api", impact: 3 });
		const [entity] = (await json<StoredEntityList>(mia.get(`${base}/entities?kind=task&caller=tickets&q=Retry`))).entities;
		expect(entity?.components).toMatchObject({ Tags: { data: { tags: ["api"] } }, Priority: { data: { level: 3 } } });

		const nobody = await approved(mia, "tickets.add", { title: "Lost", agent: "Nobody" });
		expect(nobody.status).toBe("failed");
		expect(await t.deps.db.select().from(task).where(eq(task.title, "Lost"))).toHaveLength(0);
	});

	test("dispatch waits while the ticket's agent is not free: it starts nothing", async () => {
		const run = await json<ModRunResult>(alex.post(`${base}/mods/tickets/systems/tickets.dispatch/run`, {}));
		expect(run.status).toBe("done");
		expect(run.result).toEqual({ started: 0, failed: [] });
		// It is still waiting, handed to the rule, to start once the rule's agent is free.
		const [row] = await t.deps.db.select().from(task).where(eq(task.title, "Add dark mode"));
		expect(row).toMatchObject({ status: "todo", agent: { whenFree: true } });
	});

	test("the sidebar's badge query is one a mod may run: projects that need you", async () => {
		const list = await json<StoredEntityList>(mia.get(`${base}/entities?kind=project&caller=tickets&where=${encodeURIComponent("Review.state:plan|work|question")}`));
		expect(list.entities).toEqual([]);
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
		for (const id of ["tickets", "local-models"]) {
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
