/**
 * A workspace's feedback on the API: tenant isolation of entries, what the hosted form takes from anyone (JSON and
 * the HTML page) and when it refuses, and Yard's in-app feedback connected to a workspace: who may connect it, what
 * arrives, and that an item has one state in the workspace and in the admin inbox.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { feedback, feedbackEntry, user, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let outsider: TestUser;
let wsId: string;
let elsewhereWs: string;

const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;
const formPost = (slug: string, fields: Record<string, string>, ip = "10.0.0.1") => t.request(`/feedback/${slug}`, { method: "POST", origin: "http://api.test", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(), ip } as never);

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const [ws] = await db.insert(workspace).values({ orgId, slug: "product", name: "Product", status: "ready", createdBy: alex.id }).returning();
	wsId = ws!.id;
	outsider = await t.signUp("eve@elsewhere.dev", "Eve Park");
	const otherOrg = (await json<{ id: string }>(await outsider.post("/v1/orgs", { name: "Elsewhere" }))).id;
	const [other] = await db.insert(workspace).values({ orgId: otherOrg, slug: "side", name: "Side", status: "ready", createdBy: outsider.id }).returning();
	elsewhereWs = other!.id;
});
afterAll(() => t.close());

describe("entries", () => {
	test("an entry added through the API is listed, marked and archived; another organization sees none of it", async () => {
		const made = await json<{ id: string; source: string; status: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "bug", title: "Export fails over 10 MB", email: "sam@customer.example", page: "/exports" }));
		expect(made).toMatchObject({ source: "api", status: "new" });

		expect((await outsider.get(`/v1/workspaces/${wsId}/feedback`)).status).toBe(404);
		const hidden = await outsider.patch(`/v1/feedback-entries/${made.id}`, { status: "done" });
		expect(hidden.status).toBe(404);
		expect((await json(hidden)).code).toBe("feedback_not_found");
		expect((await outsider.delete(`/v1/feedback-entries/${made.id}`)).status).toBe(404);

		await alex.patch(`/v1/feedback-entries/${made.id}`, { status: "done", archived: true });
		const inbox = await json<{ entries: unknown[]; inbox: number; archived: number }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(inbox).toMatchObject({ entries: [], inbox: 0, archived: 1 });
		const archived = await json<{ entries: { id: string; status: string; email: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback?archived=true`));
		expect(archived.entries).toMatchObject([{ id: made.id, status: "done", email: "sam@customer.example" }]);
		expect((await alex.delete(`/v1/feedback-entries/${made.id}`)).status).toBe(200);
	});
});

describe("the hosted form", () => {
	test("an unpublished form is the same 404 as none, as JSON and as a page", async () => {
		const form = await json<{ slug: string; published: boolean; publicUrl: string }>(await alex.put(`/v1/workspaces/${wsId}/feedback/form`, {}));
		expect(form).toMatchObject({ slug: "product", published: false, publicUrl: "http://localhost:8787/feedback/product" });
		expect((await t.request("/v1/feedback-forms/product")).status).toBe(404);
		expect((await t.request("/v1/feedback-forms/product", { method: "POST", json: { title: "Hello" } })).status).toBe(404);
		const page = await t.request("/feedback/product");
		expect(page.status).toBe(404);
		expect(await page.text()).toContain("No feedback form here");
		expect((await formPost("product", { title: "Hello" })).status).toBe(404);
	});

	test("a published form takes entries from anyone, and escapes what it shows again", async () => {
		await alex.put(`/v1/workspaces/${wsId}/feedback/form`, { published: true, title: "Tell us <b>anything</b>", email: "required" });
		const page = await t.request("/feedback/product");
		expect(page.status).toBe(200);
		expect(page.headers.get("content-security-policy")).toContain("default-src 'none'");
		expect(await page.text()).toContain("Tell us &lt;b&gt;anything&lt;/b&gt;");

		const sent = await t.request("/v1/feedback-forms/product", { method: "POST", json: { kind: "feature", title: "Dark mode", email: "kim@customer.example" }, ip: "10.0.0.2" } as never);
		expect(sent.status).toBe(200);
		const missing = await t.request("/v1/feedback-forms/product", { method: "POST", json: { title: "No address" }, ip: "10.0.0.2" } as never);
		expect((await json(missing)).code).toBe("email_required");

		const posted = await formPost("product", { kind: "bug", title: "Login loops", body: "It sends me back.", name: "Robin", email: "robin@customer.example" });
		expect(posted.status).toBe(303);
		expect(posted.headers.get("location")).toBe("/feedback/product?sent");
		const back = await formPost("product", { kind: "bug", title: '"><script>x</script>', email: "not-an-address" });
		expect(back.status).toBe(400);
		const html = await back.text();
		expect(html).toContain("That does not look like an email address");
		expect(html).not.toContain("<script>x");
		// The hidden field: answered like a send, nothing kept.
		expect((await formPost("product", { title: "Buy now", website: "https://spam.example", email: "a@b.example" })).status).toBe(303);

		const { entries } = await json<{ entries: { source: string; title: string; name: string | null }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(entries.map((e) => [e.source, e.title, e.name])).toEqual([
			["form", "Login loops", "Robin"],
			["api", "Dark mode", null],
		]);
	});

	test("one address cannot fill the inbox, and a taken or reserved address is refused", async () => {
		const codes: number[] = [];
		for (let i = 0; i < 12; i++) codes.push((await t.request("/v1/feedback-forms/product", { method: "POST", json: { title: `Again ${i}`, email: "a@b.example" }, ip: "10.0.0.9" } as never)).status);
		expect(codes.filter((s) => s === 200)).toHaveLength(10);
		expect(codes.at(-1)).toBe(429);

		expect((await json(await outsider.put(`/v1/workspaces/${elsewhereWs}/feedback/form`, { slug: "product" }))).code).toBe("slug_taken");
		expect((await json(await outsider.put(`/v1/workspaces/${elsewhereWs}/feedback/form`, { slug: "admin" }))).code).toBe("invalid_slug");
	});
});

describe("Yard's in-app feedback, connected to a workspace", () => {
	test("only an instance admin connects it, and only to a workspace they can edit", async () => {
		expect((await alex.put("/v1/admin/feedback/connection", { workspaceId: wsId })).status).toBe(403);
		await t.deps.db.update(user).set({ isAdmin: true }).where(eq(user.id, alex.id));
		expect((await alex.put("/v1/admin/feedback/connection", { workspaceId: elsewhereWs })).status).toBe(404);
		expect((await json(await alex.get("/v1/admin/feedback/connection"))).workspace).toBeNull();
	});

	test("connecting brings the admin inbox along, new feedback arrives, and an item has one state in both places", async () => {
		const { db } = t.deps;
		const before = (await json<{ id: string }>(await outsider.post("/v1/feedback", { kind: "bug", title: "Sent before connecting" }))).id;
		const connected = await json<{ workspace: { id: string }; imported: number }>(await alex.put("/v1/admin/feedback/connection", { workspaceId: wsId }));
		expect(connected).toMatchObject({ workspace: { id: wsId }, imported: 1 });
		expect((await json(await alex.get(`/v1/workspaces/${wsId}/feedback/settings`))).yardConnected).toBe(true);
		expect((await json(await outsider.get(`/v1/workspaces/${elsewhereWs}/feedback/settings`))).yardConnected).toBe(false);

		const after = (await json<{ id: string }>(await outsider.post("/v1/feedback", { kind: "feature", title: "Sent after connecting", context: { path: "/elsewhere/w/side?x=1" } }))).id;
		// Connecting twice does not copy anything twice.
		expect((await json(await alex.put("/v1/admin/feedback/connection", { workspaceId: wsId }))).imported).toBe(0);
		const rows = await db.select().from(feedbackEntry).where(eq(feedbackEntry.source, "yard"));
		expect(rows.map((r) => r.feedbackId).sort()).toEqual([before, after].sort());
		const mirrored = rows.find((r) => r.feedbackId === after)!;
		expect(mirrored).toMatchObject({ workspaceId: wsId, authorName: "Eve Park", authorEmail: "eve@elsewhere.dev", page: "/elsewhere/w/side" });
		// The sender's organization gets no window into the workspace it landed in.
		expect((await outsider.patch(`/v1/feedback-entries/${mirrored.id}`, { status: "done" })).status).toBe(404);

		await alex.patch(`/v1/feedback-entries/${mirrored.id}`, { status: "done", archived: true });
		const [original] = await db.select().from(feedback).where(eq(feedback.id, after));
		expect(original!.status).toBe("done");
		expect(original!.archivedAt).not.toBeNull();
		await alex.patch(`/v1/admin/feedback/${after}`, { status: "seen", archived: false });
		const [entry] = await db.select().from(feedbackEntry).where(eq(feedbackEntry.id, mirrored.id));
		expect(entry).toMatchObject({ status: "seen", archivedAt: null });

		await alex.put("/v1/admin/feedback/connection", { workspaceId: null });
		await outsider.post("/v1/feedback", { kind: "other", title: "Sent after disconnecting" });
		expect(await db.select().from(feedbackEntry).where(eq(feedbackEntry.source, "yard"))).toHaveLength(2);
	});
});
