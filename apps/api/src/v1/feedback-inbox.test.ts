/**
 * A workspace's feedback on the API: tenant isolation of entries, what the hosted form takes from anyone (JSON and
 * the HTML page) and when it refuses, and Yard's in-app feedback connected to a workspace: who may connect it, what
 * arrives, and that an item has one state in the workspace and in the admin inbox.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { container, feedback, feedbackEntry, task, user } from "../db/schema/index.ts";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";

let t: TestApp;
let alex: TestUser;
let outsider: TestUser;
let wsId: string;
let elsewhereWs: string;

const formPost = (slug: string, fields: Record<string, string>, ip = "10.0.0.1") => t.request(`/feedback/${slug}`, { method: "POST", origin: "http://api.test", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(), ip } as never);
/** Alex adds an entry to the workspace's inbox through the API; its id. */
const add = async (title: string) => (await json<{ id: string }>(alex.post(`/v1/workspaces/${wsId}/feedback`, { title }))).id;

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	wsId = await t.addWorkspace(await t.createOrg(alex, "Northport"), alex, { slug: "product", name: "Product" });
	outsider = await t.signUp("eve@elsewhere.dev", "Eve Park");
	elsewhereWs = await t.addWorkspace(await t.createOrg(outsider, "Elsewhere"), outsider, { slug: "side", name: "Side" });
});
afterAll(() => t.close());

// Another organization reaching a workspace's entries, links, marks or take-backs is authz.test.ts's.
describe("entries", () => {
	test("an entry added through the API is listed, marked and archived", async () => {
		const made = await json<{ id: string; source: string; status: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "bug", title: "Export fails over 10 MB", email: "sam@customer.example", page: "/exports" }));
		expect(made).toMatchObject({ source: "api", status: "new" });

		await alex.patch(`/v1/feedback-entries/${made.id}`, { status: "done", archived: true });
		const inbox = await json<{ entries: unknown[]; inbox: number; archived: number }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(inbox).toMatchObject({ entries: [], inbox: 0, archived: 1 });
		const archived = await json<{ entries: { id: string; status: string; email: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback?archived=true`));
		expect(archived.entries).toMatchObject([{ id: made.id, status: "done", email: "sam@customer.example" }]);
		expect((await alex.delete(`/v1/feedback-entries/${made.id}`)).status).toBe(200);
	});

	test("a project and a prototype are kept on the entry, a new entry becomes seen, and nothing of another workspace is linked", async () => {
		const { db } = t.deps;
		const entry = await json<{ id: string; status: string; made: unknown[] }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "feature", title: "Keep folder structure when exporting" }));
		expect(entry).toMatchObject({ status: "new", made: [] });
		const [project] = await db.insert(container).values({ workspaceId: wsId, slug: "keep-folders", title: "Keep folders", instructions: "", status: "draft", createdBy: alex.id }).returning();
		const [foreign] = await db.insert(container).values({ workspaceId: elsewhereWs, slug: "side-work", title: "Side work", instructions: "", status: "draft", createdBy: outsider.id }).returning();

		expect((await json(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "project", id: foreign!.id }))).code).toBe("container_not_found");
		expect((await json(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "prototype", id: "blk_proto", sheetId: "sht_00000000000000000000000000" }))).code).toBe("sheet_not_found");

		const first = await json<{ status: string; made: { kind: string; title: string; by: { name: string } }[] }>(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "prototype", id: "blk_proto", title: "Folder export" }));
		expect(first).toMatchObject({ status: "seen", made: [{ kind: "prototype", title: "Folder export", sheetId: null, removed: false, by: { name: "Alex Kim" } }] });
		// Done stays done, and the same thing is listed once.
		await alex.patch(`/v1/feedback-entries/${entry.id}`, { status: "done" });
		await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "project", id: project!.id });
		const again = await json<{ status: string; made: { kind: string }[] }>(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "project", id: project!.id }));
		expect(again.status).toBe("done");
		expect(again.made.map((m) => m.kind)).toEqual(["prototype", "project"]);

		// A deleted project stays on the list, as removed.
		await db.delete(container).where(eq(container.id, project!.id));
		const listed = await json<{ entries: { id: string; made: { kind: string; title: string; removed: boolean }[] }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(listed.entries.find((e) => e.id === entry.id)!.made).toMatchObject([{ kind: "prototype", removed: false }, { kind: "project", title: "Keep folders", removed: true }]);
		await alex.delete(`/v1/feedback-entries/${entry.id}`);
	});

	test("a ticket made from an entry is kept on it with its reference, another workspace's task is refused, and a deleted one shows removed", async () => {
		const entry = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "bug", title: "Search misses archived items" }));
		const ticket = await json<{ id: string; ref: string }>(await alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Search misses archived items" }));
		const foreign = await json<{ id: string }>(await outsider.post(`/v1/workspaces/${elsewhereWs}/tasks`, { title: "Not yours" }));

		expect((await json(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "task", id: foreign.id }))).code).toBe("task_not_found");
		const linked = await json<{ status: string; made: { kind: string; title: string; ref: string | null; removed: boolean }[] }>(await alex.post(`/v1/feedback-entries/${entry.id}/links`, { kind: "task", id: ticket.id }));
		expect(linked).toMatchObject({ status: "seen", made: [{ kind: "task", title: "Search misses archived items", ref: ticket.ref, removed: false }] });

		await t.deps.db.delete(task).where(eq(task.id, ticket.id));
		const listed = await json<{ entries: { id: string; made: { kind: string; removed: boolean }[] }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(listed.entries.find((e) => e.id === entry.id)!.made).toMatchObject([{ kind: "task", removed: true }]);
		await alex.delete(`/v1/feedback-entries/${entry.id}`);
	});

	test("entries are entities a sidebar peek lists and a ticket attaches: newest first, archived left out, by status", async () => {
		const older = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "feature", title: "Peek: dark mode" }));
		const newer = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "bug", title: "Peek: export crash", body: "It crashes." }));
		const archived = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/feedback`, { title: "Peek: gone" }));
		await alex.patch(`/v1/feedback-entries/${archived.id}`, { archived: true });
		await alex.patch(`/v1/feedback-entries/${older.id}`, { status: "seen" });
		await outsider.post(`/v1/workspaces/${elsewhereWs}/feedback`, { title: "Peek: not yours" });

		type Listed = { entities: { id: string; components: Record<string, { data: Record<string, unknown> }> }[] };
		const all = await json<Listed>(await alex.get(`/v1/workspaces/${wsId}/entities?kind=feedback`));
		const peeked = all.entities.filter((e) => String(e.components.Title?.data.text).startsWith("Peek:"));
		expect(peeked.map((e) => e.id)).toEqual([`feedback:${newer.id}`, `feedback:${older.id}`]);
		expect(peeked[0]!.components).toMatchObject({ Title: { data: { text: "Peek: export crash" } }, Text: { data: { markdown: "It crashes." } }, Status: { data: { state: "new", label: "New" } }, Tags: { data: { tags: ["bug"] } }, Preview: { data: { href: `/feedback?entry=${newer.id}` } } });
		const fresh = await json<Listed>(await alex.get(`/v1/workspaces/${wsId}/entities?kind=feedback&where=${encodeURIComponent("Status.state:new")}`));
		expect(fresh.entities.map((e) => e.id)).toContain(`feedback:${newer.id}`);
		expect(fresh.entities.map((e) => e.id)).not.toContain(`feedback:${older.id}`);

		const ticket = await json<{ id: string }>(await alex.post(`/v1/workspaces/${wsId}/tasks`, { title: "Fix the export crash" }));
		expect((await alex.post(`/v1/workspaces/${wsId}/links`, { to: `task:${ticket.id}`, thing: `feedback:${newer.id}` })).status).toBe(200);
		for (const id of [older.id, newer.id, archived.id]) await alex.delete(`/v1/feedback-entries/${id}`);
	});
});

describe("several entries at once, and who marked them", () => {
	test("a selection is marked and archived together, each records who marked it, and another workspace's ids are left out", async () => {
		const ids = [await add("Dark mode"), await add("Faster search"), await add("CSV import")];
		const foreign = (await json<{ id: string }>(await outsider.post(`/v1/workspaces/${elsewhereWs}/feedback`, { title: "Not yours" }))).id;

		expect((await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids })).status).toBe(400);

		const seen = await json<{ entries: { id: string; status: string; statusBy: { name: string; project: unknown } | null; statusAt: string | null }[] }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids: [...ids, foreign], status: "seen" }));
		expect(seen.entries.map((e) => e.id)).toEqual(ids);
		for (const e of seen.entries) expect(e).toMatchObject({ status: "seen", statusBy: { name: "Alex Kim", project: null } });
		expect(seen.entries[0]!.statusAt).not.toBeNull();
		const [still] = await t.deps.db.select().from(feedbackEntry).where(eq(feedbackEntry.id, foreign));
		expect(still).toMatchObject({ status: "new", statusById: null });

		const archived = await json<{ entries: { archivedAt: string | null; status: string }[] }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids: ids.slice(0, 2), archived: true }));
		expect(archived.entries.every((e) => e.archivedAt !== null && e.status === "seen")).toBe(true);
		const inbox = await json<{ entries: { id: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(inbox.entries.map((e) => e.id)).toContain(ids[2]!);
		expect(inbox.entries.map((e) => e.id)).not.toContain(ids[0]!);

		// Back to new: nobody has looked at it, as far as the inbox is concerned, but who put it back is kept.
		const fresh = await json<{ entries: { status: string; statusBy: { name: string } | null }[] }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids: [ids[2]], status: "new" }));
		expect(fresh.entries[0]).toMatchObject({ status: "new", statusBy: { name: "Alex Kim" } });
		for (const id of [...ids, foreign]) await t.deps.db.delete(feedbackEntry).where(eq(feedbackEntry.id, id));
	});

	test("a bulk mark or archive is taken back with the token it answered: who marked each entry comes back, and a later change stays", async () => {
		const { db } = t.deps;
		const single = await add("One at a time");
		const marked = await json<{ status: string; takeBack: string | null }>(await alex.patch(`/v1/feedback-entries/${single}`, { status: "done" }));
		// Read the token before asserting on it: Bun's toMatchObject can leave the asymmetric matcher in its place.
		const singleToken = marked.takeBack;
		expect(marked.status).toBe("done");
		expect(typeof singleToken).toBe("string");
		expect((await json<{ takeBack: string | null }>(await alex.patch(`/v1/feedback-entries/${single}`, { status: "done" }))).takeBack).toBeNull();
		expect(await json(await alex.post(`/v1/workspaces/${wsId}/feedback/take-back`, { token: singleToken }))).toMatchObject({ entries: [{ id: single, status: "new" }] });
		const ids = [await add("Keyboard shortcuts"), await add("Bulk export"), await add("Saved filters")];
		// One was marked seen earlier, by someone else, a while ago.
		const earlier = new Date("2026-01-02T03:04:05.678Z");
		await db.update(feedbackEntry).set({ status: "seen", statusById: null, statusByName: "Sam Lee", statusAt: earlier }).where(eq(feedbackEntry.id, ids[0]!));

		const done = await json<{ takeBack: string | null }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids, status: "done" }));
		expect(done.takeBack).toBeString();
		// Meanwhile one of them is marked again: that later change is not undone.
		await alex.patch(`/v1/feedback-entries/${ids[2]}`, { status: "in_progress" });

		// Only the person who made the change, in its workspace, and only a token the API signed.
		const evesWs = await outsider.post(`/v1/workspaces/${elsewhereWs}/feedback/take-back`, { token: done.takeBack });
		expect(await json(evesWs)).toMatchObject({ code: "take_back_invalid" });
		const forged = `${done.takeBack!.split(".")[0]}.${"A".repeat(43)}`;
		expect((await alex.post(`/v1/workspaces/${wsId}/feedback/take-back`, { token: forged })).status).toBe(400);

		const back = await json<{ entries: { id: string; status: string; statusBy: { name: string } | null; statusAt: string | null }[] }>(await alex.post(`/v1/workspaces/${wsId}/feedback/take-back`, { token: done.takeBack }));
		expect(back.entries.map((e) => [e.id, e.status])).toEqual([
			[ids[0]!, "seen"],
			[ids[1]!, "new"],
			[ids[2]!, "in_progress"],
		]);
		expect(back.entries[0]).toMatchObject({ statusBy: { name: "Sam Lee" }, statusAt: earlier.toISOString() });
		expect(back.entries[1]).toMatchObject({ statusBy: null, statusAt: null });

		// Archiving a selection, and taking it back, twice: the second time changes nothing.
		const archived = await json<{ takeBack: string }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids: ids.slice(0, 2), archived: true }));
		expect((await json<{ entries: unknown[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback?archived=true`))).entries).toHaveLength(2);
		await alex.post(`/v1/workspaces/${wsId}/feedback/take-back`, { token: archived.takeBack });
		await alex.post(`/v1/workspaces/${wsId}/feedback/take-back`, { token: archived.takeBack });
		const inbox = await json<{ entries: { id: string; status: string }[]; archived: number }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(inbox.archived).toBe(0);
		expect(inbox.entries.filter((e) => ids.includes(e.id)).map((e) => e.status)).toEqual(expect.arrayContaining(["seen", "new", "in_progress"]));

		// A change that changed nothing has nothing to take back.
		expect((await json<{ takeBack: string | null }>(await alex.patch(`/v1/workspaces/${wsId}/feedback`, { ids: [ids[1]], status: "new" }))).takeBack).toBeNull();
		for (const id of [single, ...ids]) await db.delete(feedbackEntry).where(eq(feedbackEntry.id, id));
	});

	test("an entry a started project was made from is in progress, by that project; one that waits to start stays seen", async () => {
		const { db } = t.deps;
		const { markStartedFrom } = await import("../lib/feedback-inbox.ts");
		const waiting = await add("Saved filters");
		const started = await add("Pinned tabs");
		const [later] = await db.insert(container).values({ workspaceId: wsId, slug: "saved-filters", title: "Saved filters", instructions: "", status: "draft", unstarted: true, createdBy: alex.id }).returning();
		const [now] = await db.insert(container).values({ workspaceId: wsId, slug: "pinned-tabs", title: "Pinned tabs", instructions: "", status: "creating", createdBy: alex.id }).returning();

		// Linked while it is set up: seen, until its worktrees are there and it starts.
		expect((await json<{ status: string }>(await alex.post(`/v1/feedback-entries/${waiting}/links`, { kind: "project", id: later!.id }))).status).toBe("seen");
		expect((await json<{ status: string }>(await alex.post(`/v1/feedback-entries/${started}/links`, { kind: "project", id: now!.id }))).status).toBe("seen");
		await markStartedFrom(t.deps, now!, { id: alex.id, name: "Alex Kim" });
		const list = await json<{ entries: { id: string; status: string; statusBy: { name: string; project: { id: string; title: string } | null } | null }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		expect(list.entries.find((e) => e.id === started)).toMatchObject({ status: "in_progress", statusBy: { name: "Alex Kim", project: { id: now!.id, title: "Pinned tabs" } } });
		expect(list.entries.find((e) => e.id === waiting)!.status).toBe("seen");

		// Linked once it was started already: in progress right away.
		const late = await add("Pinned tabs, again");
		await db.update(container).set({ status: "ready" }).where(eq(container.id, now!.id));
		expect((await json<{ status: string; statusBy: { project: { id: string } | null } }>(await alex.post(`/v1/feedback-entries/${late}/links`, { kind: "project", id: now!.id })))).toMatchObject({ status: "in_progress", statusBy: { project: { id: now!.id } } });
		for (const id of [waiting, started, late]) await db.delete(feedbackEntry).where(eq(feedbackEntry.id, id));
		await db.delete(container).where(eq(container.id, later!.id));
		await db.delete(container).where(eq(container.id, now!.id));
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

		// One address cannot fill the inbox, and a taken or reserved address is refused.
		const codes: number[] = [];
		for (let i = 0; i < 12; i++) codes.push((await t.request("/v1/feedback-forms/product", { method: "POST", json: { title: `Again ${i}`, email: "a@b.example" }, ip: "10.0.0.9" } as never)).status);
		expect(codes.filter((s) => s === 200)).toHaveLength(10);
		expect(codes.at(-1)).toBe(429);

		expect((await json(await outsider.put(`/v1/workspaces/${elsewhereWs}/feedback/form`, { slug: "product" }))).code).toBe("slug_taken");
		expect((await json(await outsider.put(`/v1/workspaces/${elsewhereWs}/feedback/form`, { slug: "admin" }))).code).toBe("invalid_slug");
	});
});

describe("Yard's in-app feedback, connected to a workspace", () => {
	// Only an instance admin connects it: authz.test.ts.
	test("connecting only to a workspace they can edit brings the admin inbox along, new feedback arrives, and an item has one state in both places", async () => {
		const { db } = t.deps;
		await db.update(user).set({ isAdmin: true }).where(eq(user.id, alex.id));
		expect((await alex.put("/v1/admin/feedback/connection", { workspaceId: elsewhereWs })).status).toBe(404);
		expect((await json(await alex.get("/v1/admin/feedback/connection"))).workspace).toBeNull();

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

		// What is made from the entry in the workspace is listed on it there and, read only, in the admin inbox.
		const [project] = await db.insert(container).values({ workspaceId: wsId, slug: "after-connecting", title: "Sent after connecting", instructions: "", status: "draft", createdBy: alex.id }).returning();
		const linked = await json<{ made: { kind: string; id: string; slug: string; removed: boolean }[] }>(await alex.post(`/v1/feedback-entries/${mirrored.id}/links`, { kind: "project", id: project!.id }));
		expect(linked.made).toMatchObject([{ kind: "project", id: project!.id, slug: "after-connecting", removed: false }]);
		const inAdmin = await json<{ feedback: { id: string; entry: { id: string; made: { id: string }[] } | null }[] }>(await alex.get("/v1/admin/feedback"));
		expect(inAdmin.feedback.find((f) => f.id === after)!.entry).toMatchObject({ id: mirrored.id, made: [{ id: project!.id }] });
		expect(inAdmin.feedback.find((f) => f.id === before)!.entry!.made).toEqual([]);

		await alex.put("/v1/admin/feedback/connection", { workspaceId: null });
		expect((await json<{ feedback: { entry: unknown }[] }>(await alex.get("/v1/admin/feedback"))).feedback.every((f) => f.entry === null)).toBe(true);
		await outsider.post("/v1/feedback", { kind: "other", title: "Sent after disconnecting" });
		expect(await db.select().from(feedbackEntry).where(eq(feedbackEntry.source, "yard"))).toHaveLength(2);
	});
});

describe("a feedback item without a title", () => {
	test("details alone are taken from the API, the hosted form and the Feedback button; neither is refused", async () => {
		const untitled = await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "feature", body: "Let me pick a branch when I create a project." });
		expect(untitled.status).toBe(200);
		expect(await json(untitled)).toMatchObject({ title: "", body: "Let me pick a branch when I create a project." });
		const empty = await alex.post(`/v1/workspaces/${wsId}/feedback`, { kind: "feature", title: "  ", body: "" });
		expect(empty.status).toBe(400);
		expect((await json(empty)).code).toBe("feedback_empty");

		const inApp = await alex.post("/v1/feedback", { kind: "bug", body: "The zoom jumps with a mouse wheel." });
		expect(inApp.status).toBe(200);
		// Out of the admin inbox again, which the tests below count.
		await t.deps.db.delete(feedback).where(eq(feedback.id, (await json<{ id: string }>(inApp)).id));
		expect((await json(await alex.post("/v1/feedback", { kind: "bug" }))).code).toBe("feedback_empty");

		await alex.put(`/v1/workspaces/${wsId}/feedback/form`, { published: true, title: "Untitled test", email: "off" });
		expect((await formPost("product", { kind: "other", body: "Only details here." }, "10.0.0.30")).status).toBe(303);
		const refused = await formPost("product", { kind: "other", title: "", body: "" }, "10.0.0.30");
		expect(refused.status).toBe(400);
		expect(await refused.text()).toContain("Write what your feedback is about");
		const page = await (await t.request("/feedback/product")).text();
		expect(page).not.toMatch(/id="title"[^>]*required/);

		const { entries } = await json<{ entries: { id: string; title: string; body: string }[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`));
		for (const entry of entries.filter((e) => !e.title)) await alex.delete(`/v1/feedback-entries/${entry.id}`);
		await alex.put(`/v1/workspaces/${wsId}/feedback/form`, { published: false });
	});
});
