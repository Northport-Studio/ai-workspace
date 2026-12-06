import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { CycleDto, CycleList, LinksDto, SearchResults, TaskDto, TaskList } from "@yard/shared/contract";
import { container, containerRepo, repo, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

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
		orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "mia@northport.dev", role: "member" })).json()) as { url: string };
		mia = await t.signUp("mia@northport.dev", "Mia Chen");
		await mia.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
		stranger = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.23.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => events.push(JSON.parse(text)) });
	});
	afterAll(() => t.close());

	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

	test("a cycle with no phases until given some, edited later, with goals reordered and progress from its tasks", async () => {
		const made = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles`, { name: "Cycle 12", startsOn: "2026-11-02", endsOn: "2026-11-27" }));
		expect(made.kind).toBe("cycle");
		expect(made).toMatchObject({ phases: [], scheduled: false, number: null, rolledIn: null });
		expect(events.some((e) => e.name === "plan.changed")).toBe(true);

		const phases = [{ id: "a", kind: "phase", name: "Build", from: "2026-11-02", to: "2026-11-20" }, { id: "b", kind: "point", name: "Code freeze", from: "2026-12-01", at: "17:00" }];
		const renamed = await json<CycleDto>(alex.patch(`/v1/cycles/${made.id}`, { name: "Cycle 12 — checkout", endsOn: "2026-12-04", phases }));
		expect(renamed.name).toBe("Cycle 12 — checkout");
		expect(renamed.endsOn).toBe("2026-12-04");
		expect(renamed.phases).toEqual(phases as CycleDto["phases"]);
		expect((await alex.patch(`/v1/cycles/${made.id}`, { endsOn: "2026-10-01" })).status).toBe(400);
		expect((await alex.patch(`/v1/cycles/${made.id}`, { phases: [{ id: "c", kind: "phase", name: "Back", from: "2026-11-10", to: "2026-11-05" }] })).status).toBe(400);
		// Saving as the template needs a schedule.
		expect((await alex.patch(`/v1/cycles/${made.id}`, { saveAsTemplate: true })).status).toBe(400);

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
		// Someone outside never learns it exists.
		expect((await stranger.get(`/v1/cycles/${made.id}`)).status).toBe(404);
	});

	test("tasks: numbered, assigned, moved between weeks, statuses and cycles, and kept in the backlog without one", async () => {
		const cycle = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles`, { name: "Cycle 13", startsOn: "2027-01-04", endsOn: "2027-01-29" }));
		const first = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Idea for later", body: "See [[doc:doc_0123456789abcdefghjkmnpqrs]](Brief)" }));
		expect(first.ref).toMatch(/^T-\d+$/);
		expect(first.status).toBe("todo");
		const second = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Second" }));
		expect(second.number).toBe(first.number + 1);
		expect((await json<TaskDto>(alex.get(`/v1/workspaces/${wsId}/tasks/${first.number}`))).id).toBe(first.id);

		const backlog = await json<TaskList>(alex.get(`/v1/workspaces/${wsId}/tasks?backlog=true`));
		expect(backlog.tasks.map((task) => task.title)).toEqual(["Idea for later", "Second"]);

		const planned = await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { cycleId: cycle.id, plannedOn: "2027-01-11", assigneeId: mia.id }));
		expect(planned).toMatchObject({ cycleId: cycle.id, plannedOn: "2027-01-11", assignee: { id: mia.id, name: "Mia Chen" } });
		const moved = await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { plannedOn: "2027-01-18", status: "done" }));
		expect(moved.plannedOn).toBe("2027-01-18");
		expect(moved.doneAt).not.toBeNull();
		expect((await json<TaskDto>(alex.patch(`/v1/tasks/${first.id}`, { status: "review" }))).doneAt).toBeNull();
		expect((await alex.patch(`/v1/tasks/${first.id}`, { assigneeId: stranger.id })).status).toBe(400);

		expect((await json<TaskList>(alex.get(`/v1/workspaces/${wsId}/tasks?cycle=${cycle.id}`))).tasks.map((task) => task.id)).toEqual([first.id]);
		expect((await json<TaskList>(alex.get(`/v1/workspaces/${wsId}/tasks?assignee=${mia.id}`))).tasks.map((task) => task.id)).toEqual([first.id]);
		expect((await json<TaskList>(alex.get(`/v1/workspaces/${wsId}/tasks?backlog=true`))).tasks.map((task) => task.id)).not.toContain(first.id);

		// The task is searchable by its number and links to what its text mentions.
		const found = await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/search?q=${encodeURIComponent(first.ref)}`));
		expect(found.results.some((hit) => hit.ref === `task:${first.id}`)).toBe(true);
		const links = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`task:${first.id}`)}`));
		expect(links.outgoing.some((link) => link.to.key === "doc:doc_0123456789abcdefghjkmnpqrs")).toBe(true);

		expect((await stranger.get(`/v1/tasks/${first.id}`)).status).toBe(404);
		expect((await alex.delete(`/v1/tasks/${second.id}`)).status).toBe(200);
		expect((await alex.get(`/v1/tasks/${second.id}`)).status).toBe(404);
		const gone = await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/search?q=Second`));
		expect(gone.results.some((hit) => hit.ref === `task:${second.id}`)).toBe(false);
	});

	test("starting a project from a task links them, and the task shows the project's state and pull requests", async () => {
		const made = await json<TaskDto>(alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Saved carts" }));
		const [project] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "saved-carts", title: "Saved carts", instructions: "", status: "ready", createdBy: alex.id }).returning();
		const [rp] = await t.deps.db.insert(repo).values({ orgId, slug: "shop", fullName: "northport/shop", cloneUrl: "https://github.com/northport/shop.git" }).returning();
		await t.deps.db.insert(containerRepo).values({ containerId: project!.id, repoId: rp!.id, mode: "worktree", branch: "ctr/saved-carts", base: "origin/main", prNumber: 77, prUrl: "https://github.com/northport/shop/pull/77", prState: "open" });

		const linked = await json<TaskDto>(alex.patch(`/v1/tasks/${made.id}`, { containerId: project!.id, status: "doing" }));
		expect(linked.project).toMatchObject({ id: project!.id, slug: "saved-carts", status: "ready", pulls: [{ number: 77, state: "open" }] });
		const links = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`project:${project!.id}`)}`));
		expect(links.incoming.some((link) => link.relation === "started_from" && link.from.key === `task:${made.id}`)).toBe(true);
		// A project from another workspace is refused.
		const [elsewhere] = await t.deps.db.insert(workspace).values({ orgId, slug: "other", name: "Other", status: "ready", createdBy: alex.id }).returning();
		const [foreign] = await t.deps.db.insert(container).values({ workspaceId: elsewhere!.id, slug: "x", title: "X", instructions: "", status: "draft", createdBy: alex.id }).returning();
		expect((await alex.patch(`/v1/tasks/${made.id}`, { containerId: foreign!.id })).status).toBe(400);
	});

	test("a pasted sprint sheet makes a cycle with its goals, people and dates", async () => {
		const text = ["Area\tGoal\tDriver\tContributors\tInformed\tEffort\tImpact\tDemo day", "Frontend\tOne-page checkout\tMia Chen\talex@northport.dev, Nobody Known\t\t3\t5\t2027-02-19", "\tSaved carts\tAlex Kim\t\t\t2\t3\t", "Backend\tFaster payments\t\t\t\t\t\t"].join("\n");
		const made = await json<CycleDto>(alex.post(`/v1/workspaces/${wsId}/cycles/import`, { name: "Cycle 14", startsOn: "2027-02-01", endsOn: "2027-02-26", text }));
		expect(made.goals.map((g) => [g.area, g.title])).toEqual([["Frontend", "One-page checkout"], ["Frontend", "Saved carts"], ["Backend", "Faster payments"]]);
		expect(made.goals[0]).toMatchObject({ driver: { id: mia.id }, effort: 3, impact: 5 });
		expect(made.goals[0]!.contributors.map((p) => p.id)).toEqual([alex.id]);
		expect(made.phases).toEqual([{ id: "s1", kind: "point", name: "Demo day", from: "2027-02-19" }]);
		expect((await alex.post(`/v1/workspaces/${wsId}/cycles/import`, { name: "Empty", startsOn: "2027-02-01", endsOn: "2027-02-26", text: "nothing here" })).status).toBe(400);
	});
});
