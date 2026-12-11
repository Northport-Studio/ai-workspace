/**
 * A workspace stuck in setup: its runner's files went missing while it was being set up, it took too long, or an owner
 * wants its files started again. It never stays "Setting up" for good: it recovers, or fails with a reason, and owners
 * can retry it or reset its files while the database keeps its repositories, projects and canvas.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, repo, workspace, workspaceRepo } from "../db/schema/index.ts";
import { SETUP_STUCK_MS, SETUP_TIMEOUT_MS } from "../lib/workspaces.ts";
import { caps, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let runnerId: string;
let online = true;
const calls: { method: string; params: Record<string, unknown> }[] = [];
/** What the fake runner answers, by method; a thrown error is an RPC error with that code. */
let answers: Record<string, (params: Record<string, unknown>) => unknown> = {};

const rpcError = (code: string, message = code) => Object.assign(new Error(message), { code });

async function makeWorkspace(slug: string, status: "provisioning" | "ready" | "error", updatedAgoMs = 0) {
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug, name: slug, status, runnerId, createdBy: alex.id }).returning();
	if (updatedAgoMs) await t.deps.db.execute(`update workspace set updated_at = now() - interval '${Math.round(updatedAgoMs / 1000)} seconds' where id = '${ws!.id}'` as never);
	return ws!;
}
const statusOf = async (id: string) => (await t.deps.db.select().from(workspace).where(eq(workspace.id, id)))[0]!;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId, { name: "de-threadripper-1", capabilities: { ...caps, os: "win32", hostname: "tr", cpus: 32, docker: null, display: true, driver: "process", posixMode: "off" } });
	const links = t.deps.links;
	links.isOnline = () => online;
	links.call = (async (_runner: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		const answer = answers[method];
		return answer ? answer(params) : {};
	}) as never;
});
afterAll(() => t.close());
beforeEach(() => {
	calls.length = 0;
	answers = {};
	online = true;
});

describe("files missing while the workspace is set up", () => {
	test("brought back from the runner's archive, setup finishes and it is ready", async () => {
		const ws = await makeWorkspace("tr-archive", "provisioning");
		let provisions = 0;
		answers["workspace.provision"] = () => {
			if (provisions++ === 0) throw rpcError("home_missing", "This workspace's files are missing on its runner.");
			return { user: "yws-x", uid: 1, gid: 1, home: "/h" };
		};
		answers["workspace.recover"] = () => ({ source: "archive" });
		await t.deps.workspaces.provision(ws);
		const after = await statusOf(ws.id);
		expect(after.status).toBe("ready");
		expect(after.error).toContain("archive");
		expect(calls.map((c) => c.method)).toEqual(["workspace.provision", "workspace.recover", "workspace.provision"]);
	});

	test("no copy anywhere: started again empty, with the notice", async () => {
		const ws = await makeWorkspace("tr-empty", "provisioning");
		let provisions = 0;
		answers["workspace.provision"] = () => {
			if (provisions++ === 0) throw rpcError("home_missing");
			return {};
		};
		answers["workspace.recover"] = () => ({ source: "empty" });
		await t.deps.workspaces.provision(ws);
		const after = await statusOf(ws.id);
		expect(after.status).toBe("ready");
		expect(after.error).toContain("started again empty");
	});

	test("recovery fails: error with the reason, never left in provisioning", async () => {
		const ws = await makeWorkspace("tr-fail", "provisioning");
		answers["workspace.provision"] = () => {
			throw rpcError("home_missing");
		};
		answers["workspace.recover"] = () => {
			throw rpcError("eacces", "permission denied on the archive");
		};
		await t.deps.workspaces.provision(ws);
		const after = await statusOf(ws.id);
		expect(after.status).toBe("error");
		expect(after.error).toContain("permission denied on the archive");
	});
});

describe("setup that does not finish", () => {
	test("more than 10 minutes in setup on an online runner: failed with the runner's name and why", async () => {
		const stuck = await makeWorkspace("tr-stuck", "provisioning", SETUP_TIMEOUT_MS + 60_000);
		const fresh = await makeWorkspace("tr-fresh", "provisioning");
		answers["workspace.status"] = () => ({ provisioned: true, account: null, homeMissing: true });
		await t.deps.workspaces.sweepStuckSetup();
		const after = await statusOf(stuck.id);
		expect(after.status).toBe("error");
		expect(after.error).toContain("did not finish on de-threadripper-1");
		expect(after.error).toContain("files are missing");
		expect((await statusOf(fresh.id)).status).toBe("provisioning");
	});

	test("an offline runner's workspace waits for it instead", async () => {
		const stuck = await makeWorkspace("tr-offline", "provisioning", SETUP_TIMEOUT_MS + 60_000);
		online = false;
		await t.deps.workspaces.sweepStuckSetup();
		expect((await statusOf(stuck.id)).status).toBe("provisioning");
	});
});

describe("retry and reset files", () => {
	test("retry is refused for a workspace that has only just started setting up, and allowed once it is stuck", async () => {
		const young = await makeWorkspace("tr-young", "provisioning");
		expect((await alex.post(`/v1/workspaces/${young.id}/retry`, {})).status).toBe(409);
		const old = await makeWorkspace("tr-old", "provisioning", SETUP_STUCK_MS + 30_000);
		expect((await alex.post(`/v1/workspaces/${old.id}/retry`, {})).status).toBe(200);
	});

	test("reset files trashes the old home, provisions an empty one, keeps repositories and projects, and clones again", async () => {
		const ws = await makeWorkspace("tr-reset", "provisioning", SETUP_STUCK_MS + 30_000);
		const [r] = await t.deps.db.insert(repo).values({ orgId, fullName: "northport/game", slug: "game", cloneUrl: "https://github.com/northport/game.git", defaultBranch: "main", createdBy: alex.id } as never).returning();
		await t.deps.db.insert(workspaceRepo).values({ workspaceId: ws.id, repoId: r!.id, status: "ready" } as never);
		await t.deps.db.insert(container).values({ workspaceId: ws.id, slug: "menu", title: "Menu", instructions: "Menu", status: "ready", createdBy: alex.id });
		answers["workspace.resetFiles"] = () => ({ trashed: "C:\\yard-data\\trash\\yws-x-reset-1793830000000" });
		// The clone the reset starts is still running when the test looks.
		answers["repo.ensure"] = () => new Promise(() => {});
		const res = await alex.post(`/v1/workspaces/${ws.id}/reset-files`, {});
		expect(res.status).toBe(200);
		const dto = (await res.json()) as { status: string; error: string };
		expect(dto.status).toBe("ready");
		expect(dto.error).toContain("trash");
		expect(calls[0]).toMatchObject({ method: "workspace.resetFiles", params: { workspaceId: ws.id, orgId } });
		const mounts = await t.deps.db.select().from(workspaceRepo).where(eq(workspaceRepo.workspaceId, ws.id));
		expect(mounts).toHaveLength(1);
		expect(mounts[0]!.status).toBe("cloning");
		expect(await t.deps.db.select().from(container).where(eq(container.workspaceId, ws.id))).toHaveLength(1);
	});

	test("members cannot reset files; a ready workspace cannot be reset", async () => {
		const ws = await makeWorkspace("tr-member", "error");
		expect((await hannah.post(`/v1/workspaces/${ws.id}/reset-files`, {})).status).toBeGreaterThanOrEqual(403);
		const ready = await makeWorkspace("tr-ready", "ready");
		expect((await alex.post(`/v1/workspaces/${ready.id}/reset-files`, {})).status).toBe(409);
		expect(calls.filter((c) => c.method === "workspace.resetFiles")).toHaveLength(0);
	});

	test("a runner too old to reset says so and the workspace fails with that reason", async () => {
		const ws = await makeWorkspace("tr-oldrunner", "error");
		answers["workspace.resetFiles"] = () => {
			throw rpcError("unknown_method");
		};
		const res = await alex.post(`/v1/workspaces/${ws.id}/reset-files`, {});
		expect(res.status).toBe(409);
		const after = await statusOf(ws.id);
		expect(after.status).toBe("error");
		expect(after.error).toContain("too old");
	});
});

describe("setup waiting for the computer's owner to approve the workspace", () => {
	const fire = async (state: unknown) => {
		const handlers = (t.deps.links as unknown as { eventHandlers: Map<string, ((runner: string, p: unknown) => Promise<void>)[]> }).eventHandlers;
		for (const handler of handlers.get("runner.control") ?? []) await handler(runnerId, state);
	};

	test("the workspace says it waits for the owner while the runner holds the approval, and its setup screen is told", async () => {
		const ws = await makeWorkspace("tr-approval", "provisioning");
		const published: { channel: string; payload: unknown }[] = [];
		const publish = t.deps.broker.publish.bind(t.deps.broker);
		t.deps.broker.publish = ((channel: string, name: string, payload: unknown) => {
			if (name === "workspace.status") published.push({ channel, payload });
			return publish(channel, name as never, payload as never);
		}) as never;
		try {
			await fire({ level: "ask", paused: false, waiting: [ws.id] });
			let dto = (await (await alex.get(`/v1/workspaces/${ws.id}`)).json()) as { runner: { control: unknown; waitingForOwner: boolean } };
			expect(dto.runner).toMatchObject({ control: { level: "ask", paused: false }, waitingForOwner: true });
			expect(published).toContainEqual({ channel: `ws:${ws.id}`, payload: { workspaceId: ws.id } });

			published.length = 0;
			await fire({ level: "ask", paused: false, waiting: [] });
			dto = (await (await alex.get(`/v1/workspaces/${ws.id}`)).json()) as typeof dto;
			expect(dto.runner.waitingForOwner).toBe(false);
			expect(published).toContainEqual({ channel: `ws:${ws.id}`, payload: { workspaceId: ws.id } });

			// Nothing changed for it: no news.
			published.length = 0;
			await fire({ level: "ask", paused: true, waiting: [] });
			expect(published).toEqual([]);
		} finally {
			t.deps.broker.publish = publish;
		}
	});

	test("nobody approved it in time: it fails with what happened and what to do, not 'Waiting'", async () => {
		const ws = await makeWorkspace("tr-approval-timeout", "provisioning");
		answers["workspace.provision"] = () => {
			throw rpcError("needs_owner_approval", "The owner of this computer did not answer in time.");
		};
		await t.deps.workspaces.provision(ws);
		const after = await statusOf(ws.id);
		expect(after.status).toBe("error");
		expect(after.error).toBe("The owner of de-threadripper-1 did not approve this workspace in time (Privacy & control in the Yard app there). Retry setup, then approve it on that computer.");
	});

	test("an offline runner holds no approval open", async () => {
		const ws = await makeWorkspace("tr-approval-offline", "provisioning");
		await fire({ level: "approved", paused: false, waiting: [ws.id] });
		online = false;
		const dto = (await (await alex.get(`/v1/workspaces/${ws.id}`)).json()) as { runner: { waitingForOwner: boolean } };
		expect(dto.runner.waitingForOwner).toBe(false);
		await fire({ level: "approved", paused: false, waiting: [] });
	});
});
