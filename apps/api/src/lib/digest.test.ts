/**
 * The email digest (O11): with a digest on, optional mail is held and sent as one email per period; security notices
 * still go at once, settled ones are dropped, and nothing is held or sent where mail is not configured.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { notification, user } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { DigestSender } from "./digest.ts";
import { notify, settle } from "./notify.ts";

let t: TestApp;
let mia: TestUser;
let delivers = true;

beforeAll(async () => {
	t = await createTestApp();
	mia = await t.signUp("mia@northport.dev", "Mia Chen");
	await t.deps.db.update(user).set({ emailAgentResult: true, emailDigest: "daily" }).where(eq(user.id, mia.id));
	// The test mailer writes to its outbox only; here it stands for one that delivers.
	Object.defineProperty(t.deps.mailer, "delivers", { get: () => delivers });
});
afterAll(() => t.close());

const tell = (title: string, extra: { subject?: string; email?: "agent_result" | "security" } = {}) => notify(t.deps, { userId: mia.id, workspaceId: null, kind: "done", title, body: "It finished.", href: "/x", email: extra.email ?? "agent_result", subject: extra.subject });
const mail = () => t.deps.mailer.drain().filter((m) => m.to === "mia@northport.dev" && !/code/i.test(m.subject));

describe("the email digest", () => {
	test("holds optional mail and sends it as one email; the next is due a day later", async () => {
		t.deps.mailer.drain();
		const digest = new DigestSender(t.deps);
		await tell("Run one finished");
		await tell("Run two finished", { subject: "run:two" });
		await tell("Run three finished");
		expect(mail()).toHaveLength(0);
		await settle(t.deps, "run:two");

		const now = new Date("2030-01-01T09:00:00Z");
		expect(await digest.sweep(now)).toEqual({ sent: 1, dropped: 1 });
		const [sent, ...more] = mail();
		expect(more).toHaveLength(0);
		expect(sent!.subject).toBe("Your Yard digest: 2 notifications");
		expect(sent!.text).toContain("Run one finished");
		expect(sent!.text).toContain("Run three finished");
		expect(sent!.text).not.toContain("Run two finished");

		await tell("Run four finished");
		expect(await digest.sweep(new Date(now.getTime() + 3600_000))).toEqual({ sent: 0, dropped: 0 });
		expect(mail()).toHaveLength(0);
		expect(await digest.sweep(new Date(now.getTime() + 24 * 3600_000))).toEqual({ sent: 1, dropped: 0 });
		expect(mail()[0]!.subject).toBe("Your Yard digest: 1 notification");
	});

	test("security notices go at once", async () => {
		await tell("New sign-in", { email: "security" });
		expect(mail().map((m) => m.subject)).toEqual(["New sign-in"]);
	});

	test("off where mail is not configured: each email goes as it happens and the sender does nothing", async () => {
		delivers = false;
		await tell("Run five finished");
		expect(mail().map((m) => m.subject)).toEqual(["Run five finished"]);
		const held = await t.deps.db.select().from(notification).where(eq(notification.title, "Run five finished"));
		expect(held[0]!.digestCategory).toBeNull();
		expect(await new DigestSender(t.deps).sweep(new Date("2031-01-01T00:00:00Z"))).toEqual({ sent: 0, dropped: 0 });
		delivers = true;
	});

	test("a digest turned off drops what was held; the Inbox keeps it", async () => {
		await tell("Run six finished");
		await t.deps.db.update(user).set({ emailDigest: "off" }).where(eq(user.id, mia.id));
		expect(await new DigestSender(t.deps).sweep(new Date("2032-01-01T00:00:00Z"))).toEqual({ sent: 0, dropped: 1 });
		expect(mail()).toHaveLength(0);
		expect(await t.deps.db.select().from(notification).where(eq(notification.title, "Run six finished"))).toHaveLength(1);
	});
});
