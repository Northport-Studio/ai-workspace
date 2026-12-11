/**
 * A project's slug is unique among projects, not among branches: another project's branch can be called what a new
 * project's slug is (an AI-named branch, or one that got `-2`). The new project then starts on the next free name
 * rather than on a branch git has checked out elsewhere, and when git still says its branch is checked out in another
 * worktree (one made outside Yard), setup moves it to another name and goes on instead of stopping.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { containerRepo, repo, workspaceRepo } from "../db/schema/index.ts";
import { RunnerCallError } from "../lib/link-registry.ts";
import { until } from "../testing/fake-runner.ts";
import { body, caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let wsId: string;
let repoId: string;
/** Branches the fake runner's git has checked out in worktrees Yard does not know of. */
const checkedOutElsewhere = new Set<string>();
const created: string[][] = [];

beforeAll(async () => {
	t = await createTestApp();
	const { db, links } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	const runnerId = await t.addRunner(orgId, { capabilities: { ...caps, docker: null, driver: "process" } });
	wsId = await t.addWorkspace(orgId, alex, { slug: "app", name: "App", runnerId });
	repoId = (await db.insert(repo).values({ orgId, slug: "web", fullName: "northport/web", cloneUrl: "https://github.com/northport/web.git" }).returning())[0]!.id;
	await db.insert(workspaceRepo).values({ workspaceId: wsId, repoId, status: "ready" });
	links.isOnline = () => true;
	links.call = (async (_runner: string, method: string, params: { repos?: { branch: string }[] }) => {
		if (method === "repo.ensure") return { defaultBranch: "main", head: "abc123", warning: null };
		if (method === "container.create") {
			created.push((params.repos ?? []).map((r) => r.branch));
			const busy = params.repos?.find((r) => checkedOutElsewhere.has(r.branch));
			if (busy) throw new RunnerCallError("branch_checked_out", `'${busy.branch}' is already checked out at '/ws/other/web'`, { branch: busy.branch, path: "/ws/other/web", step: "worktree", repo: "web" });
			return { path: "/x" };
		}
		return {};
	}) as never;
});
afterAll(() => t.close());

type Row = { id: string; slug: string; agentState: string; status: string; error: string | null };

async function make(title: string): Promise<Row> {
	const res = await alex.post(`/v1/workspaces/${wsId}/containers`, { title, instructions: "Split the components", start: false, repos: [{ repoId, mode: "worktree" }] });
	expect(res.status).toBe(200);
	const made = (await res.json()) as Row;
	let row!: Row;
	await until(async () => (row = await body<Row>(alex.get(`/v1/containers/${made.id}`))).status !== "creating", "the project's setup");
	return row;
}

const branchOf = async (id: string) => (await t.deps.db.select({ branch: containerRepo.branch }).from(containerRepo).where(eq(containerRepo.containerId, id)))[0]?.branch;

describe("a new project's branch", () => {
	test("is not one another project has, even when that branch is called what the new project's slug is", async () => {
		const parent = await make("Stateless app components");
		expect(parent.slug).toBe("stateless-app-components");
		// Renamed as the AI naming does when the plain name is taken.
		await t.deps.db.update(containerRepo).set({ branch: "stateless-app-components-2" }).where(eq(containerRepo.containerId, parent.id));
		const child = await make("Stateless app components");
		expect(child.slug).toBe("stateless-app-components-2");
		expect(await branchOf(child.id)).toBe("stateless-app-components-2-2");
		expect(child.error).toBeNull();
	});

	test("moves on to a free name when git has it checked out in a worktree Yard does not know of", async () => {
		checkedOutElsewhere.add("checkout-flow");
		created.length = 0;
		const row = await make("Checkout flow");
		expect(row.error).toBeNull();
		expect(row.agentState).not.toBe("error");
		expect(created).toEqual([["checkout-flow"], ["checkout-flow-2"]]);
		expect(await branchOf(row.id)).toBe("checkout-flow-2");
	});
});
