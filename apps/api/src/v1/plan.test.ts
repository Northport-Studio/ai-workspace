import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CycleDto, CycleList, LinksDto, SearchResults, TaskDto, TaskList } from "@yard/shared/contract";
import { container, containerRepo, repo } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

describe("plan: cycles, goals and tasks", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let stranger: TestUser;
	let orgId: string;
	let wsId: string;
	const events: { name: string; payload: unknown }[] = [];

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		stranger = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const runnerId = await t.addRunner(orgId, { name: "northport-01", capabilities: null });
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId });
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => events.push(JSON.parse(text)) });
	});
	afterAll(() => t.close());

	const addTask = (payload: Record<string, unknown>) => json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, payload));
	const tasks = async (query: string) => (await json<TaskList>(alex.get(`/v1/workspaces/${wsId}/tasks?${query}`))).tasks;

	test("a cycle with the template key dates, edited later, with goals reordered and progress from its tasks", async () => {
		const made = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles`, { name: "Cycle 12", startsOn: "2026-11-02", endsOn: "2026-11-27" }));
		expect(made.kind).toBe("cycle");
		expect(made.milestones.map((m) => m.label)).toEqual(["COB", "Onward", "Code freeze", "End"]);
		expect(made.milestones.at(-1)!.on).toBe("2026-11-27");
		expect(events.some((e) => e.name === "plan.changed")).toBe(true);

		const renamed = await json<CycleDto>(alex.patch(`/v1/cycles/${made.id}`, { name: "Cycle 12 — checkout", endsOn: "2026-12-04", milestones: [{ label: "Code freeze", on: "2026-12-01" }] }));
		expect(renamed.name).toBe("Cycle 12 — checkout");
		expect(renamed.endsOn).toBe("2026-12-04");
		expect(renamed.milestones).toEqual([{ label: "Code freeze", on: "2026-12-01" }]);
		expect((await alex.patch(`/v1/cycles/${made.id}`, { endsOn: "2026-10-01" })).status).toBe(400);

		await alex.post(`/v1/cycles/${made.id}/goals`, { area: "Frontend", title: "One-page checkout", driverId: mia.id, contributorIds: [alex.id], effort: 3, impact: 5 });
		const two = await json<CycleDto>(alex.post(`/v1/cycles/${made.id}/goals`, { area: "Backend", title: "Faster payments" }));
		expect(two.goals.map((g) => g.title)).toEqual(["One-page checkout", "Faster payments"]);
		expect(two.goals[0]!.driver?.name).toBe("Mia Chen");
		// Someone outside the workspace cannot drive a goal.
		expect((await alex.post(`/v1/cycles/${made.id}/goals`, { area: "Design", title: "X", driverId: stranger.id })).status).toBe(400);

		const reordered = await json<CycleDto>(alex.post(`/v1/cycles/${made.id}/goals/order`, { ids: [two.goals[1]!.id] }));
		expect(reordered.goals.map((g) => g.title)).toEqual(["Faster payments", "One-page checkout"]);

		const goal = reordered.goals[1]!;
		for (const [title, status] of [["Cart", "done"], ["Address", "doing"]] as const) await alex.post(`/v1/workspaces/${wsId}/tasks`, { title, status, cycleId: made.id, cycleGoalId: goal.id });
		const progress = await json<CycleDto>(alex.get(`/v1/cycles/${made.id}`));
		expect(progress.goals.find((g) => g.id === goal.id)).toMatchObject({ done: 1, all: 2 });
		expect(progress).toMatchObject({ done: 1, all: 2 });

		// A goal from another cycle is refused.
		const other = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles`, { name: "Offsite", kind: "event", startsOn: "2026-12-10", endsOn: "2026-12-11" }));
		expect(other.kind).toBe("event");
		expect((await alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Wrong", cycleId: other.id, cycleGoalId: goal.id })).status).toBe(400);

		// Archived cycles leave the list and stay readable.
		await alex.patch(`/v1/cycles/${other.id}`, { archived: true });
		expect((await json<CycleList>(alex.get(`/v1/workspaces/${wsId}/cycles`))).cycles.map((c) => c.name)).toEqual(["Cycle 12 — checkout"]);
		expect((await json<CycleList>(alex.get(`/v1/workspaces/${wsId}/cycles?archived=true`))).cycles.map((c) => c.name)).toEqual(["Offsite"]);
		expect((await alex.get(`/v1/cycles/${other.id}`)).status).toBe(200);
	});

	test("tasks: numbered, assigned, moved between weeks, statuses and cycles, and kept in the backlog without one", async () => {
		const cycle = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles`, { name: "Cycle 13", startsOn: "2027-01-04", endsOn: "2027-01-29" }));
		const first = await addTask({ title: "Idea for later", body: "See [[doc:doc_0123456789abcdefghjkmnpqrs]](Brief)" });
		expect(first.ref).toMatch(/^T-\d+$/);
		expect(first.status).toBe("todo");
		const second = await addTask({ title: "Second" });
		expect(second.number).toBe(first.number + 1);
		expect((await json<TaskDto>(alex.get(`/v1/workspaces/${wsId}/tasks/${first.number}`))).id).toBe(first.id);
		expect((await tasks("backlog=true")).map((task) => task.title)).toEqual(["Idea for later", "Second"]);

		const planned = await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { cycleId: cycle.id, plannedOn: "2027-01-11", assigneeId: mia.id }));
		expect(planned).toMatchObject({ cycleId: cycle.id, plannedOn: "2027-01-11", assignee: { id: mia.id, name: "Mia Chen" } });
		const moved = await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { plannedOn: "2027-01-18", status: "done" }));
		expect(moved.plannedOn).toBe("2027-01-18");
		expect(moved.doneAt).not.toBeNull();
		expect((await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { status: "review" }))).doneAt).toBeNull();
		expect((await alex.patch(`/v1/tasks/${first.id}`, { assigneeId: stranger.id })).status).toBe(400);

		expect((await tasks(`cycle=${cycle.id}`)).map((task) => task.id)).toEqual([first.id]);
		expect((await tasks(`assignee=${mia.id}`)).map((task) => task.id)).toEqual([first.id]);
		expect((await tasks("backlog=true")).map((task) => task.id)).not.toContain(first.id);

		// The task is searchable by its number and links to what its text mentions.
		const found = await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/entities/search?q=${encodeURIComponent(first.ref)}`));
		expect(found.results.some((hit) => hit.ref === `task:${first.id}`)).toBe(true);
		const links = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`task:${first.id}`)}`));
		expect(links.outgoing.some((link) => link.to.key === "doc:doc_0123456789abcdefghjkmnpqrs")).toBe(true);

		expect((await alex.delete(`/v1/tasks/${second.id}`)).status).toBe(200);
		expect((await alex.get(`/v1/tasks/${second.id}`)).status).toBe(404);
		const gone = await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/entities/search?q=Second`));
		expect(gone.results.some((hit) => hit.ref === `task:${second.id}`)).toBe(false);
	});

	test("starting a project from a task links them, and the task shows the project's state and pull requests", async () => {
		const made = await addTask({ title: "Saved carts" });
		const [project] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "saved-carts", title: "Saved carts", instructions: "", status: "ready", createdBy: alex.id }).returning();
		const [rp] = await t.deps.db.insert(repo).values({ orgId, slug: "shop", fullName: "northport/shop", cloneUrl: "https://github.com/northport/shop.git" }).returning();
		await t.deps.db.insert(containerRepo).values({ containerId: project!.id, repoId: rp!.id, mode: "worktree", branch: "ctr/saved-carts", base: "origin/main", prNumber: 77, prUrl: "https://github.com/northport/shop/pull/77", prState: "open" });

		const linked = await json<TaskDto>(alex.patch(`/v1/tasks/${made.id}`, { containerId: project!.id, status: "doing" }));
		expect(linked.project).toMatchObject({ id: project!.id, slug: "saved-carts", status: "ready", pulls: [{ number: 77, state: "open" }] });
		const links = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`project:${project!.id}`)}`));
		expect(links.incoming.some((link) => link.relation === "started_from" && link.from.key === `task:${made.id}`)).toBe(true);
		// A project from another workspace is refused.
		const elsewhere = await t.addWorkspace(orgId, alex, { slug: "other", name: "Other" });
		const [foreign] = await t.deps.db.insert(container).values({ workspaceId: elsewhere, slug: "x", title: "X", instructions: "", status: "draft", createdBy: alex.id }).returning();
		expect((await alex.patch(`/v1/tasks/${made.id}`, { containerId: foreign!.id })).status).toBe(400);
	});

	test("a Todo task given its first project (the start box links it so) is In progress, as Start now makes it", async () => {
		const todo = await addTask({ title: "Rename assets" });
		const other = await addTask({ title: "Tag assets" });
		const [first, second] = await t.deps.db
			.insert(container)
			.values([
				{ workspaceId: wsId, slug: "rename-assets", title: "Rename assets", instructions: "", status: "ready", createdBy: alex.id },
				{ workspaceId: wsId, slug: "tag-assets", title: "Tag assets", instructions: "", status: "ready", createdBy: alex.id },
			])
			.returning();
		expect(todo.status).toBe("todo");
		expect((await json<TaskDto>(alex.patch(`/v1/tasks/${todo.id}`, { containerId: first!.id }))).status).toBe("doing");
		// A status given is kept.
		await alex.patch(`/v1/tasks/${other.id}`, { status: "review" });
		expect((await json<TaskDto>(alex.patch(`/v1/tasks/${other.id}`, { containerId: second!.id }))).status).toBe("review");
	});

	test("a pasted sprint sheet makes a cycle with its goals, people and dates", async () => {
		const text = ["Area\tGoal\tDriver\tContributors\tInformed\tEffort\tImpact\tDemo day", "Frontend\tOne-page checkout\tMia Chen\talex@northport.dev, Nobody Known\t\t3\t5\t2027-02-19", "\tSaved carts\tAlex Kim\t\t\t2\t3\t", "Backend\tFaster payments\t\t\t\t\t\t"].join("\n");
		const made = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles/import`, { name: "Cycle 14", startsOn: "2027-02-01", endsOn: "2027-02-26", text }));
		expect(made.goals.map((g) => [g.area, g.title])).toEqual([["Frontend", "One-page checkout"], ["Frontend", "Saved carts"], ["Backend", "Faster payments"]]);
		expect(made.goals[0]).toMatchObject({ driver: { id: mia.id }, effort: 3, impact: 5 });
		expect(made.goals[0]!.contributors.map((p) => p.id)).toEqual([alex.id]);
		expect(made.milestones.map((m) => m.label)).toEqual(["COB", "Onward", "Code freeze", "End", "Demo day"]);
		expect((await alex.post(`/v1/workspaces/${wsId}/cycles/import`, { name: "Empty", startsOn: "2027-02-01", endsOn: "2027-02-26", text: "nothing here" })).status).toBe(400);
	});
});
