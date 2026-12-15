/**
 * Local previews (decision 029): a one-minute `preview` ticket for one port of one project, served by the loopback
 * listener of the workspace's own computer; the runner asks again (`direct.recheck`) while its cookie lasts.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import { container, directTicket, orgMember, runner, workspaceMember } from "../db/schema/index.ts";
import { fakeRunner } from "../testing/fake-runner.ts";
import { body, createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let vera: TestUser;
let outsider: TestUser;
let wsId: string;
let otherWsId: string;
let runnerId: string;
let ctrId: string;
let otherCtrId: string;

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	outsider = await t.signUp("sam@elsewhere.dev", "Sam");
	const orgId = await t.createOrg(alex, "Northport");
	vera = await t.addMember(alex, orgId, "vera@northport.dev", "Vera");
	runnerId = await t.addRunner(orgId, { localDirect: true, devicePublicKey: "ZGV2aWNlLWtleQ==" });
	wsId = await t.addWorkspace(orgId, alex, { runnerId });
	otherWsId = await t.addWorkspace(orgId, alex, { runnerId, slug: "beta", name: "Beta" });
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: vera.id, role: "viewer" });
	const [ctr] = await db.insert(container).values({ workspaceId: wsId, slug: "site", title: "Site", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	const [other] = await db.insert(container).values({ workspaceId: otherWsId, slug: "other", title: "Other", instructions: "x", status: "draft", createdBy: alex.id }).returning();
	ctrId = ctr!.id;
	otherCtrId = other!.id;
	fakeRunner(t, runnerId);
}, 60_000);
afterAll(() => t.close());

type Issued = { url: null; ticket: string; expiresAt: string; deviceKey: string };
const ask = (who: TestUser, json: Record<string, unknown>, ws = wsId) => who.post(`/v1/workspaces/${ws}/direct`, { purpose: "preview", local: true, ...json });
const payloadOf = (ticket: string) => JSON.parse(Buffer.from(ticket.split(".")[0]!, "base64url").toString("utf8"));

describe("preview tickets", () => {
	test("anyone who sees the workspace gets one for a port of its project", async () => {
		const res = await ask(vera, { project: ctrId, port: 5173 });
		expect(res.status).toBe(200);
		const issued = await body<Issued>(res);
		expect(issued.url).toBeNull();
		expect(issued.deviceKey).toBe("ZGV2aWNlLWtleQ==");
		expect(payloadOf(issued.ticket)).toMatchObject({ aud: runnerId, sub: vera.id, ws: wsId, ctr: "site", purpose: "preview", project: ctrId, port: 5173 });
	});

	test("it is local, names a project and a port, and the project is the workspace's", async () => {
		expect((await ask(alex, { project: ctrId })).status).toBe(400);
		expect((await ask(alex, { port: 3000 })).status).toBe(400);
		expect((await ask(alex, { project: ctrId, port: 3000, local: false })).status).toBe(400);
		expect((await ask(alex, { project: otherCtrId, port: 3000 })).status).toBe(404);
		expect((await ask(outsider, { project: ctrId, port: 3000 })).status).toBeGreaterThanOrEqual(403);
	});

	test("a computer without a local listener is refused", async () => {
		await t.deps.db.update(runner).set({ localDirect: false }).where(eq(runner.id, runnerId));
		try {
			const res = await ask(alex, { project: ctrId, port: 3000 });
			expect(res.status).toBe(409);
		} finally {
			await t.deps.db.update(runner).set({ localDirect: true }).where(eq(runner.id, runnerId));
		}
	});
});

describe("rechecking a preview's cookie", () => {
	const issue = async (who: TestUser) => payloadOf((await body<Issued>(ask(who, { project: ctrId, port: 3000 }))).ticket).tid as string;

	test("only a used preview ticket of this computer, while its person still sees the workspace", async () => {
		const tid = await issue(vera);
		await expect(t.deps.direct.recheck(runnerId, tid)).rejects.toThrow();
		await t.deps.direct.authorize(runnerId, tid);
		await t.deps.direct.recheck(runnerId, tid);
		await expect(t.deps.direct.recheck("rnr_someoneelse", tid)).rejects.toThrow();

		// Removed from the organization: the next recheck refuses.
		await t.deps.db.delete(workspaceMember).where(and(eq(workspaceMember.workspaceId, wsId), eq(workspaceMember.userId, vera.id)));
		await t.deps.db.delete(orgMember).where(eq(orgMember.userId, vera.id));
		await expect(t.deps.direct.recheck(runnerId, tid)).rejects.toThrow();
	});

	test("no longer than twelve hours", async () => {
		const tid = await issue(alex);
		await t.deps.direct.authorize(runnerId, tid);
		await t.deps.db.update(directTicket).set({ createdAt: new Date(Date.now() - 12 * 3600_000 - 1000) }).where(eq(directTicket.id, tid));
		await expect(t.deps.direct.recheck(runnerId, tid)).rejects.toThrow();
	});
});
