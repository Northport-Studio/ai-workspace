/**
 * Optional email: who gets which activity email, that the in-app notification never depends on it, that a failing
 * mail server breaks nothing, and that the signed unsubscribe link turns off one category without a session.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { and, eq } from "drizzle-orm";
import type { ChatRow } from "./chat/engine.ts";
import { container, notification, orgMember, user, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import type { EmailMessage } from "./email.ts";
import { unsubscribeToken } from "./email-preferences.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let orgId: string;
let wsId: string;

const ALL_OFF = { security: false, comments: false, agent_input: false, agent_result: false, conflicts: false, monitors: false };

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
	const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "hannah@northport.dev", role: "member" })).json()) as { url: string };
	hannah = await t.signUp("hannah@northport.dev", "Hannah <script>alert(1)</script>");
	await hannah.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas & <b>Co</b>", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
});
afterAll(() => t.close());

/** Mail sent to someone while `run` ran. */
async function mailDuring(to: TestUser, run: () => Promise<unknown>): Promise<EmailMessage[]> {
	const before = t.deps.mailer.list(to.email).length;
	await run();
	return t.deps.mailer.list(to.email).slice(before);
}
const notes = async (who: TestUser) => (await t.deps.db.select().from(notification).where(eq(notification.userId, who.id))).length;
const prefs = async (who: TestUser) => (await (await who.get("/v1/auth/email-preferences")).json()) as Record<string, boolean>;

/** A turn of an agent in a project ending, as the chat engine reports it. */
async function endTurn(who: TestUser, end: { mode: "implement" | "chat"; questions?: boolean; error?: boolean; ok?: boolean }) {
	const [ctr] = await t.deps.db
		.insert(container)
		.values({ workspaceId: wsId, slug: `p-${crypto.randomUUID().slice(0, 8)}`, title: "Bulk select", instructions: "x", status: "ready", startedBy: who.id })
		.returning();
	const turn = {
		chat: { containerId: ctr!.id } as ChatRow,
		mode: end.mode,
		userId: who.id,
		ok: end.ok ?? !end.error,
		cancelled: false,
		questions: end.questions ? [{ id: "q1", question: "Which table?", type: "text" as const }] : [],
		error: end.error ? { message: "The agent crashed", auth: false } : null,
		todos: [],
		background: [],
	};
	// The project's canvas block cannot be updated without a runner; the notification comes before that.
	for (const hook of t.deps.chats.turnEnded) await hook(turn as never).catch(() => {});
}

const conflict = (who: TestUser) =>
	t.deps.conflicts.record({
		id: `cfl_${crypto.randomUUID()}`,
		workspaceId: wsId,
		container: null,
		path: "notes/plan.md",
		kind: "text",
		source: "save",
		blockId: null,
		ours: { kind: "person", name: "Alex Kim", userId: who.id },
		theirs: { kind: "agent", name: "Claude" },
		hasBase: true,
		createdAt: new Date().toISOString(),
	});

describe("email preferences", () => {
	test("security notices and monitor alerts are on and activity is off by default; a change persists", async () => {
		expect(await prefs(hannah)).toEqual({ security: true, comments: false, agent_input: false, agent_result: false, conflicts: false, monitors: true });
		const saved = await hannah.put("/v1/auth/email-preferences", { comments: true });
		expect(await saved.json()).toMatchObject({ security: true, comments: true });
		expect(await prefs(hannah)).toMatchObject({ comments: true, agent_input: false });
		await hannah.put("/v1/auth/email-preferences", ALL_OFF);
		expect(await prefs(hannah)).toEqual(ALL_OFF);
		await hannah.put("/v1/auth/email-preferences", { security: true });
	});

	test("with every activity category off, events notify in the app and send no email", async () => {
		const before = await notes(alex);
		const mail = await mailDuring(alex, async () => {
			await hannah.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_a" }, body: "@alex look" });
			await endTurn(alex, { mode: "chat", questions: true });
			await endTurn(alex, { mode: "implement", error: true });
			await conflict(alex);
		});
		expect(mail).toEqual([]);
		expect(await notes(alex)).toBe(before + 4);
	});

	test("each activity category, once on, sends exactly one email for its own event and none for the others", async () => {
		const cases: [string, () => Promise<unknown>][] = [
			["comments", () => hannah.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_b" }, body: "@alex mention" })],
			["agent_input", () => endTurn(alex, { mode: "chat", questions: true })],
			["agent_result", () => endTurn(alex, { mode: "implement", error: true })],
			["conflicts", () => conflict(alex)],
		];
		for (const [category] of cases) {
			await alex.put("/v1/auth/email-preferences", { ...ALL_OFF, [category]: true });
			for (const [other, run] of cases) {
				const mail = await mailDuring(alex, run);
				expect({ category, other, sent: mail.length }).toEqual({ category, other, sent: other === category ? 1 : 0 });
				if (other !== category) continue;
				const [m] = mail;
				expect(m!.kind).toBe("activity");
				expect(m!.html).toContain('alt="Yard"');
				expect(m!.html).toContain(`${t.env.PUBLIC_WEB_URL}/account/email`);
				expect(m!.html).toContain("Unsubscribe from these emails");
				expect(m!.text).toContain(`${t.env.PUBLIC_WEB_URL}/account/email`);
				expect(m!.headers).toMatchObject({ "List-Unsubscribe": expect.stringContaining(`${t.env.PUBLIC_API_URL}/v1/email/unsubscribe?u=${alex.id}&c=${category}&t=`), "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" });
			}
		}
		await alex.put("/v1/auth/email-preferences", ALL_OFF);
	});

	test("an implement turn that finishes the spec emails agent_result", async () => {
		await alex.put("/v1/auth/email-preferences", { agent_result: true });
		const mail = await mailDuring(alex, () => endTurn(alex, { mode: "implement", ok: true }));
		expect(mail.map((m) => m.subject)).toEqual(["“Bulk select” is done"]);
		await alex.put("/v1/auth/email-preferences", ALL_OFF);
	});

	test("a reply emails the others in the thread, never the author; someone without access is not emailed", async () => {
		await alex.put("/v1/auth/email-preferences", { comments: true });
		await hannah.put("/v1/auth/email-preferences", { comments: true });
		const started = (await (await alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_c" }, body: "Starting a thread" })).json()) as { id: string };
		let toAlex: EmailMessage[] = [];
		const toHannah = await mailDuring(hannah, async () => {
			toAlex = await mailDuring(alex, () => hannah.post(`/v1/comment-threads/${started.id}/comments`, { body: "Reply <script>alert(2)</script>" }));
		});
		expect(toHannah).toEqual([]);
		expect(toAlex).toHaveLength(1);
		// Names, workspace names and comment text are escaped in the HTML.
		expect(toAlex[0]!.html).not.toContain("<script>");
		expect(toAlex[0]!.html).toContain("Reply &lt;script&gt;alert(2)&lt;/script&gt;");
		expect(toAlex[0]!.html).toContain("Hannah &lt;script&gt;");
		expect(toAlex[0]!.html).toContain("Atlas &amp; &lt;b&gt;Co&lt;/b&gt;");

		// Someone without access to the workspace is never emailed, even when named.
		const outsider = await t.signUp("sam@elsewhere.dev", "Sam");
		await outsider.put("/v1/auth/email-preferences", { comments: true });
		const mail = await mailDuring(outsider, () => alex.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_d" }, body: "@sam@elsewhere.dev hi" }));
		expect(mail).toEqual([]);
		await alex.put("/v1/auth/email-preferences", ALL_OFF);
		await hannah.put("/v1/auth/email-preferences", ALL_OFF);
	});

	test("a mail server that throws does not fail a comment, a turn's end or a conflict", async () => {
		await alex.put("/v1/auth/email-preferences", { comments: true, agent_input: true, agent_result: true, conflicts: true });
		const send = t.deps.mailer.send;
		t.deps.mailer.send = async () => {
			throw new Error("SMTP is down");
		};
		try {
			const before = await notes(alex);
			expect((await hannah.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_e" }, body: "@alex still works" })).status).toBe(200);
			await endTurn(alex, { mode: "chat", questions: true });
			await expect(conflict(alex)).resolves.toMatchObject({ path: "notes/plan.md" });
			expect(await notes(alex)).toBe(before + 3);
		} finally {
			t.deps.mailer.send = send;
			await alex.put("/v1/auth/email-preferences", ALL_OFF);
		}
	});

	test("security notices: off keeps the in-app notification and sends no email; on sends one", async () => {
		const devices = t.deps.devices as unknown as { tellAdmins(row: unknown, change: unknown): Promise<void> };
		const runner = { scope: "personal", ownerId: alex.id, orgId: null, name: "studio-mac" };
		const change = { hostname: "laptop", os: "linux", ip: "10.1.1.1" };

		await alex.put("/v1/auth/email-preferences", { security: false });
		const before = await notes(alex);
		expect(await mailDuring(alex, () => devices.tellAdmins(runner, change))).toEqual([]);
		expect(await notes(alex)).toBe(before + 1);

		await alex.put("/v1/auth/email-preferences", { security: true });
		const mail = await mailDuring(alex, () => devices.tellAdmins(runner, change));
		expect(mail).toHaveLength(1);
		expect(mail[0]).toMatchObject({ kind: "security", subject: "Computer studio-mac connected from another machine" });
	});

	test("the unsubscribe link turns one category off without a session; a tampered one changes nothing", async () => {
		await alex.put("/v1/auth/email-preferences", { comments: true, conflicts: true });
		const token = unsubscribeToken(t.deps, alex.id, "comments");
		const call = (q: string) => t.request(`/v1/email/unsubscribe?${q}`, { method: "POST", origin: null, headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });

		// Tampered token, or a valid token for another category or person.
		for (const q of [`u=${alex.id}&c=comments&t=${token.slice(0, -2)}xx`, `u=${alex.id}&c=conflicts&t=${token}`, `u=${hannah.id}&c=comments&t=${token}`]) {
			const res = await call(q);
			expect(res.status).toBe(400);
		}
		expect(await prefs(alex)).toMatchObject({ comments: true, conflicts: true });

		const res = await call(`u=${alex.id}&c=comments&t=${token}`);
		expect(res.status).toBe(200);
		expect(await res.json()).toEqual({ category: "comments" });
		expect(await prefs(alex)).toMatchObject({ comments: false, conflicts: true });
		await alex.put("/v1/auth/email-preferences", ALL_OFF);
	});

	test("someone in a thread who has since left the organization is not emailed about a reply", async () => {
		const kai = await t.signUp("kai@northport.dev", "Kai");
		const invite = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "kai@northport.dev", role: "member" })).json()) as { url: string };
		await kai.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
		await kai.put("/v1/auth/email-preferences", { comments: true });
		const thread = (await (await kai.post(`/v1/workspaces/${wsId}/comments`, { anchor: { kind: "block", blockId: "blk_f" }, body: "Kai's thread" })).json()) as { id: string };
		expect((await mailDuring(kai, () => alex.post(`/v1/comment-threads/${thread.id}/comments`, { body: "First answer" }))).length).toBe(1);
		await t.deps.db.delete(orgMember).where(and(eq(orgMember.orgId, orgId), eq(orgMember.userId, kai.id)));
		expect(await mailDuring(kai, () => alex.post(`/v1/comment-threads/${thread.id}/comments`, { body: "Second answer" }))).toEqual([]);
	});

	test("verification codes and invites ignore preferences; only account holders get the preferences link", async () => {
		const fresh = await t.signUp("lee@northport.dev", "Lee", { verified: false });
		await fresh.put("/v1/auth/email-preferences", ALL_OFF);
		await t.deps.db.update(user).set({ emailSecurityNotices: false }).where(and(eq(user.id, fresh.id)));
		const [code] = await mailDuring(fresh, () => fresh.post("/v1/auth/verify/resend"));
		const digits = code!.text.match(/\b(\d{6})\b/)![1]!;
		expect(code!.kind).toBe("verify");
		expect(code!.html).toContain(`>${digits}</td>`);
		expect(code!.html).toContain("/account/email");

		const stranger = (await alex.post(`/v1/orgs/${orgId}/invites`, { email: "nobody@northport.dev", role: "member" }).then((r) => r.json())) as { url: string };
		const [toStranger] = t.deps.mailer.list("nobody@northport.dev");
		expect(toStranger!.text).toContain(stranger.url);
		expect(toStranger!.html).toContain(`href="${stranger.url}"`);
		expect(toStranger!.html).not.toContain("/account/email");

		const member = await alex.post(`/v1/orgs/${orgId}/invites`, { email: "lee@northport.dev", role: "member" });
		expect(member.status).toBe(200);
		expect(t.deps.mailer.list("lee@northport.dev").at(-1)!.html).toContain("/account/email");
	});
});
