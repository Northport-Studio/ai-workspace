/**
 * Each source of a notification that asks for something settles it once that thing is done, by whoever did it:
 * a project running again, a conflict resolved, a device change decided, a monitor recovered, a domain verified
 * again, a comment thread resolved. Informational notifications stay as they are.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { ChatRow } from "./chat/engine.ts";
import { container, hostingDomain, notification, orgMember, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { txtValue } from "./hosting-domains.ts";
import { subjects } from "./notify.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let wsId: string;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "admin" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	await t.deps.db.update(orgMember).set({ role: "admin" }).where(and(eq(orgMember.orgId, orgId), eq(orgMember.userId, hannah.id)));
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

/** Someone's notifications about `subject`, oldest first. */
const about = async (who: TestUser, subject: string) => (await t.deps.db.select().from(notification).where(and(eq(notification.userId, who.id), eq(notification.subject, subject)))).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
const settled = (rows: { settledAt: Date | null; readAt: Date | null }[]) => rows.length > 0 && rows.every((r) => r.settledAt && r.readAt);

async function project(who: TestUser) {
	const [ctr] = await t.deps.db
		.insert(container)
		.values({ workspaceId: wsId, slug: `p-${crypto.randomUUID().slice(0, 8)}`, title: "Bulk select", instructions: "x", status: "ready", startedBy: who.id })
		.returning();
	return ctr!;
}

/** A turn of the project's agent ending, as the chat engine reports it. */
async function endTurn(who: TestUser, containerId: string, end: { questions?: boolean; error?: boolean; mode?: "chat" | "implement" }) {
	const turn = {
		chat: { containerId } as ChatRow,
		mode: end.mode ?? "chat",
		userId: who.id,
		ok: !end.error,
		cancelled: false,
		questions: end.questions ? [{ id: "q1", question: "Which table?", type: "text" as const }] : [],
		error: end.error ? { message: "The agent crashed", auth: false } : null,
		todos: [],
		background: [],
	};
	for (const hook of t.deps.chats.turnEnded) await hook(turn as never).catch(() => {});
}

/** The project's chat changing status, as the chat engine reports it (an answer from anywhere starts a turn). */
async function chatStatus(containerId: string, status: "running" | "idle") {
	for (const hook of t.deps.chats.statusChanged) await hook({ id: `cht_${containerId}`, containerId } as ChatRow, status).catch(() => {});
}

describe("projects", () => {
	test("“needs your input” settles when the agent runs again, and a second one replaces the first", async () => {
		const ctr = await project(alex);
		await endTurn(alex, ctr.id, { questions: true });
		await endTurn(alex, ctr.id, { questions: true });
		const asks = await about(alex, subjects.containerInput(ctr.id));
		expect(asks).toHaveLength(2);
		expect(asks.filter((r) => !r.settledAt)).toHaveLength(1);

		await chatStatus(ctr.id, "running");
		expect(settled(await about(alex, subjects.containerInput(ctr.id)))).toBe(true);
	});

	test("“stopped with an error” settles when the project runs again; a “finished” one never does", async () => {
		const ctr = await project(alex);
		await endTurn(alex, ctr.id, { error: true, mode: "implement" });
		await endTurn(alex, ctr.id, { mode: "implement" });
		expect(await about(alex, subjects.containerError(ctr.id))).toHaveLength(1);

		await chatStatus(ctr.id, "running");
		expect(settled(await about(alex, subjects.containerError(ctr.id)))).toBe(true);
		const done = (await t.deps.db.select().from(notification).where(eq(notification.userId, alex.id))).filter((r) => r.kind === "done");
		expect(done.length).toBeGreaterThan(0);
		expect(done.every((r) => !r.subject && !r.settledAt)).toBe(true);
	});
});

describe("conflicts", () => {
	test("resolving one settles it for everyone who was told", async () => {
		const id = `cfl_${crypto.randomUUID()}`;
		await t.deps.conflicts.record({
			id,
			workspaceId: wsId,
			container: null,
			path: "notes/plan.md",
			kind: "text",
			source: "save",
			blockId: null,
			ours: { kind: "person", name: "Alex Kim", userId: alex.id },
			theirs: { kind: "person", name: "Hannah Lee", userId: hannah.id },
			hasBase: true,
			createdAt: new Date().toISOString(),
		});
		expect((await about(alex, subjects.conflict(id))).map((r) => r.settledAt)).toEqual([null]);
		expect((await about(hannah, subjects.conflict(id))).map((r) => r.settledAt)).toEqual([null]);

		await t.deps.conflicts.resolved(wsId, id, "ours", alex.id);
		expect(settled(await about(alex, subjects.conflict(id)))).toBe(true);
		expect(settled(await about(hannah, subjects.conflict(id)))).toBe(true);
	});
});

describe("runner device changes", () => {
	let n = 0;
	const device = () => ({ publicKey: `key-${++n}`, machineIdHash: `machine-${n}`, hostname: `laptop-${n}`, os: "linux", arch: "x64" });
	const orgRunner = async () => {
		const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: `box-${crypto.randomUUID().slice(0, 6)}`, tokenHash: crypto.randomUUID(), version: "0.66.0" }).returning();
		await t.deps.devices.decide(r!, device() as never, null);
		const [pinned] = await t.deps.db.select().from(runner).where(eq(runner.id, r!.id));
		return pinned!;
	};
	const held = async (r: typeof runner.$inferSelect) => {
		const out = await t.deps.devices.decide(r, device() as never, "10.0.0.9");
		if (out.action !== "hold") throw new Error(`expected a hold, got ${out.action}`);
		return out.change;
	};

	for (const how of ["approve", "reject", "reset"] as const) {
		test(`one admin's ${how} settles it for every admin`, async () => {
			const r = await orgRunner();
			const change = await held(r);
			const subject = subjects.deviceChange(change.id);
			expect(await about(alex, subject)).toHaveLength(1);
			expect(await about(hannah, subject)).toHaveLength(1);

			if (how === "approve") await t.deps.devices.approve(r, change, hannah.id);
			else if (how === "reject") await t.deps.devices.reject(r, change, hannah.id);
			else await t.deps.devices.reset(r, hannah.id);
			expect(settled(await about(alex, subject))).toBe(true);
			expect(settled(await about(hannah, subject))).toBe(true);
		});
	}
});

describe("monitors", () => {
	const alert = (monitorKind: "flow" | "cron" | "runner", monitorId: string, event: "failing" | "recovered" | "runner_offline" | "runner_online") =>
		t.deps.monitors.alerts.send({ orgId, workspaceId: wsId, monitorKind, monitorId, monitorName: "Checkout", event, title: `Checkout ${event}`, message: event, href: "/x" });

	test("a failure settles on “recovered”; the recovery itself stays an ordinary notification", async () => {
		const subject = subjects.monitor("flow", "flw_checkout");
		await alert("flow", "flw_checkout", "failing");
		expect((await about(alex, subject)).map((r) => r.settledAt)).toEqual([null]);
		expect(await about(hannah, subject)).toHaveLength(1);

		await alert("flow", "flw_checkout", "recovered");
		expect(settled(await about(alex, subject))).toBe(true);
		expect(settled(await about(hannah, subject))).toBe(true);
		const [recovery] = (await t.deps.db.select().from(notification).where(eq(notification.userId, alex.id))).filter((r) => r.title === "Checkout recovered");
		expect(recovery).toMatchObject({ subject: null, settledAt: null, readAt: null });
	});

	test("“runner offline” settles on “runner online”, and only for that runner", async () => {
		await alert("runner", "run_a", "runner_offline");
		await alert("runner", "run_b", "runner_offline");
		await alert("runner", "run_a", "runner_online");
		expect(settled(await about(alex, subjects.monitor("runner", "run_a")))).toBe(true);
		expect((await about(alex, subjects.monitor("runner", "run_b"))).map((r) => r.settledAt)).toEqual([null]);
	});
});

describe("hosting domains", () => {
	const lapsedDomain = async (name: string) => {
		const [r] = await t.deps.db.insert(runner).values({ scope: "org", orgId, name: `host-${name}`, tokenHash: crypto.randomUUID(), version: "0.66.0" }).returning();
		const [row] = await t.deps.db.insert(hostingDomain).values({ runnerId: r!.id, domain: `${name}.northport.dev`, token: `token-${name}`, status: "pending", graceUntil: new Date(Date.now() + 86_400_000) }).returning();
		await (t.deps.hosting.domains as unknown as { lapsed(r: unknown, row: unknown): Promise<void> }).lapsed(r, row);
		expect(await about(alex, subjects.domain(row!.id))).toHaveLength(1);
		return row!;
	};

	test("verified again by its TXT record: settled", async () => {
		const row = await lapsedDomain("txt");
		t.deps.hosting.domains.resolveTxt = async () => [[txtValue(row.token)]];
		expect((await t.deps.hosting.domains.verify(row)).status).toBe("verified");
		expect(settled(await about(alex, subjects.domain(row.id)))).toBe(true);
		expect(settled(await about(hannah, subjects.domain(row.id)))).toBe(true);
	});

	test("vouched for by an instance admin: settled", async () => {
		const row = await lapsedDomain("admin");
		await t.deps.hosting.domains.markVerified(row);
		expect(settled(await about(alex, subjects.domain(row.id)))).toBe(true);
	});
});

describe("comment threads", () => {
	test("resolving a thread settles its mentions and replies; reopening does not bring them back", async () => {
		const thread = (await (await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_settle" }, body: "@hannah can you check?" })).json()) as { id: string };
		await hannah.post(`/v1/comment-threads/${thread.id}/comments`, { body: "Looking" });
		const subject = subjects.thread(thread.id);
		expect((await about(hannah, subject)).filter((r) => !r.settledAt)).toHaveLength(1);
		expect((await about(alex, subject)).filter((r) => !r.settledAt)).toHaveLength(1);

		expect((await alex.post(`/v1/comment-threads/${thread.id}/resolve`)).status).toBe(200);
		expect(settled(await about(hannah, subject))).toBe(true);
		expect(settled(await about(alex, subject))).toBe(true);

		await alex.post(`/v1/comment-threads/${thread.id}/reopen`);
		expect(settled(await about(hannah, subject))).toBe(true);
	});
});
