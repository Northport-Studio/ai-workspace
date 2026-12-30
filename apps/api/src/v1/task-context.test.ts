/**
 * A ticket's description doc and attached context: `core.task.attach|detach` attach only what the person may open,
 * keep one row per thing and are refused to a mod that does not list them under `needs`; `core.task.set { docId }`
 * links the doc once, and the task entity then reads the doc's text.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ModRunResult, StoredEntity, TaskDto } from "@yard/shared/contract";
import { and, eq } from "drizzle-orm";
import { conversation, conversationMember, entityLink, modSource, projectOrgId, repo, searchDocument, workspaceRepo } from "../db/schema/index.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

const FILES = { "mod.json": JSON.stringify({ id: "notes", name: "Notes", version: "1.0.0", needs: ["read: task", "core.task.create"] }) };
type Attached = { items: { ref: string; kind: string; label: string; addedBy: string | null }[] };

describe("a ticket's doc and context", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let base: string;
	let wsId: string;
	let made: TaskDto;
	let orgId: string;
	const json = okJson;
	const approved = async (who: TestUser, action: string, args: Record<string, unknown>, caller = "core") => {
		const issued = await who.post(`${base}/mod-actions/${action}/approvals`, { with: args, caller });
		if (!issued.ok) return issued;
		return who.post(`${base}/mod-actions/${action}/run`, { with: args, approval: ((await issued.json()) as { id: string }).id, caller });
	};
	const attachedRows = () => t.deps.db.select().from(entityLink).where(and(eq(entityLink.fromKey, `task:${made.id}`), eq(entityLink.relation, "attached")));
	const entity = (who: TestUser) => json<StoredEntity>(who.get(`${base}/entities/task:${made.id}`));

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		await t.deps.db.insert(modSource).values({ orgId, modId: "notes", home: "workspace", homeId: wsId, files: FILES, rev: 1 });
		await json(alex.put(`${base}/mods/notes/enabled`, { scope: "workspace", enabled: true }));
		await json(alex.put(`${base}/mods/notes/consent`, { allow: true }));
		made = await json<TaskDto>(mia.post(`${base}/tasks`, { title: "Checkout flow", body: "Old details" }));
		await t.deps.db.insert(searchDocument).values({ workspaceId: wsId, entityKey: "doc:doc_spec", kind: "doc", title: "Checkout spec", body: "The doc's text" });
	});
	afterAll(() => t.close());

	test("attach adds what the person may open, once; the entity lists it with its label", async () => {
		const items = [{ kind: "doc", id: "doc_spec" }, { kind: "url", id: "https://example.com/brief" }];
		const first = await json<ModRunResult>(approved(mia, "core.task.attach", { task: made.ref, items }));
		expect(first.status).toBe("done");
		// A frame holds keys, not refs: the key of what is attached already is the same thing.
		const again = await json<ModRunResult>(approved(mia, "core.task.attach", { task: made.ref, items: ["doc:doc_spec"] }));
		expect((again.result as Attached).items.map((item) => item.ref)).toEqual(["doc:doc_spec", "url:https://example.com/brief"]);
		expect(await attachedRows()).toHaveLength(2);
		const attached = (await entity(mia)).components.Attached?.data as Attached;
		expect(attached.items[0]).toMatchObject({ ref: "doc:doc_spec", kind: "doc", label: "Checkout spec", addedBy: mia.id });
	});

	test("feedback shows with its title and an upload with the name it had, though neither is searched", async () => {
		const other = await json<TaskDto>(mia.post(`${base}/tasks`, { title: "Labels" }));
		const entry = await json<{ id: string }>(mia.post(`${base}/feedback`, { kind: "feature", title: "Tags on many assets" }));
		const out = await json<ModRunResult>(approved(mia, "core.task.attach", { task: other.ref, items: [`feedback:${entry.id}`, "file:uploads/sj69szg7-tags.csv", "file:src/app.ts"] }));
		expect((out.result as Attached).items.map((item) => item.label)).toEqual(["Tags on many assets", "tags.csv", "app.ts"]);
	});

	test("attach refuses a thing the person may not open, and attaches nothing of the batch", async () => {
		const [dm] = await t.deps.db.insert(conversation).values({ orgId: projectOrgId(wsId), workspaceId: wsId, kind: "dm", createdBy: alex.id }).returning();
		await t.deps.db.insert(conversationMember).values({ conversationId: dm!.id, userId: alex.id });
		const refused = await approved(mia, "core.task.attach", { task: made.ref, items: [{ kind: "url", id: "https://example.com/new" }, { kind: "conversation", id: dm!.id }] });
		expect(refused.status).toBe(404);
		expect((await attachedRows()).map((row) => row.toKey)).not.toContain("url:https://example.com/new");
		// Alex is in it, so Alex may attach it; Mia still does not see it listed.
		await json(approved(alex, "core.task.attach", { task: made.ref, items: [{ kind: "conversation", id: dm!.id }] }));
		const seen = (await entity(mia)).components.Attached?.data as Attached;
		expect(seen.items.map((item) => item.ref)).not.toContain(`conversation:${dm!.id}`);
	});

	test("a mod frame without the need is refused attach and detach", async () => {
		expect((await approved(mia, "core.task.attach", { task: made.ref, items: [{ kind: "url", id: "https://example.com/x" }] }, "notes")).status).toBe(403);
		expect((await approved(mia, "core.task.detach", { task: made.ref, ref: "doc:doc_spec" }, "notes")).status).toBe(403);
	});

	test("detach removes one thing; detaching it again says it is not attached", async () => {
		const out = await json<ModRunResult>(approved(mia, "core.task.detach", { task: made.ref, ref: "doc:doc_spec" }));
		expect((out.result as Attached).items.map((item) => item.ref)).toEqual(["url:https://example.com/brief"]);
		expect((await approved(mia, "core.task.detach", { task: made.ref, ref: { kind: "doc", id: "doc_spec" } })).status).toBe(404);
	});

	test("the description doc is linked once, and the entity's Text follows it", async () => {
		const set = await json<ModRunResult>(approved(mia, "core.task.set", { task: made.ref, docId: "doc_spec", repoIds: [] }));
		expect(set.result).toMatchObject({ docId: "doc_spec" });
		expect((await approved(mia, "core.task.set", { task: made.ref, docId: "doc_spec" })).status).toBe(200);
		expect((await approved(mia, "core.task.set", { task: made.ref, docId: "doc_other" })).status).toBe(409);
		const read = await entity(alex);
		expect(read.components.Doc?.data).toEqual({ id: "doc_spec", href: "/docs/doc_spec" });
		expect(read.components.Text?.data).toEqual({ markdown: "The doc's text" });
		expect((await approved(mia, "core.task.set", { task: made.ref, repoIds: ["rpo_elsewhere"] })).status).toBe(400);
	});

	test("the repositories picked show on the entity by name", async () => {
		const [rp] = await t.deps.db.insert(repo).values({ orgId, slug: "hearth", fullName: "northport/hearth", cloneUrl: "https://github.com/northport/hearth.git", defaultBranch: "main" }).returning();
		await t.deps.db.insert(workspaceRepo).values({ workspaceId: wsId, repoId: rp!.id, status: "ready", head: "1111111" });
		expect((await entity(mia)).components.Repos).toBeUndefined();
		await json(approved(mia, "core.task.set", { task: made.ref, repoIds: [rp!.id] }));
		expect((await entity(mia)).components.Repos?.data).toEqual({ items: [{ id: rp!.id, name: "hearth" }] });
	});

	test("Works on it: the workspace's people are listed by name, and a ticket handed to one has them, not an agent", async () => {
		const stranger = await t.signUp("sam@elsewhere.dev", "Sam Other");
		await t.createOrg(stranger, "Elsewhere");
		const people = await json<{ entities: StoredEntity[] }>(alex.get(`${base}/entities?kind=person`));
		expect(people.entities.map((e) => [e.id, (e.components.Title?.data as { text: string }).text]).sort((a, b) => a[1]!.localeCompare(b[1]!))).toEqual([
			[`person:${alex.id}`, "Alex Kim"],
			[`person:${mia.id}`, "Mia Chen"],
		]);
		expect((await json<StoredEntity>(mia.get(`${base}/entities/person:${alex.id}`))).kind).toBe("person");
		expect((await mia.get(`${base}/entities/person:${stranger.id}`)).status).toBe(404);
		// Someone outside the workspace reads no one.
		expect((await stranger.get(`${base}/entities?kind=person`)).ok).toBe(false);

		await json(approved(mia, "core.task.set", { task: made.ref, assigneeId: alex.id, agent: null }));
		const handed = await entity(mia);
		expect(handed.components.Assignee?.data).toEqual({ userIds: [alex.id] });
		expect(handed.components.Agent).toBeUndefined();
	});
});
