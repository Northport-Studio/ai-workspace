import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { sha256Hex } from "@yard/shared";
import type { LinkMessage } from "@yard/shared/protocol";
import { chat, chatMessage, hostedInstance, repo, workspace } from "../db/schema/index.ts";
import { completeSetup } from "../lib/runner-setup.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let owner: TestUser;
let orgId: string;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Alex Kim");
	orgId = (await body(await owner.post("/v1/orgs", { name: "Northport" }))).id;
});
afterAll(() => t.close());

const rowOf = async (id: string) => (await t.deps.db.query.runner.findFirst({ where: (r, { eq }) => eq(r.id, id) }))!;
const hashOf = async (id: string) => (await rowOf(id)).tokenHash;

/** A connected runner that answers `method` (`runner.rotateToken` unless told otherwise) the way it is told to. */
function fakeRunner(runnerId: string, answer: (token: string) => { code: string } | { [key: string]: unknown; code?: never }, method = "runner.rotateToken", options: { os?: string; version?: string; install?: "build" | "checkout"; checkoutRoot?: string } = {}) {
	const closed: { code: number; reason: string }[] = [];
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req" || message.method !== method) return;
			const result = answer((message.params as { token: string }).token);
			const code = typeof result.code === "string" ? result.code : null;
			queueMicrotask(() =>
				void t.deps.links.receive(runnerId, code ? { type: "rpc.res", id: message.id, ok: false, error: { code, message: code } } : { type: "rpc.res", id: message.id, ok: true, result }),
			);
		},
		close(code: number, reason: string) {
			closed.push({ code, reason });
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities: { os: options.os ?? "linux", arch: "x64", hostname: "fake", cpus: 1, memBytes: 1, docker: null, gpu: [], driver: "process", posixMode: "off", ...(options.install ? { install: options.install, checkoutRoot: options.checkoutRoot ?? null } : {}) } as never, version: options.version ?? "0.9.0", instance: "fake" });
	return { closed };
}

describe("runner tokens", () => {
	test("the register dialog's names are the API's: lowercase letters, numbers and dashes, 3 to 40", async () => {
		for (const name of ["my pc", "-edge", "ab", "a".repeat(41), "under_score"]) expect((await owner.post(`/v1/orgs/${orgId}/runners`, { name })).status).toBe(400);
		expect((await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "  My-PC-01 " }))).runner.name).toBe("my-pc-01");
	});

	test("rotating an online runner's token hands it the new one first, then revokes the old one", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "online-01" }));
		let received = "";
		const fake = fakeRunner(created.runner.id, (token) => ((received = token), { ok: true, fromEnv: true }));
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {});
		expect(res.status).toBe(200);
		const rotated = await body(res);
		expect(rotated).toMatchObject({ delivered: true, fromEnv: true });
		expect(received).toBe(rotated.token);
		expect(await hashOf(created.runner.id)).toBe(await sha256Hex(rotated.token));
		expect(rotated.compose.env).toContain(`RUNNER_TOKEN=${rotated.token}`);
		// It took the new token, so its connection stays.
		expect(fake.closed).toEqual([]);
		expect(t.deps.links.isOnline(created.runner.id)).toBe(true);
		// Its settings say when, and who rotated it.
		expect(rotated.runner.token).toMatchObject({ rotatedBy: { id: owner.id, name: "Alex Kim" } });
		expect(Date.now() - Date.parse(rotated.runner.token.rotatedAt)).toBeLessThan(60_000);
	});

	test("a runner that cannot take the new token (too old, or it failed to save it) is revoked anyway and disconnected", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "older-01" }));
		const fake = fakeRunner(created.runner.id, () => ({ code: "unknown_method" }));
		const rotated = await body(await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {}));
		expect(rotated.delivered).toBe(false);
		// It is set up again: the command carries a new setup token, and the old runner token stops working.
		expect(rotated.token).toStartWith("yrs_");
		expect((await rowOf(created.runner.id)).setupTokenHash).toBe(await sha256Hex(rotated.token));
		expect(rotated.runner.setupPending).toBe(true);
		expect(fake.closed.map((c) => c.code)).toEqual([4003]);
		expect(rotated.command).toBe(`yard runner up --api ${t.deps.env.PUBLIC_API_URL} --token ${rotated.token}`);
	});

	test("a new runner gets a setup token, shown again until its first connection swaps it for the runner token", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "setup-01" }));
		const id = created.runner.id;
		expect(created.token).toStartWith("yrs_");
		expect(created.runner.setupPending).toBe(true);
		expect(await hashOf(id)).not.toBe(await sha256Hex(created.token));
		// The settings dialog asks for the steps again: the same token.
		const again = await body(await owner.get(`/v1/orgs/${orgId}/runners/${id}/setup`));
		expect(again.token).toBe(created.token);
		expect(again.command).toContain(created.token);

		// A connection that cannot take the runner token (the installer's check) leaves the setup token working.
		const setupHash = await sha256Hex(created.token);
		fakeRunner(id, () => ({ code: "unknown_method" }));
		expect(await completeSetup(t.deps, id, setupHash)).toBe(false);
		expect((await rowOf(id)).setupTokenHash).toBe(setupHash);

		let received = "";
		fakeRunner(id, (token) => ((received = token), { ok: true, fromEnv: false }));
		expect(await completeSetup(t.deps, id, setupHash)).toBe(true);
		expect(received).toStartWith("yrn_");
		expect(await rowOf(id)).toMatchObject({ tokenHash: await sha256Hex(received), setupTokenHash: null });
		expect((await owner.get(`/v1/orgs/${orgId}/runners/${id}/setup`)).status).toBe(409);
		const listed = (await body(await owner.get(`/v1/orgs/${orgId}/runners`))).runners.find((r: { id: string }) => r.id === id);
		expect(listed.setupPending).toBe(false);
	});

	test("only this organization's admins rotate its runners' tokens", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "guarded-01" }));
		const before = await hashOf(created.runner.id);
		const outsider = await t.signUp("mallory@elsewhere.dev");
		const other = (await body(await outsider.post("/v1/orgs", { name: "Elsewhere" }))).id;
		expect((await outsider.post(`/v1/orgs/${other}/runners/${created.runner.id}/rotate-token`, {})).status).toBe(404);
		expect((await outsider.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/rotate-token`, {})).status).toBe(404);
		expect((await outsider.post(`/v1/admin/runners/${created.runner.id}/rotate-token`, {})).status).toBe(403);
		expect(await hashOf(created.runner.id)).toBe(before);
	});
});

describe("personal runners", () => {
	test("only the owner places workspaces on it; everyone else reads unless the owner allows editing", async () => {
		const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { email: "sam@northport.dev", role: "member" }));
		const sam = await t.signUp("sam@northport.dev", "Sam Lee");
		expect((await sam.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {})).status).toBe(200);

		const mine = (await body(await sam.post("/v1/me/runners", { name: "sams-pc" }))).runner;
		expect(mine).toMatchObject({ kind: "personal", mine: true, othersCanEdit: false, owner: { id: sam.id } });

		// The org's admin sees it listed only as Sam's, and cannot place a workspace on it.
		expect((await sam.get(`/v1/orgs/${orgId}/runners`).then(body)).runners.find((r: { id: string }) => r.id === mine.id)).toMatchObject({ mine: true });
		const seen = (await owner.get(`/v1/orgs/${orgId}/runners`).then(body)).runners as { id: string }[];
		expect(seen.some((r) => r.id === mine.id)).toBe(false);
		expect((await owner.post(`/v1/orgs/${orgId}/workspaces`, { name: "Mine now", runnerId: mine.id })).status).toBe(404);
		expect((await owner.patch(`/v1/me/runners/${mine.id}`, { othersCanEdit: true })).status).toBe(404);

		const [ws] = await t.deps.db.insert(workspace).values({ orgId, runnerId: mine.id, slug: "sams-space", name: "Sam's space", status: "ready", createdBy: sam.id }).returning();
		const roleOf = async (who: TestUser) => (await body(await who.get(`/v1/workspaces/${ws!.id}`))).role;
		expect(await roleOf(sam)).toBe("owner");
		// An org owner is an owner of every workspace, except on someone's own machine.
		expect(await roleOf(owner)).toBe("viewer");
		expect((await owner.patch(`/v1/workspaces/${ws!.id}`, { name: "Renamed" })).status).toBe(403);

		expect((await sam.patch(`/v1/me/runners/${mine.id}`, { othersCanEdit: true })).status).toBe(200);
		// Editing is the most others get.
		expect(await roleOf(owner)).toBe("editor");
		expect((await owner.patch(`/v1/workspaces/${ws!.id}`, { name: "Renamed" })).status).toBe(403);

		// Leaving the organization archives what the person hosts on their own runner.
		expect((await owner.delete(`/v1/orgs/${orgId}/members/${sam.id}`)).status).toBe(200);
		const after = await t.deps.db.query.workspace.findFirst({ where: (w, { eq }) => eq(w.id, ws!.id) });
		expect(after?.status).toBe("archived");
	});
});

describe("runner restart", () => {
	test("an online runner restarts when an admin asks, without installing anything", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "restart-01" }));
		fakeRunner(created.runner.id, () => ({ restart: "service" }), "runner.restart");
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/restart`, {});
		expect(res.status).toBe(200);
		expect(await body<unknown>(res)).toEqual({ restart: "service" });
	});

	test("a runner from before the call is told to update once, not handed a 502", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "restart-02" }));
		fakeRunner(created.runner.id, () => ({ code: "unknown_method" }), "runner.restart");
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/restart`, {});
		expect(res.status).toBe(409);
		expect((await body(res)).code).toBe("runner_restart_unsupported");
	});
});

describe("runner update", () => {
	test("an online runner installs the newest build when an admin asks, and says how it restarts", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-01" }));
		fakeRunner(created.runner.id, () => ({ from: "0.6.0", to: "0.7.1", restart: "service" }), "runner.update");
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, {});
		expect(res.status).toBe(200);
		expect(await body<unknown>(res)).toEqual({ from: "0.6.0", to: "0.7.1", restart: "service" });
	});

	test("a runner from before the call is told to run yard update once, not handed a 502", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-02" }));
		fakeRunner(created.runner.id, () => ({ code: "unknown_method" }), "runner.update");
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, {});
		expect(res.status).toBe(409);
		const error = await body(res);
		expect(error.code).toBe("runner_update_unsupported");
		expect(error.error).toContain("yard update");
	});

	test("a Windows build before 0.50.2 cannot update itself: it is handed the PowerShell installer, and never asked", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-win-old" }));
		let asked = 0;
		fakeRunner(created.runner.id, () => (asked++, { from: "0.50.1", to: "0.51.0", restart: "service" }), "runner.update", { os: "win32", version: "0.50.1" });
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, {});
		expect(res.status).toBe(409);
		const error = await body(res);
		expect(error.code).toBe("runner_update_manual");
		expect(error.command).toMatch(/^irm .+\/install\.ps1 \| iex$/);
		expect(error.error).toContain("install.ps1");
		expect(asked).toBe(0);
	});

	test("a Windows build from 0.50.2 on updates as any other", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-win-new" }));
		fakeRunner(created.runner.id, () => ({ from: "0.50.2", to: "0.51.0", restart: "service" }), "runner.update", { os: "win32", version: "0.50.2", install: "build" });
		expect((await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, {})).status).toBe(200);
	});

	test("a runner run from a checkout is handed the git commands for its folder", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-checkout" }));
		fakeRunner(created.runner.id, () => ({ code: "update_unavailable" }), "runner.update", { install: "checkout", checkoutRoot: "/home/me/ai-workspace" });
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, {});
		expect(res.status).toBe(409);
		const error = await body(res);
		expect(error.code).toBe("runner_update_manual");
		expect(error.command).toBe('cd "/home/me/ai-workspace" && git pull --ff-only && bun install');
	});

	test("a runner older than 0.30.0 is not asked to wait until idle: it is told it cannot, before anything is sent", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-03" }));
		let asked = 0;
		fakeRunner(created.runner.id, () => (asked++, { from: "0.9.0", to: "0.30.0", restart: "service" }), "runner.update");
		const res = await owner.post(`/v1/orgs/${orgId}/runners/${created.runner.id}/update`, { whenIdle: true });
		expect(res.status).toBe(409);
		const error = await body(res);
		expect(error.code).toBe("runner_update_when_idle_unsupported");
		expect(error.error).toContain("0.9.0");
		expect(asked).toBe(0);
	});

	test("what an older runner is busy with is unknown, not an empty list", async () => {
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "update-04" }));
		fakeRunner(created.runner.id, () => ({ code: "unknown_method" }), "runner.busyWork");
		const busy = await body(await owner.get(`/v1/orgs/${orgId}/runners/${created.runner.id}/busy`));
		expect(busy).toEqual({ work: [], hidden: 0, listed: false, whenIdle: false, version: "0.9.0" });
	});

	test("the owner of a personal runner updates it and reads what runs on it; anyone else gets 404", async () => {
		const mine = (await body(await owner.post("/v1/me/runners", { name: "alex-laptop" }))).runner;
		let asked = 0;
		fakeRunner(mine.id, () => (asked++, { from: "0.9.0", to: "0.30.0", restart: "service" }), "runner.update");
		const res = await owner.post(`/v1/me/runners/${mine.id}/update`, {});
		expect(res.status).toBe(200);
		expect(await body<Record<string, unknown>>(res)).toEqual({ from: "0.9.0", to: "0.30.0", restart: "service" });
		expect(asked).toBe(1);
		const stranger = await t.signUp("stranger@elsewhere.dev");
		expect((await stranger.post(`/v1/me/runners/${mine.id}/update`, {})).status).toBe(404);
		expect((await stranger.get(`/v1/me/runners/${mine.id}/busy`)).status).toBe(404);
		expect(asked).toBe(1);
	});
});

describe("runner queue", () => {
	test("any member reads an org runner's queue: counts for every turn, entries only for their own", async () => {
		const invite = await body(await owner.post(`/v1/orgs/${orgId}/invites`, { email: "jo@northport.dev", role: "member" }));
		const jo = await t.signUp("jo@northport.dev", "Jo Park");
		expect((await jo.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {})).status).toBe(200);
		const created = await body(await owner.post(`/v1/orgs/${orgId}/runners`, { name: "queue-01" }));
		const runnerId = created.runner.id;
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, runnerId, slug: "queue-space", name: "Queue space", status: "ready", createdBy: owner.id }).returning();
		// One failed turn each: Alex's and Jo's.
		for (const [who, error] of [
			[owner.id, "Alex's secret plan failed"],
			[jo.id, "Jo's turn failed"],
		] as const) {
			const [c] = await t.deps.db.insert(chat).values({ workspaceId: ws!.id, userId: who, status: "error" }).returning();
			await t.deps.db.insert(chatMessage).values({ chatId: c!.id, seq: 1, role: "agent", text: "", meta: { error: { message: error } } } as never);
		}
		const [r] = await t.deps.db.insert(repo).values({ orgId, slug: "site", fullName: "northport/site", cloneUrl: "https://github.com/northport/site.git" }).returning();
		await t.deps.db.insert(hostedInstance).values([
			{ workspaceId: ws!.id, repoId: r!.id, appName: "web", runnerId, subdomain: "web-1", state: "running" },
			{ workspaceId: ws!.id, repoId: r!.id, appName: "api", runnerId, subdomain: "api-1", state: "sleeping" },
			{ workspaceId: ws!.id, repoId: r!.id, appName: "db", runnerId, subdomain: "db-1", state: "stopped" },
		]);

		const admin = await body(await owner.get(`/v1/orgs/${orgId}/runners/${runnerId}/queue`));
		expect(admin.counts).toEqual({ running: 0, queued: 0, held: 0, failed: 2 });
		expect(admin.entries).toHaveLength(2);
		expect(admin.hostedApps).toBe(2);

		const res = await jo.get(`/v1/orgs/${orgId}/runners/${runnerId}/queue`);
		expect(res.status).toBe(200);
		const member = await body(res);
		expect(member.counts).toEqual({ running: 0, queued: 0, held: 0, failed: 2 });
		expect(member.hostedApps).toBe(2);
		expect(member.entries.map((e: { owner: { id: string } }) => e.owner.id)).toEqual([jo.id]);
		// Nothing of anyone else's turns reaches them: not the title of their error, not their name.
		const text = JSON.stringify(member);
		expect(text).not.toContain("secret plan");
		expect(text).not.toContain("Alex Kim");
		// Retrying stays with the admins.
		expect((await jo.post(`/v1/orgs/${orgId}/runners/${runnerId}/retry-failed`, {})).status).toBe(403);
	});
});
