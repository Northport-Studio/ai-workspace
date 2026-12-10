/**
 * Consent for an imported mod (round 3): a mod that asks to read Yard's kinds or run core actions on tasks and
 * projects gets none of it until an org admin allows it; a call outside its needs is refused; a core action a person
 * starts runs with that person's rights and only with their approval; Plan's tasks still work through the same code.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModRunResult, ModSetupDto, StoredEntityList, TaskDto } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { crewRule, modSource, task } from "../db/schema/index.ts";
import { reviewState } from "../lib/entities/adapters.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

const FILES = {
	"mod.json": JSON.stringify({
		id: "notes",
		name: "Notes",
		version: "1.0.0",
		needs: ["read: task", "core.task.create"],
		actions: {
			"notes.add": { label: "Add", params: { title: { type: "text", required: true } }, steps: "actions/add.yaml", write: true },
		},
	}),
	"actions/add.yaml": "steps:\n  - type: call\n    id: made\n    action: core.task.create\n    with: { title: $title }\n  - type: return\n    value: $made\n",
};

describe("consent and core actions for an imported mod", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	const json = okJson;
	const run = (who: TestUser, action: string, args: Record<string, unknown>, extra: Record<string, unknown> = {}) => who.post(`${base}/mod-actions/${action}/run`, { with: args, ...extra });
	const approved = async (who: TestUser, action: string, args: Record<string, unknown>, caller?: string) => {
		const issued = await who.post(`${base}/mod-actions/${action}/approvals`, { with: args, caller });
		// A call the caller may not make is refused before any approval is issued.
		if (!issued.ok) return issued;
		return run(who, action, args, { approval: ((await issued.json()) as { id: string }).id, caller });
	};

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "notes", home: "workspace", homeId: wsId, files: FILES, rev: 1 });
		await json(alex.put(`${base}/mods/notes/enabled`, { scope: "workspace", enabled: true }));
	});
	afterAll(() => t.close());

	test("setup asks consent first; nothing is allowed until an org admin allows it", async () => {
		const setup = await json<ModSetupDto>(mia.get(`${base}/mods/notes/setup`));
		expect(setup.steps[0]).toMatchObject({ type: "consent" });
		expect(setup.consent).toEqual({ needs: ["read: task", "core.task.create"], allowed: [] });
		// Before consent: the mod's action cannot reach core.task.create.
		const refused = await approved(mia, "notes.add", { title: "Too early" });
		const body = (await refused.json()) as ModRunResult & { code?: string };
		expect(body.status === "failed" || refused.status >= 400).toBe(true);
		expect(await t.deps.db.select().from(task).where(eq(task.title, "Too early"))).toHaveLength(0);
		// And a frame of the mod cannot call it either.
		expect((await approved(mia, "core.task.create", { title: "Frame too early" }, "notes")).status).toBe(403);
		// Only an org admin allows.
		expect((await mia.put(`${base}/mods/notes/consent`, { allow: true })).status).toBe(403);
	});

	test("allowed: the action makes a task as the person who ran it; an unapproved core call is refused", async () => {
		const setup = await json<ModSetupDto>(alex.put(`${base}/mods/notes/consent`, { allow: true }));
		expect(setup.consent?.allowed).toEqual(["read: task", "core.task.create"]);
		const out = await json<ModRunResult>(approved(mia, "notes.add", { title: "From notes" }));
		expect(out.status).toBe("done");
		const [row] = await t.deps.db.select().from(task).where(eq(task.title, "From notes"));
		expect(row?.createdBy).toBe(mia.id);
		// Without an approval (an agent's call): asks first.
		const asked = await run(mia, "core.task.create", { title: "No approval" }, { caller: "notes" });
		expect(asked.status).toBe(409);
		// A core action the mod does not list is refused.
		expect((await approved(mia, "core.task.start", { task: row!.id }, "notes")).status).toBe(403);
		// Taken back: refused again.
		await json(alex.put(`${base}/mods/notes/consent`, { allow: false }));
		expect((await approved(mia, "core.task.create", { title: "After" }, "notes")).status).toBe(403);
	});

	test("core.task.set changes a task as the person; Plan's own route still makes and changes tasks", async () => {
		const made = await json<TaskDto>(mia.post(`${base}/tasks`, { title: "Plan task" }));
		expect(made.agent).toBeNull();
		const set = await json<ModRunResult>(approved(mia, "core.task.set", { task: made.ref, status: "doing" }, "core"));
		expect(set.result).toMatchObject({ id: made.id, status: "doing" });
		expect((await mia.patch(`/v1/tasks/${made.id}`, { agent: { ruleId: "crw_missing" } })).status).toBe(400);
	});

	test("crew rules are agent entities too, so a mod that reads agents can hand work to a rule", async () => {
		const [rule] = await t.deps.db.insert(crewRule).values({ workspaceId: wsId, name: "Writing code", agentIds: ["wag_missing"], isDefault: true, position: 0 }).returning();
		const list = await json<StoredEntityList>(mia.get(`${base}/entities?kind=agent`));
		const found = list.entities.find((e) => e.id === `agent:${rule!.id}`);
		expect(found?.components.Title?.data).toEqual({ text: "Writing code" });
		expect(found?.components.Status?.data).toMatchObject({ state: "off" });
		expect(found?.components.Tags?.data).toEqual({ tags: ["rule", "default", "agent:wag_missing"] });
		expect(found?.source).toBe("crew_rule");
	});

	test("Review.state reads a project's state", () => {
		const row = { closedAt: null, status: "ready", agentState: "idle", unstarted: false } as Parameters<typeof reviewState>[0];
		const pr = [{ mode: "worktree", directBranch: null, stats: { commits: 2, dirty: 0, unpushed: 0, pushed: true }, prState: "open", prMergeable: "clean" }] as unknown as Parameters<typeof reviewState>[1];
		expect(reviewState({ ...row, closedAt: new Date() }, [])).toBe("done");
		expect(reviewState({ ...row, agentState: "running" }, [])).toBe("working");
		expect(reviewState({ ...row, agentState: "awaiting_input" }, [])).toBe("question");
		expect(reviewState({ ...row, unstarted: true }, [])).toBe("plan");
		expect(reviewState({ ...row, status: "done" }, pr)).toBe("work");
		expect(reviewState({ ...row, status: "done" }, [])).toBe("done");
	});
});
