/**
 * Opening a page reads the notifications that point at it: only the caller's, only unread ones, matched on the path
 * (query and fragment ignored), and the caller's other tabs hear which.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { notification } from "../db/schema/index.ts";
import { notify } from "../lib/notify.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { pagePath } from "./notifications.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
const heard: { ids: string[]; readAt: string }[] = [];

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	hannah = await t.signUp("hannah@northport.dev", "Hannah Lee");
	t.deps.broker.subscribe(`user:${alex.id}`, {
		send(text) {
			const msg = JSON.parse(text);
			if (msg.name === "notification.read") heard.push(msg.payload);
		},
	});
});
afterAll(() => t.close());

const send = (who: TestUser, title: string, href: string) => notify(t.deps, { userId: who.id, workspaceId: null, kind: "done", title, body: "x", href });
const rows = async (who: TestUser) => Object.fromEntries((await t.deps.db.select().from(notification).where(eq(notification.userId, who.id))).map((r) => [r.title, r.readAt]));

describe("POST /v1/notifications/seen", () => {
	test("reads the caller's unread notifications for that page, whatever their query or fragment", async () => {
		await send(alex, "plain", "/acme/w/site/c/bulk-select");
		await send(alex, "tab", "/acme/w/site/c/bulk-select?tab=changes&comment=cth_1");
		await send(alex, "hash", "/acme/w/site/c/bulk-select#chat");
		await send(alex, "other project", "/acme/w/site/c/bulk-select-2");
		await send(alex, "workspace", "/acme/w/site");
		await send(hannah, "hannah's", "/acme/w/site/c/bulk-select");

		const res = await alex.post("/v1/notifications/seen", { path: "/acme/w/site/c/bulk-select/?tab=chat" });
		expect(res.status).toBe(200);
		const body = (await res.json()) as { ids: string[]; readAt: string };
		expect(body.ids).toHaveLength(3);

		const mine = await rows(alex);
		expect(mine.plain).not.toBeNull();
		expect(mine.tab).not.toBeNull();
		expect(mine.hash).not.toBeNull();
		expect(mine["other project"]).toBeNull();
		expect(mine.workspace).toBeNull();
		expect((await rows(hannah))["hannah's"]).toBeNull();
		expect(heard).toEqual([{ ids: body.ids, readAt: body.readAt }]);
	});

	test("a page with nothing unread changes nothing and tells no one", async () => {
		heard.length = 0;
		const res = await alex.post("/v1/notifications/seen", { path: "/acme/w/site/c/bulk-select" });
		expect(((await res.json()) as { ids: string[] }).ids).toEqual([]);
		expect(heard).toEqual([]);
	});
});

describe("pagePath", () => {
	test("drops the query, the fragment and a trailing slash", () => {
		expect(pagePath("/a/w/b/c/d/?tab=changes#x")).toBe("/a/w/b/c/d");
		expect(pagePath("/a/w/b#top")).toBe("/a/w/b");
		expect(pagePath("/")).toBe("/");
		expect(pagePath("/?x=1")).toBe("/");
	});
});
