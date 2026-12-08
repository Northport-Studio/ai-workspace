/**
 * A closed project's follow-ups in its workspace's feedback (docs/public/features/feedback-inbox.md → Follow-ups):
 * closing adds one entry per follow-up of its report, naming the project; closing again or "Add to Feedback" adds
 * nothing more; the entries are worked through like any other; and they still name the project once it is deleted.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { eq } from "drizzle-orm";
import { container, feedbackEntry, runner, workspace, workspaceMember } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

let t: TestApp;
let alex: TestUser;
let sam: TestUser;
let wsId: string;

const json = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;

const REPORT = `# Export over 10 MB

## Summary
Exports of any size work now.

## Follow-ups
- **Resume a broken upload**: an upload cut off half way starts again from zero (\`apps/web/src/lib/upload.ts\`).
- **Progress in the tab title**: show the percentage while an export runs.
`;

type Entry = { id: string; source: string; kind: string; title: string; body: string; name: string | null; status: string; from: { id: string | null; slug: string | null; title: string; removed: boolean } | null };

async function project(slug: string, title: string, report: string | null) {
	const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug, title, instructions: "", status: "ready", report, reportAt: report ? new Date() : null, createdBy: alex.id }).returning();
	return row!;
}
const followUps = async () => (await json<{ entries: Entry[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback`))).entries.filter((e) => e.source === "project");

beforeAll(async () => {
	t = await createTestApp();
	const { db } = t.deps;
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await json<{ id: string }>(await alex.post("/v1/orgs", { name: "Northport" }))).id;
	const invite = await json<{ url: string }>(await alex.post(`/v1/orgs/${orgId}/invites`, { email: "sam@northport.dev", role: "member" }));
	sam = await t.signUp("sam@northport.dev", "Sam Lee");
	await sam.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`, {});
	const [r] = await db.insert(runner).values({ scope: "org", orgId, name: "box-01", tokenHash: "h-box-01", version: "0.66.0", capabilities: caps }).returning();
	const [ws] = await db.insert(workspace).values({ orgId, slug: "product", name: "Product", status: "ready", runnerId: r!.id, createdBy: alex.id }).returning();
	wsId = ws!.id;
	// Sam only views this workspace.
	await db.insert(workspaceMember).values({ workspaceId: wsId, userId: sam.id, role: "viewer" });

	// The runner: closing and reopening succeed.
	const { links } = t.deps;
	links.isOnline = () => true;
	links.version = () => "0.66.0";
	links.capabilities = () => caps;
	links.call = (async (_runner: string, method: string) => {
		if (method === "container.close" || method === "container.reopen") return { ok: true };
		throw new Error(`the stand-in runner has no ${method}`);
	}) as typeof links.call;
});
afterAll(() => t.close());

describe("closing a project", () => {
	test("adds one entry per follow-up, naming the project, and the report links to them", async () => {
		const row = await project("export-10mb", "Export over 10 MB", REPORT);
		expect((await alex.post(`/v1/containers/${row.id}/close?force=true`)).status).toBe(200);
		const entries = await followUps();
		expect(entries.map((e) => [e.title, e.kind, e.status, e.name])).toEqual([
			["Progress in the tab title", "feature", "new", "Alex Kim"],
			["Resume a broken upload", "feature", "new", "Alex Kim"],
		]);
		expect(entries.find((e) => e.title === "Resume a broken upload")!.body).toContain("apps/web/src/lib/upload.ts");
		for (const e of entries) expect(e.from).toEqual({ id: row.id, slug: "export-10mb", title: "Export over 10 MB", removed: false });

		const report = await json<{ followUps: { title: string; entryId: string }[] }>(await alex.get(`/v1/containers/${row.id}/report`));
		expect(report.followUps.map((f) => f.title).sort()).toEqual(["Progress in the tab title", "Resume a broken upload"]);
		expect(new Set(report.followUps.map((f) => f.entryId))).toEqual(new Set(entries.map((e) => e.id)));
	});

	test("a report without follow-ups, or no report, adds nothing", async () => {
		const before = (await followUps()).length;
		const plain = await project("plain", "Plain", "# Plain\n\n## Summary\nDone.");
		const none = await project("none", "None", null);
		for (const row of [plain, none]) expect((await alex.post(`/v1/containers/${row.id}/close?force=true`)).status).toBe(200);
		expect((await followUps()).length).toBe(before);
	});

	test("a failure to add them is logged and the project still closes", async () => {
		const row = await project("broken", "Broken", REPORT);
		const insert = t.deps.db.insert;
		(t.deps.db as { insert: unknown }).insert = ((table: unknown) => {
			if (table === feedbackEntry) throw new Error("feedback is down");
			return insert.call(t.deps.db, table as never);
		}) as never;
		try {
			expect((await alex.post(`/v1/containers/${row.id}/close?force=true`)).status).toBe(200);
		} finally {
			(t.deps.db as { insert: unknown }).insert = insert;
		}
		const [closed] = await t.deps.db.select().from(container).where(eq(container.id, row.id));
		expect(closed!.closedAt).not.toBeNull();
		expect((await followUps()).filter((e) => e.from?.id === row.id)).toEqual([]);
	});

	test("reopening and closing again adds no duplicates; Add to Feedback adds nothing more either", async () => {
		const row = await project("twice", "Twice", REPORT);
		await alex.post(`/v1/containers/${row.id}/close?force=true`);
		expect((await alex.post(`/v1/containers/${row.id}/reopen`)).status).toBe(200);
		await alex.post(`/v1/containers/${row.id}/close?force=true`);
		const added = await json<{ entries: { title: string; entryId: string }[] }>(await alex.post(`/v1/containers/${row.id}/follow-ups/feedback`));
		expect(added.entries).toHaveLength(2);
		expect((await followUps()).filter((e) => e.from?.id === row.id)).toHaveLength(2);
	});
});

describe("Add to Feedback", () => {
	test("adds a project's follow-ups once, for editors only", async () => {
		// Closed before follow-ups went to feedback: nothing was added when it closed.
		const [row] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "older", title: "Older work", instructions: "", status: "ready", report: REPORT, reportAt: new Date(), closedAt: new Date(), createdBy: alex.id }).returning();
		expect((await json<{ followUps: unknown[] }>(await alex.get(`/v1/containers/${row!.id}/report`))).followUps).toEqual([]);

		expect((await sam.get(`/v1/containers/${row!.id}/report`)).status).toBe(200);
		expect((await sam.post(`/v1/containers/${row!.id}/follow-ups/feedback`)).status).toBe(403);

		const first = await json<{ entries: { entryId: string }[] }>(await alex.post(`/v1/containers/${row!.id}/follow-ups/feedback`));
		const again = await json<{ entries: { entryId: string }[] }>(await alex.post(`/v1/containers/${row!.id}/follow-ups/feedback`));
		expect(first.entries).toHaveLength(2);
		expect(again.entries).toEqual(first.entries);
		// Viewers read them like any entry.
		const seen = (await json<{ entries: Entry[] }>(await sam.get(`/v1/workspaces/${wsId}/feedback`))).entries.filter((e) => e.from?.id === row!.id);
		expect(seen).toHaveLength(2);
	});
});

describe("a follow-up entry", () => {
	test("is marked, archived, unarchived, made into a project and deleted like any other entry", async () => {
		const [entry] = (await followUps()).filter((e) => e.from?.slug === "export-10mb");
		expect((await json<Entry>(await alex.patch(`/v1/feedback-entries/${entry!.id}`, { status: "seen" }))).status).toBe("seen");
		await alex.patch(`/v1/feedback-entries/${entry!.id}`, { archived: true });
		expect((await json<{ entries: Entry[] }>(await alex.get(`/v1/workspaces/${wsId}/feedback?archived=true`))).entries.map((e) => e.id)).toContain(entry!.id);
		await alex.patch(`/v1/feedback-entries/${entry!.id}`, { archived: false });
		const made = await project("resume-upload", "Resume a broken upload", null);
		const linked = await json<{ made: { id: string }[]; from: Entry["from"] }>(await alex.post(`/v1/feedback-entries/${entry!.id}/links`, { kind: "project", id: made.id }));
		expect(linked.made.map((m) => m.id)).toEqual([made.id]);
		expect(linked.from?.slug).toBe("export-10mb");
		expect((await alex.delete(`/v1/feedback-entries/${entry!.id}`)).status).toBe(200);
	});

	test("still names the project once it is deleted, marked removed", async () => {
		const row = await project("gone", "Gone soon", REPORT);
		await alex.post(`/v1/containers/${row.id}/close?force=true`);
		await t.deps.db.delete(container).where(eq(container.id, row.id));
		const entries = (await followUps()).filter((e) => e.from?.title === "Gone soon");
		expect(entries).toHaveLength(2);
		for (const e of entries) expect(e.from).toEqual({ id: null, slug: null, title: "Gone soon", removed: true });
	});
});
