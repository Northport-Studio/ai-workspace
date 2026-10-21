/**
 * The first instance admin is claimed with a code only someone who can read
 * the API's console has; claiming is closed once there is an admin. Whoever
 * claims it is the owner, who alone makes and removes admins.
 */
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { adminClaim, agentUsage, auditEvent, feedback, runner, user, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp } from "../testing/harness.ts";

let t: TestApp;
afterEach(() => t?.close());

/** Asks for a code and reads it from the console, as the operator would. */
async function codeFor(who: { post: (path: string) => Promise<Response> }): Promise<string> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		expect((await who.post("/v1/admin/claim/request")).status).toBe(200);
		const line = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"));
		return line!.match(/(\d{4}-\d{4})/)![1]!;
	} finally {
		log.mockRestore();
	}
}

describe("claiming the first admin", () => {
	test("the code from the console makes the person admin; then the claim is closed", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const sam = await t.signUp("sam@northport.dev");
		expect(await (await alex.get("/v1/admin/claim")).json()).toEqual({ open: true, method: "code", isAdmin: false, isOwner: false });
		expect((await alex.get("/v1/admin/overview")).status).toBe(403);

		const code = await codeFor(alex);
		// Another person cannot use alex's code.
		expect((await sam.post("/v1/admin/claim", { code })).status).toBe(409);
		expect((await alex.post("/v1/admin/claim", { code })).status).toBe(200);
		expect(await (await alex.get("/v1/admin/claim")).json()).toMatchObject({ open: false, isAdmin: true, isOwner: true });
		expect((await alex.get("/v1/admin/overview")).status).toBe(200);
		// Closed for everyone after that.
		expect((await sam.post("/v1/admin/claim/request")).status).toBe(409);
		const [entry] = await t.deps.db.select().from(auditEvent).where(eq(auditEvent.action, "admin.claimed"));
		expect(entry?.actorId).toBe(alex.id);
	});

	test("five wrong codes use the code up", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const code = await codeFor(alex);
		for (let i = 0; i < 5; i++) expect((await alex.post("/v1/admin/claim", { code: "0000-0000" })).status).toBe(400);
		expect((await alex.post("/v1/admin/claim", { code })).status).toBe(409);
	});

	test("two people racing with valid codes: exactly one becomes admin", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const sam = await t.signUp("sam@northport.dev");
		const [a, s] = [await codeFor(alex), await codeFor(sam)];
		const results = await Promise.all([alex.post("/v1/admin/claim", { code: a }), sam.post("/v1/admin/claim", { code: s })]);
		expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
		expect((await t.deps.db.select().from(user).where(eq(user.isAdmin, true))).length).toBe(1);
		// Only the winner's code is used up, and only the winner is in the audit log.
		expect((await t.deps.db.select().from(adminClaim)).length).toBe(1);
		expect((await t.deps.db.select().from(auditEvent).where(eq(auditEvent.action, "admin.claimed"))).length).toBe(1);
	});

	test("two people racing for the button: exactly one becomes admin", async () => {
		t = await createTestApp({ IGNORE_INITIAL_ADMIN: "force" });
		const alex = await t.signUp("alex@northport.dev");
		const sam = await t.signUp("sam@northport.dev");
		const results = await Promise.all([alex.post("/v1/admin/claim", {}), sam.post("/v1/admin/claim", {})]);
		expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
		expect((await t.deps.db.select().from(user).where(eq(user.isAdmin, true))).length).toBe(1);
		expect((await t.deps.db.select().from(auditEvent).where(eq(auditEvent.action, "admin.claimed"))).length).toBe(1);
	});

	test("IGNORE_INITIAL_ADMIN skips the code only on a local instance", async () => {
		t = await createTestApp({ IGNORE_INITIAL_ADMIN: "1", PUBLIC_WEB_URL: "https://yard.example.com" });
		const alex = await t.signUp("alex@northport.dev");
		expect((await (await alex.get("/v1/admin/claim")).json()) as object).toMatchObject({ method: "code" });
		expect((await alex.post("/v1/admin/claim", {})).status).toBe(409);
		await t.close();
		t = await createTestApp({ IGNORE_INITIAL_ADMIN: "1", PUBLIC_WEB_URL: "http://localhost:5173" });
		const sam = await t.signUp("sam@northport.dev");
		expect((await sam.post("/v1/admin/claim", {})).status).toBe(200);
		// Two in-memory databases are migrated in this test.
	}, 30_000);
});

describe("the admin panel", () => {
	test("the owner manages admins and cannot be removed; a disabled person is signed out and cannot sign in", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const sam = await t.signUp("sam@northport.dev");
		const dave = await t.signUp("dave@northport.dev");
		await alex.post("/v1/admin/claim", { code: await codeFor(alex) });
		expect((await alex.patch(`/v1/admin/users/${alex.id}`, { isAdmin: false })).status).toBe(409);
		expect((await alex.patch(`/v1/admin/users/${sam.id}`, { isAdmin: true })).status).toBe(200);
		// Another admin can neither touch the owner nor make or remove admins.
		expect((await sam.patch(`/v1/admin/users/${alex.id}`, { isAdmin: false })).status).toBe(409);
		expect((await sam.patch(`/v1/admin/users/${alex.id}`, { disabled: true })).status).toBe(409);
		expect((await sam.patch(`/v1/admin/users/${dave.id}`, { isAdmin: true })).status).toBe(403);
		expect((await sam.delete(`/v1/admin/users/${alex.id}/sessions`)).status).toBe(403);
		const listedAlex = (await (await sam.get("/v1/admin/users?q=alex")).json()) as { users: { isOwner: boolean }[] };
		expect(listedAlex.users).toEqual([expect.objectContaining({ isOwner: true })]);

		// Admins still disable people who are not admins.
		expect((await sam.patch(`/v1/admin/users/${dave.id}`, { disabled: true })).status).toBe(200);
		expect((await dave.get("/v1/auth/me")).status).toBe(401);
		const signIn = await t.request("/v1/auth/signin", { method: "POST", json: { email: "dave@northport.dev", password: "correct horse battery" } });
		expect(signIn.status).toBe(403);
		const listed = (await (await sam.get("/v1/admin/users?q=dave")).json()) as { users: { disabled: boolean }[] };
		expect(listed.users).toEqual([expect.objectContaining({ disabled: true })]);
		// The owner removes an admin.
		expect((await alex.patch(`/v1/admin/users/${sam.id}`, { isAdmin: false })).status).toBe(200);
		expect((await sam.get("/v1/admin/overview")).status).toBe(403);
	});

	test("AI usage is summed by organization, person, provider, model and day", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		await alex.post("/v1/admin/claim", { code: await codeFor(alex) });
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", createdBy: alex.id }).returning();
		const row = { orgId, workspaceId: ws!.id, userId: alex.id, provider: "claude", model: "opus", accountKind: "signin" as const, durationMs: 1000 };
		await t.deps.db.insert(agentUsage).values([
			{ ...row, inputTokens: 100, outputTokens: 50, costUsd: 0.5, ok: "ok" },
			{ ...row, inputTokens: 10, outputTokens: 5, costUsd: 0.25, ok: "error" },
			{ ...row, provider: "codex", model: null, accountKind: "key", inputTokens: 1, outputTokens: 1, costUsd: null, ok: "ok" },
		]);
		const byOrg = (await (await alex.get("/v1/admin/usage/ai?groupBy=org")).json()) as { rows: { label: string; turns: number; inputTokens: number; costUsd: number; errors: number }[] };
		expect(byOrg.rows).toEqual([expect.objectContaining({ label: "Northport", turns: 3, inputTokens: 111, costUsd: 0.75, errors: 1 })]);
		const byProvider = (await (await alex.get("/v1/admin/usage/ai?groupBy=provider")).json()) as { rows: { key: string; turns: number }[] };
		expect(byProvider.rows.map((r) => [r.key, r.turns])).toEqual([["claude", 2], ["codex", 1]]);
		const byModel = (await (await alex.get("/v1/admin/usage/ai?groupBy=model")).json()) as { rows: { label: string; turns: number }[] };
		expect(byModel.rows.map((r) => [r.label, r.turns])).toEqual([["opus", 2], ["(not recorded)", 1]]);
		const overview = (await (await alex.get("/v1/admin/overview")).json()) as { turnsLastDay: number; orgs: number };
		expect(overview).toMatchObject({ turnsLastDay: 3, orgs: 1 });
	});

	test("a test email is logged without its text, and admin actions land in the audit log", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		await alex.post("/v1/admin/claim", { code: await codeFor(alex) });
		const sent = (await (await alex.post("/v1/admin/email/test")).json()) as { to: string; status: string };
		expect(sent).toMatchObject({ to: "alex@northport.dev", status: "logged" });
		const list = (await (await alex.get("/v1/admin/email")).json()) as { emails: Record<string, unknown>[] };
		expect(JSON.stringify(list)).not.toContain("If you can read it");
		const events = (await (await alex.get("/v1/admin/audit")).json()) as { events: { action: string }[] };
		expect(events.events.map((e) => e.action)).toEqual(["email.test", "admin.claimed"]);
	});

	test("feedback keeps the page and only the ids its sender may see; admins mark it seen and done", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const mallory = await t.signUp("mallory@elsewhere.dev");
		await alex.post("/v1/admin/claim", { code: await codeFor(alex) });
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", createdBy: alex.id }).returning();
		const sent = await mallory.post("/v1/feedback", { kind: "bug", title: "It broke", context: { path: "/northport/w/w?settings=1", orgId, workspaceId: ws!.id, viewport: { w: 390, h: 844 }, appVersion: "1.2.3" } });
		expect(sent.status).toBe(200);
		await alex.post("/v1/feedback", { kind: "feature", title: "Dark mode", context: { path: "/northport", orgId, workspaceId: ws!.id } });
		const list = (await (await alex.get("/v1/admin/feedback")).json()) as { feedback: { id: string; title: string; status: string; workspaceId: string | null; context: Record<string, unknown> | null }[] };
		const fromMallory = list.feedback.find((f) => f.title === "It broke")!;
		expect(fromMallory.context).toEqual({ path: "/northport/w/w", viewport: { w: 390, h: 844 }, appVersion: "1.2.3" });
		expect(fromMallory.workspaceId).toBeNull();
		const fromAlex = list.feedback.find((f) => f.title === "Dark mode")!;
		expect(fromAlex.context).toMatchObject({ orgId, workspaceId: ws!.id });
		expect(fromAlex.status).toBe("new");
		expect((await (await alex.patch(`/v1/admin/feedback/${fromAlex.id}`, { status: "done" })).json()) as object).toEqual({ id: fromAlex.id, status: "done", archivedAt: null });

		// Archived feedback leaves the inbox and the overview count, and comes back when unarchived.
		expect((await alex.patch(`/v1/admin/feedback/${fromAlex.id}`, {})).status).toBe(400);
		const archived = (await (await alex.patch(`/v1/admin/feedback/${fromMallory.id}`, { archived: true })).json()) as { status: string; archivedAt: string | null };
		expect(archived).toMatchObject({ status: "new", archivedAt: expect.any(String) });
		const titles = async (query: string) => ((await (await alex.get(`/v1/admin/feedback${query}`)).json()) as { feedback: { title: string }[] }).feedback.map((f) => f.title);
		expect(await titles("")).toEqual(["Dark mode"]);
		expect(await titles("?archived=true")).toEqual(["It broke"]);
		expect(((await (await alex.get("/v1/admin/overview")).json()) as { openFeedback: number }).openFeedback).toBe(0);
		expect((await mallory.patch(`/v1/admin/feedback/${fromMallory.id}`, { archived: false })).status).toBe(403);
		await alex.patch(`/v1/admin/feedback/${fromMallory.id}`, { archived: false });
		expect(await titles("")).toEqual(["Dark mode", "It broke"]);
	});

	test("environment feedback carries the workspace's runner, filled by the API; a runner sent by the client is ignored", async () => {
		t = await createTestApp();
		const alex = await t.signUp("alex@northport.dev");
		const mallory = await t.signUp("mallory@elsewhere.dev");
		await alex.post("/v1/admin/claim", { code: await codeFor(alex) });
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		const [box] = await t.deps.db
			.insert(runner)
			.values({ scope: "org", orgId, name: "gpu-01", tokenHash: "h-gpu-01", version: "0.14.2", capabilities: { os: "linux", arch: "x64", hostname: "gpu-01", cpus: 8, memBytes: 1, docker: "27.1", gpu: ["NVIDIA L4"], display: true, driver: "docker", posixMode: "numeric" } })
			.returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "w", name: "W", status: "ready", runnerId: box!.id, createdBy: alex.id }).returning();
		const forged = { kind: "personal", version: "9.9.9", driver: "process", os: "evil", arch: "x", gpu: false, useGpu: false };

		expect((await alex.post("/v1/feedback", { kind: "bug", area: "environment", title: "ffmpeg is missing", body: "ffmpeg: command not found", workspaceId: ws!.id, context: { runner: forged, area: "environment" } })).status).toBe(200);
		// Someone who cannot see the workspace gets nothing about its runner, whatever they send.
		expect((await mallory.post("/v1/feedback", { kind: "bug", area: "environment", title: "Peek", workspaceId: ws!.id, context: { workspaceId: ws!.id, runner: forged } })).status).toBe(200);

		const rows = await t.deps.db.select().from(feedback);
		const mine = rows.find((r) => r.title === "ffmpeg is missing")!;
		expect(mine.kind).toBe("bug");
		expect(mine.workspaceId).toBe(ws!.id);
		expect(mine.context).toEqual({ area: "environment", runner: { kind: "org", version: "0.14.2", driver: "docker", os: "linux", arch: "x64", gpu: true, useGpu: false } });
		const peek = rows.find((r) => r.title === "Peek")!;
		expect(peek.workspaceId).toBeNull();
		expect(peek.context).toEqual({ area: "environment" });

		// The inbox gets it as the API stored it.
		const list = (await (await alex.get("/v1/admin/feedback")).json()) as { feedback: { title: string; context: Record<string, unknown> | null }[] };
		expect(list.feedback.find((f) => f.title === "ffmpeg is missing")!.context).toMatchObject({ area: "environment", runner: { kind: "org", gpu: true } });
	});
});
