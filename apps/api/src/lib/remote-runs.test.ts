/**
 * Remote runs (docs/runner.md → Remote runs): which runners a project may send its commands to, and what refuses a
 * run before anything is packed. Tenant isolation is the point: other orgs' runners, official runners and other
 * people's personal runners are never offered, and naming one is answered as if it did not exist.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ProjectNeeds } from "@yard/shared/contract";
import type { LinkMessage, RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { chat, chatMessage, container, orgMember, runner, runnerNeedCheck, workspace, workspaceMember } from "../db/schema/index.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { capLog, linesFrom } from "./remote-runs.ts";

let t: TestApp;
let alex: TestUser;
let bea: TestUser;
let carl: TestUser;
let vic: TestUser;
let orgA: string;
let orgB: string;
let ctrId: string;
const ids: Record<string, string> = {};

const DOCKER: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box", cpus: 4, memBytes: 8e9, docker: "27", gpu: [], display: false, driver: "docker", posixMode: "off", remoteRuns: true };
const WINDOWS: RunnerCapabilities = { ...DOCKER, os: "win32", hostname: "pc", docker: null, driver: "process", display: true };

function connect(runnerId: string, capabilities: RunnerCapabilities) {
	const socket = {
		send(message: LinkMessage) {
			if (message.type !== "rpc.req") return;
			queueMicrotask(() => void t.deps.links.receive(runnerId, { type: "rpc.res", id: message.id, ok: true, result: { ok: true } }));
		},
		close() {
			t.deps.links.detach(runnerId, socket);
		},
	};
	t.deps.links.attach(runnerId, socket, { capabilities, version: "0.99.0", instance: "fake", protocol: 3 });
	return socket;
}

const orgRunner = async (who: TestUser, org: string, name: string) => (await body(await who.post(`/v1/orgs/${org}/runners`, { name }))).runner.id as string;
const needs = async (who: TestUser) => (await body(await who.get(`/v1/containers/${ctrId}/needs`))) as ProjectNeeds;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev");
	bea = await t.signUp("bea@elsewhere.dev");
	carl = await t.signUp("carl@northport.dev");
	vic = await t.signUp("vic@northport.dev");
	orgA = (await body(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	orgB = (await body(await bea.post("/v1/orgs", { name: "Elsewhere" }))).id;
	await t.deps.db.insert(orgMember).values([
		{ orgId: orgA, userId: carl.id, role: "member" },
		{ orgId: orgA, userId: vic.id, role: "member" },
	]);

	ids.home = await orgRunner(alex, orgA, "home");
	ids.win = await orgRunner(alex, orgA, "win-desktop");
	ids.linux = await orgRunner(alex, orgA, "linux-box");
	ids.other = await orgRunner(bea, orgB, "bea-windows");
	ids.alexPc = (await body(await alex.post("/v1/me/runners", { name: "alex-pc" }))).runner.id;
	ids.carlPc = (await body(await carl.post("/v1/me/runners", { name: "carl-pc" }))).runner.id;
	ids.official = (await t.deps.db.insert(runner).values({ scope: "official", name: "official-win", tokenHash: "official-remote-test" }).returning())[0]!.id;
	for (const [key, caps] of [["home", DOCKER], ["win", WINDOWS], ["linux", DOCKER], ["other", WINDOWS], ["alexPc", WINDOWS], ["carlPc", WINDOWS], ["official", WINDOWS]] as const) connect(ids[key]!, caps);
	// Every Windows runner takes runs, so only scoping keeps them out of the list.
	for (const key of ["other", "alexPc", "carlPc", "official"]) await t.deps.db.update(runner).set({ acceptsRemoteRuns: true }).where(eq(runner.id, ids[key]!));

	const [ws] = await t.deps.db.insert(workspace).values({ orgId: orgA, slug: "atlas", name: "Atlas", status: "ready", runnerId: ids.home, createdBy: alex.id }).returning();
	await t.deps.db.insert(workspaceMember).values({ workspaceId: ws!.id, userId: vic.id, role: "viewer" });
	const [ctr] = await t.deps.db.insert(container).values({ workspaceId: ws!.id, slug: "win-app", title: "Windows app", instructions: "Check the window", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
});
afterAll(() => t.close());

describe("the need", () => {
	test("declaring it saves it and posts one Needs card; the same need again posts none", async () => {
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.runnerId, ids.home!));
		const row = async () => (await t.deps.db.select().from(container).where(eq(container.id, ctrId)))[0]!;
		const actor = { userId: alex.id, role: "owner" as const };
		const first = await t.deps.remoteRuns.setNeed(ws!, await row(), { desktop: true, os: "windows", why: "WinForms window" }, actor);
		expect(first).toMatchObject({ needKey: "desktop:windows", posted: true, metHere: false });
		const again = await t.deps.remoteRuns.setNeed(ws!, await row(), { desktop: true, os: "windows", why: "still" }, actor);
		expect(again.posted).toBe(false);
		const cards = (await t.deps.db.select({ meta: chatMessage.meta }).from(chatMessage).innerJoin(chat, eq(chat.id, chatMessage.chatId)).where(eq(chat.containerId, ctrId))).filter((m) => m.meta?.actions?.some((a) => a.kind === "needs"));
		expect(cards).toHaveLength(1);
	});

	test("a viewer cannot declare one", async () => {
		const [ws] = await t.deps.db.select().from(workspace).where(eq(workspace.runnerId, ids.home!));
		const [row] = await t.deps.db.select().from(container).where(eq(container.id, ctrId));
		await expect(t.deps.remoteRuns.setNeed(ws!, row!, { desktop: true, os: "linux", why: "" }, { userId: vic.id, role: "viewer" })).rejects.toMatchObject({ status: 403 });
	});
});

describe("which runners are offered", () => {
	test("the org's own runners and the viewer's personal ones; never official, other orgs', others' personal, or the workspace's own", async () => {
		const forAlex = await needs(alex);
		const names = forAlex.runners.map((r) => r.name).sort();
		expect(names).toEqual(["alex-pc", "linux-box", "win-desktop"]);
		const forCarl = await needs(carl);
		expect(forCarl.runners.map((r) => r.name).sort()).toEqual(["carl-pc", "linux-box", "win-desktop"]);
	});

	test("each says where it stands, from its current capabilities", async () => {
		const byName = Object.fromEntries((await needs(alex)).runners.map((r) => [r.name, r]));
		expect(byName["alex-pc"]).toMatchObject({ state: "reported", online: true, platform: "Windows · direct" });
		expect(byName["win-desktop"]).toMatchObject({ state: "not-accepting" });
		expect(byName["linux-box"]).toMatchObject({ state: "missing", missing: ["runs Linux, not Windows"] });
	});

	test("a runner is confirmed only by a passed run, and only while it still matches", async () => {
		await t.deps.db.insert(runnerNeedCheck).values({ runnerId: ids.alexPc!, needKey: "desktop:windows", confirmedAt: new Date() });
		expect((await needs(alex)).runners.find((r) => r.name === "alex-pc")).toMatchObject({ state: "confirmed" });
		// The same machine reconnects without a display: what it proved no longer counts.
		connect(ids.alexPc!, { ...WINDOWS, display: false });
		expect((await needs(alex)).runners.find((r) => r.name === "alex-pc")).toMatchObject({ state: "missing", missing: ["no display"], confirmedAt: null });
		connect(ids.alexPc!, WINDOWS);
	});
});

describe("picking a runner", () => {
	test("another org's runner, an official one or someone else's personal runner is answered as not found", async () => {
		for (const id of [ids.other, ids.official, ids.carlPc, ids.home]) {
			const res = await alex.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: id });
			expect(res.status).toBe(404);
		}
	});

	test("a viewer cannot pick one", async () => {
		expect((await vic.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: ids.win })).status).toBe(403);
	});

	test("an editor picks one, and the chat says so", async () => {
		const res = await alex.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: ids.win });
		expect(res.status).toBe(200);
		expect(((await body(res)) as ProjectNeeds).chosen).toEqual({ id: ids.win!, name: "win-desktop" });
	});
});

describe("refusals before anything is packed", () => {
	const start = (who: TestUser, json: Record<string, unknown> = { command: "dotnet test" }) => who.post(`/v1/containers/${ctrId}/remote-runs`, json);

	test("a runner that does not take remote runs", async () => {
		const res = await start(alex);
		expect(res.status).toBe(409);
		expect((await body(res)).code).toBe("remote_runs_off");
	});

	test("taking runs is off by default, and turned on in the runner's settings", async () => {
		const [row] = await t.deps.db.select().from(runner).where(eq(runner.id, ids.win!));
		expect(row!.acceptsRemoteRuns).toBe(false);
		const res = await alex.patch(`/v1/orgs/${orgA}/runners/${ids.win}`, { acceptsRemoteRuns: true });
		expect(res.status).toBe(200);
		expect((await body(res)).acceptsRemoteRuns).toBe(true);
	});

	test("a runner that is offline", async () => {
		t.deps.links.drop(ids.win!, "test");
		const res = await start(alex);
		expect([res.status, (await body(res)).code]).toEqual([409, "runner_offline"]);
		connect(ids.win!, WINDOWS);
	});

	test("a runner too old to take them", async () => {
		connect(ids.win!, { ...WINDOWS, remoteRuns: undefined });
		const res = await start(alex);
		expect([res.status, (await body(res)).code]).toEqual([409, "runner_update_required"]);
		connect(ids.win!, WINDOWS);
	});

	test("no storage bucket: the output has nowhere to go", async () => {
		const res = await start(alex);
		expect([res.status, (await body(res)).code]).toEqual([409, "storage_required"]);
	});

	test("someone who did not pick a personal runner cannot run on it", async () => {
		await alex.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: ids.alexPc });
		const res = await start(carl);
		expect([res.status, (await body(res)).code]).toEqual([404, "runner_not_found"]);
	});

	test("no runner picked names the ones that could run it", async () => {
		await alex.put(`/v1/containers/${ctrId}/remote-runner`, { runnerId: null });
		const res = await start(alex);
		const out = await body(res);
		expect([res.status, out.code]).toEqual([409, "needs_runner"]);
		expect(out.error).toContain("alex-pc");
		expect(out.error).toContain("win-desktop");
	});

	test("a viewer cannot start one", async () => {
		expect((await start(vic)).status).toBe(403);
	});
});

test("the log keeps its last lines and follows by line count", () => {
	const long = Array.from({ length: 50_000 }, (_, i) => `line ${i}`).join("\n");
	const capped = capLog(long);
	expect(capped.length).toBeLessThanOrEqual(256 * 1024);
	expect(capped.endsWith("line 49999")).toBe(true);
	expect(capped.split("\n")[0]).toMatch(/^line \d+$/);
	const row = { log: "c\nd\ne", logLines: 5 };
	expect(linesFrom(row, 0)).toEqual({ lines: ["c", "d", "e"], total: 5 });
	expect(linesFrom(row, 3)).toEqual({ lines: ["d", "e"], total: 5 });
	expect(linesFrom(row, 5)).toEqual({ lines: [], total: 5 });
});
