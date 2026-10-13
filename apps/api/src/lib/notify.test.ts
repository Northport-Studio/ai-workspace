/**
 * Settling notifications: a notification about a subject is marked read and settled once that thing no longer needs
 * anyone, each person hears it once, and a newer one about the same subject replaces the older.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { notification } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { notify, settle, subjects } from "./notify.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
const heard: { channel: string; name: string; payload: { ids: string[]; settledAt: string } }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	for (const who of [alex, hannah]) {
		const channel = `user:${who.id}`;
		t.deps.broker.subscribe(channel, {
			send(text) {
				const msg = JSON.parse(text);
				if (msg.name === "notification.settled") heard.push({ channel, name: msg.name, payload: msg.payload });
			},
		});
	}
});
afterAll(() => t.close());

const rows = (who: TestUser) => t.deps.db.select().from(notification).where(eq(notification.userId, who.id));
const send = (who: TestUser, subject?: string, title = "“Bulk select” needs your input") => notify(t.deps, { userId: who.id, workspaceId: null, kind: "needs_input", title, body: "x", href: "/x", subject });

describe("settle", () => {
	test("settles only that subject's unsettled rows, marks them read and tells each person once", async () => {
		const subject = subjects.conflict("cfl_1");
		await send(alex, subject);
		await send(hannah, subject);
		await send(alex, subjects.conflict("cfl_other"));
		await send(alex);
		heard.length = 0;

		await settle(t.deps, subject);

		const mine = await rows(alex);
		const settled = mine.filter((r) => r.settledAt);
		expect(settled.map((r) => r.subject)).toEqual([subject]);
		expect(settled[0]!.readAt).not.toBeNull();
		expect(mine.filter((r) => !r.settledAt).every((r) => !r.readAt)).toBe(true);
		expect((await rows(hannah)).every((r) => r.settledAt && r.readAt)).toBe(true);
		expect(heard.map((h) => h.channel).sort()).toEqual([`user:${alex.id}`, `user:${hannah.id}`].sort());
		expect(heard.find((h) => h.channel === `user:${alex.id}`)!.payload.ids).toEqual([settled[0]!.id]);

		// Settled once: settling again changes nothing and says nothing.
		heard.length = 0;
		await settle(t.deps, subject);
		expect(heard).toEqual([]);
	});

	test("keeps a read time the person already set", async () => {
		const subject = subjects.domain("dom_read");
		await send(alex, subject);
		const [row] = (await rows(alex)).filter((r) => r.subject === subject);
		const readAt = new Date("2026-01-01T00:00:00Z");
		await t.deps.db.update(notification).set({ readAt }).where(eq(notification.id, row!.id));
		await settle(t.deps, subject);
		const [after] = (await rows(alex)).filter((r) => r.subject === subject);
		expect(after!.readAt?.toISOString()).toBe(readAt.toISOString());
		expect(after!.settledAt).not.toBeNull();
	});

	test("with a userId, leaves other people's rows alone", async () => {
		const subject = subjects.thread("cth_1");
		await send(alex, subject);
		await send(hannah, subject);
		await settle(t.deps, subject, { userId: alex.id });
		expect((await rows(alex)).find((r) => r.subject === subject)!.settledAt).not.toBeNull();
		expect((await rows(hannah)).find((r) => r.subject === subject)!.settledAt).toBeNull();
	});

	test("a newer notification about the same subject replaces the older one", async () => {
		const subject = subjects.containerInput("ctr_1");
		await send(alex, subject, "first");
		await send(alex, subject, "second");
		const about = (await rows(alex)).filter((r) => r.subject === subject);
		expect(about.find((r) => r.title === "first")!.settledAt).not.toBeNull();
		expect(about.find((r) => r.title === "second")!.settledAt).toBeNull();
		const res = await alex.get("/v1/notifications");
		const list = (await res.json()) as { notifications: { title: string; settledAt: string | null }[] };
		expect(list.notifications.find((n) => n.title === "first")!.settledAt).not.toBeNull();
	});

	test("never throws into the caller", async () => {
		const db = t.deps.db;
		const broken = { ...t.deps, db: { update: () => { throw new Error("db down"); } } as unknown as typeof db };
		await expect(settle(broken, subjects.conflict("x"))).resolves.toBeUndefined();
	});
});
