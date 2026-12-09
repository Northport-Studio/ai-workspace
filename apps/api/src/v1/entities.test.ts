/**
 * The entity store: components checked against their schemas, versions, narrowing by `visibleTo`, filters, the
 * adapters for projects, tasks, docs, conversations, monitors and computers, and the core systems (search, links) reacting to the outbox.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { LinksDto, SearchResults, StoredComponent, StoredEntity, StoredEntityList } from "@yard/shared/contract";
import { defineComponent, entityKindOf, forgetComponent, refOfEntityKey, resolveContext } from "@yard/shared/entity";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { container, cronMonitor, eventOutbox, runner, task, workspace } from "../db/schema/index.ts";
import { DocsHost } from "../lib/chat/context-host.ts";
import { createEntity, registerStoreKind } from "../lib/entities/store.ts";
import { deliverOutbox, entityChanged, registerApiSystem } from "../lib/entities/systems.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("entity store", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let viewer: TestUser;
	let stranger: TestUser;
	let wsId: string;
	let base: string;
	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = ((await (await alex.post("/v1/orgs", { name: "Northport" })).json()) as { id: string }).id;
		for (const [email, role] of [["mia@northport.dev", "member"], ["vic@northport.dev", "viewer"]] as const) {
			const created = (await (await alex.post(`/v1/orgs/${orgId}/invites`, { email, role })).json()) as { url: string };
			const person = await t.signUp(email, email === "mia@northport.dev" ? "Mia Chen" : "Vic Viewer");
			await person.post(`/v1/invites/${created.url.split("/invite/")[1]}/accept`, {});
			if (role === "member") mia = person;
			else viewer = person;
		}
		stranger = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: "northport-01", tokenHash: "hash", version: "0.66.0" }).returning();
		const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: "shop", name: "Shop", status: "ready", runnerId: host!.id, createdBy: alex.id }).returning();
		wsId = ws!.id;
		base = `/v1/workspaces/${wsId}/entities`;
	});
	afterAll(() => t.close());

	test("an entity is made with checked components and found by search", async () => {
		const made = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Pricing research" }, Text: { markdown: "Notes on **annual plans**" }, Tags: { tags: ["growth"] } } }));
		expect(made.id).toStartWith("stat:ent_");
		expect(made.components.Title?.data).toEqual({ text: "Pricing research" });
		expect(made.components.Tags?.version).toBe(1);

		const found = await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/entities/search?q=annual`));
		expect(found.results.map((r) => r.ref)).toContain(made.id);

		expect((await alex.post(base, { kind: "stat", components: { Title: { text: "" } } })).status).toBe(400);
		expect((await alex.post(base, { kind: "stat", components: { Nope: {} } })).status).toBe(400);
		expect((await alex.post(base, { kind: "nobody.thing", components: {} })).status).toBe(400);
		// Kinds with a table of their own are made through their own routes.
		expect((await alex.post(base, { kind: "task", components: {} })).status).toBe(400);
		expect((await alex.post(base, { kind: "doc", components: { Title: { text: "Not a doc" } } })).status).toBe(400);
	});

	test("a write names the version it read, so nobody overwrites a change they did not see", async () => {
		const made = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Roadmap" } } }));
		const at = `${base}/${made.id}/components/Status`;
		const first = await json<StoredComponent>(alex.patch(at, { data: { state: "draft" }, version: 0 }));
		expect(first.version).toBe(1);
		expect((await mia.patch(at, { data: { state: "ready" }, version: 0 })).status).toBe(409);
		expect((await json<StoredComponent>(mia.patch(at, { data: { state: "ready" }, version: 1 }))).version).toBe(2);
		expect((await mia.patch(at, { data: { tone: "loud" } })).status).toBe(400);
		expect((await viewer.patch(at, { data: { state: "x" } })).status).toBe(403);
		expect((await stranger.get(`${base}/${made.id}`)).status).toBe(404);

		expect((await alex.delete(at)).status).toBe(200);
		expect((await alex.delete(at)).status).toBe(404);
		expect((await json<StoredEntity>(alex.get(`${base}/${made.id}`))).components.Status).toBeUndefined();
	});

	test("a tag marks things of any kind by ref, even ones that keep their own routes", async () => {
		const refs = [{ kind: "doc", id: "doc:abc", label: "Spec" }, { kind: "file", id: "repo:atlas:README.md", label: "README.md" }];
		const tag = await json<StoredEntity>(alex.post(base, { kind: "tag", components: { Title: { text: "launch" }, Members: { refs } } }));
		expect(tag.id).toStartWith("tag:");
		expect((await json<StoredEntityList>(mia.get(`${base}?kind=tag`))).entities.map((e) => e.id)).toContain(tag.id);
		const at = `${base}/${tag.id}/components/Members`;
		expect((await json<StoredComponent>(mia.patch(at, { data: { refs: refs.slice(1) }, version: 1 }))).version).toBe(2);
		expect((await viewer.post(base, { kind: "tag", components: { Title: { text: "nope" } } })).status).toBe(403);
	});

	test("a folder links things of any kind by ref, without moving them", async () => {
		const doc = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Launch notes" } } }));
		const refs = [{ kind: "stat", id: doc.id, label: "Launch notes" }, { kind: "file", id: "repo:atlas:README.md", label: "README.md" }];
		const folder = await json<StoredEntity>(alex.post(base, { kind: "folder", components: { Title: { text: "Launch" }, Members: { refs } } }));
		expect(folder.id).toStartWith("folder:");
		const listed = await json<StoredEntityList>(mia.get(`${base}?kind=folder`));
		expect(listed.entities.map((e) => e.id)).toContain(folder.id);
		const at = `${base}/${folder.id}/components/Members`;
		const more = [...refs, { kind: "jira.issue", id: "jira.issue:ent_x" }];
		expect((await json<StoredComponent>(mia.patch(at, { data: { refs: more }, version: 1 }))).version).toBe(2);
		expect((await mia.patch(at, { data: { refs: [{ kind: "", id: "x" }] } })).status).toBe(400);
		// The doc itself is where it was.
		expect((await json<StoredEntity>(alex.get(`${base}/${doc.id}`))).components.Title?.data).toEqual({ text: "Launch notes" });
	});

	test("a component narrowed to some people is hidden from everyone else, in reads, filters and search", async () => {
		const made = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Salary bands" } } }));
		await alex.patch(`${base}/${made.id}/components/Tags`, { data: { tags: ["hr"] }, visibleTo: [alex.id] });
		expect((await json<StoredEntity>(alex.get(`${base}/${made.id}`))).components.Tags?.data).toEqual({ tags: ["hr"] });
		expect((await json<StoredEntity>(mia.get(`${base}/${made.id}`))).components.Tags).toBeUndefined();
		const filtered = (as: TestUser) => json<StoredEntityList>(as.get(`${base}?where=Tags.tags:hr`));
		expect((await filtered(alex)).entities.map((e) => e.id)).toEqual([made.id]);
		expect((await filtered(mia)).entities).toEqual([]);

		await alex.patch(`${base}/${made.id}/components/Title`, { data: { text: "Salary bands 2027" }, visibleTo: [alex.id] });
		expect((await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/entities/search?q=Salary`))).results.map((r) => r.ref)).toContain(made.id);
		expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/entities/search?q=Salary`))).results).toEqual([]);
	});

	test("lists filter on kind, components and indexed fields, and include projects and tasks through adapters", async () => {
		const done = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Shipped spec" }, Status: { state: "done" } } }));
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "bulk-select", title: "Bulk select", instructions: "Select many", createdBy: alex.id }).returning();
		const [tsk] = await t.deps.db.insert(task).values({ workspaceId: wsId, number: 1, title: "Write the release notes", status: "done", position: 0, createdBy: alex.id, dueOn: "2026-12-20" }).returning();

		const byStatus = await json<StoredEntityList>(mia.get(`${base}?where=Status.state:done`));
		expect(byStatus.entities.map((e) => e.id).sort()).toEqual([done.id, `task:${tsk!.id}`].sort());

		const projects = await json<StoredEntityList>(mia.get(`${base}?kind=project`));
		expect(projects.entities.map((e) => [e.id, e.source, (e.components.Title?.data as { text: string }).text])).toEqual([[`project:${ctr!.id}`, "container", "Bulk select"]]);
		const one = await json<StoredEntity>(mia.get(`${base}/task:${tsk!.id}`));
		expect(one.components.Due?.data).toEqual({ on: "2026-12-20" });
		// Changed where it lives, not here.
		expect((await alex.patch(`${base}/task:${tsk!.id}/components/Tags`, { data: { tags: ["x"] } })).status).toBe(400);

		const withDue = await json<StoredEntityList>(mia.get(`${base}?has=Due`));
		expect(withDue.entities.map((e) => e.id)).toEqual([`task:${tsk!.id}`]);
		expect((await mia.get(`${base}?where=Text.markdown:x`)).status).toBe(400);

		const page = await json<StoredEntityList>(mia.get(`${base}?limit=2`));
		expect(page.entities).toHaveLength(2);
		expect(page.cursor).not.toBeNull();
		const next = await json<StoredEntityList>(mia.get(`${base}?limit=200&cursor=${encodeURIComponent(page.cursor!)}`));
		expect(next.entities.some((e) => page.entities.some((p) => p.id === e.id))).toBe(false);
	});

	test("references in an entity's Text link to what they name, and deleting it removes links and search", async () => {
		const [tsk] = await t.deps.db.insert(task).values({ workspaceId: wsId, number: 2, title: "Linked task", position: 1, createdBy: alex.id }).returning();
		const made = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Launch checklist" }, Text: { markdown: `See [[task:${tsk!.id}]](T-2)` } } }));
		const links = await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`task:${tsk!.id}`)}`));
		expect(JSON.stringify(links)).toContain(made.id);

		expect((await mia.delete(`${base}/${made.id}`)).status).toBe(200);
		expect((await mia.get(`${base}/${made.id}`)).status).toBe(404);
		expect((await json<SearchResults>(alex.get(`/v1/workspaces/${wsId}/entities/search?q=checklist`))).results).toEqual([]);
		expect(JSON.stringify(await json<LinksDto>(alex.get(`/v1/workspaces/${wsId}/links?ref=${encodeURIComponent(`task:${tsk!.id}`)}`)))).not.toContain(made.id);
	});

	test("a mod's new kind and component work in the store, search and lists with no other code", async () => {
		const undo = registerStoreKind("jira.issue", "jira", { label: "Jira issue", icon: "ticket" });
		const Priority = defineComponent({ type: "jira.Priority", ownerMod: "jira", indexed: ["level"], about: "Jira priority", schema: z.object({ level: z.enum(["low", "high"]), reporter: z.string().optional() }) });
		try {
			expect(entityKindOf("jira.issue")?.label).toBe("Jira issue");
			const made = await json<StoredEntity>(alex.post(base, { kind: "jira.issue", components: { Title: { text: "PAY-12 Refund fails" }, Context: {}, "jira.Priority": { level: "high", reporter: "jo@customer.com" }, PersonalData: { fields: ["jira.Priority.reporter"] } } }));
			// Dragged into a chat, it is a file written from its components, without the personal field.
			const ref = refOfEntityKey(made.id)!;
			expect(ref.kind as string).toBe("jira.issue");
			const host = new DocsHost(() => null, { home: null, rows: { db: t.deps.db, workspaceId: wsId, userId: mia.id } });
			const plan = await resolveContext([ref], host);
			const file = plan.generated.find((g) => g.path.includes("entities/jira.issue/"));
			expect(file?.text).toContain("# PAY-12 Refund fails");
			expect(file?.text).toContain("jira.Priority.level: high");
			expect(file?.text).not.toContain("jo@customer.com");
			expect(file?.text).toContain("1 personal field withheld");
			// Allowed for one chat: that chat's turn reads it, any other chat's still does not.
			expect((await mia.patch(`${base}/${made.id}/components/PersonalData`, { data: { fields: ["jira.Priority.reporter"], allowedIn: [{ chat: "chat-a", fields: ["jira.Priority.reporter"] }] } })).status).toBe(200);
			const inChat = async (chatId: string) => (await resolveContext([ref], new DocsHost(() => null, { home: null, rows: { db: t.deps.db, workspaceId: wsId, userId: mia.id, chatId } }))).generated.find((g) => g.path.includes("entities/jira.issue/"))?.text ?? "";
			expect(await inChat("chat-a")).toContain("jo@customer.com");
			expect(await inChat("chat-b")).not.toContain("jo@customer.com");
			expect(made.ownerMod).toBe("jira");
			expect(made.components.Context?.data).toEqual({ contextual: true, keptAs: ["link"] });
			expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/entities/search?q=Refund`))).results.map((r) => r.ref)).toEqual([made.id]);
			expect((await json<StoredEntityList>(mia.get(`${base}?where=jira.Priority.level:high`))).entities.map((e) => e.id)).toEqual([made.id]);
			expect((await alex.patch(`${base}/${made.id}/components/jira.Priority`, { data: { level: "urgent" } })).status).toBe(400);
		} finally {
			undo();
			forgetComponent(Priority.type);
		}
	});

	test("a chart dropped live follows its data, a dated snapshot stays as it was, and both are in its Used in", async () => {
		const chart = await json<StoredEntity>(alex.post(base, { kind: "chart", components: { Title: { text: "Signups" }, Chart: { chart: "bar", x: "week", y: ["n"], rows: [{ week: "w1", n: 3 }] } } }));
		const live = await json<{ entity: StoredEntity; usedIn: { key: string; as: string; snapshot?: string }[] }>(alex.post(`${base}/${chart.id}/embed`, { place: { key: "doc:launch", label: "Launch" }, as: "live" }));
		expect(live.entity.id).toBe(chart.id);
		const snap = await json<{ entity: StoredEntity; usedIn: { key: string; as: string; snapshot?: string }[] }>(alex.post(`${base}/${chart.id}/embed`, { place: { key: "conversation:c1" }, as: "snapshot" }));
		expect(snap.entity.id).not.toBe(chart.id);
		expect((snap.entity.components.Chart?.data as { snapshotAt?: string }).snapshotAt).toBeString();
		expect(snap.usedIn.map((p) => [p.key, p.as])).toEqual([["doc:launch", "live"], ["conversation:c1", "snapshot"]]);

		// The data changes: the chart (and so every live place) shows it, the snapshot does not.
		expect((await alex.patch(`${base}/${chart.id}/components/Chart`, { data: { chart: "bar", x: "week", y: ["n"], rows: [{ week: "w1", n: 3 }, { week: "w2", n: 9 }] } })).status).toBe(200);
		const now = await json<StoredEntity>(alex.get(`${base}/${chart.id}`));
		expect((now.components.Chart?.data as { rows: unknown[] }).rows).toHaveLength(2);
		const kept = await json<StoredEntity>(alex.get(`${base}/${snap.entity.id}`));
		expect((kept.components.Chart?.data as { rows: unknown[] }).rows).toEqual([{ week: "w1", n: 3 }]);
		expect((now.components.UsedIn?.data as { places: { snapshot?: string }[] }).places[1]!.snapshot).toBe(snap.entity.id);
		// Dropped as context, a chart is a file like any entity's.
		const host = new DocsHost(() => null, { home: null, rows: { db: t.deps.db, workspaceId: wsId, userId: alex.id } });
		expect((await resolveContext([refOfEntityKey(chart.id)!], host)).generated.find((g) => g.path.includes("entities/chart/"))?.text).toContain("# Signups");
	});

	test("a failing system is retried and given up on, without holding up other entities", async () => {
		const stop = registerApiSystem({ id: "test.flaky", reads: ["Tags"], on: ["component.set"], where: "api", run: () => { throw new Error("boom"); } });
		try {
			const made = await json<StoredEntity>(alex.post(base, { kind: "stat", components: { Title: { text: "Flaky" }, Tags: { tags: ["x"] } } }));
			for (let i = 0; i < 6; i++) await deliverOutbox({ db: t.deps.db, broker: t.deps.broker }, { entityIds: [made.id] });
			const rows = await t.deps.db.select().from(eventOutbox);
			const mine = rows.filter((r) => r.entityId === made.id);
			expect(mine.some((r) => r.deadAt && r.attempts === 5 && r.lastError?.includes("test.flaky: boom"))).toBe(true);
			expect(rows.filter((r) => r.entityId !== made.id && !r.deliveredAt && !r.deadAt)).toEqual([]);
		} finally {
			stop();
		}
	});

	test("computers are entities with Capabilities; a person's laptop is theirs alone until they allow it here", async () => {
		const ws = (await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId)))[0]!;
		const caps = { os: "win32", arch: "x64", hostname: "pc", cpus: 8, memBytes: 32 * 2 ** 30, docker: null, gpu: ["NVIDIA RTX 4070"], display: true, driver: "process" as const, posixMode: "off" as const, kvm: null };
		const [pc] = await t.deps.db.insert(runner).values({ orgId: ws.orgId, scope: "org", name: "windows-pc", tokenHash: "hash-pc", version: "0.60.0", capabilities: caps }).returning();
		const [laptop] = await t.deps.db.insert(runner).values({ scope: "personal", ownerId: mia.id, name: "mia-laptop", tokenHash: "hash-laptop", version: "0.60.0" }).returning();

		const windows = await json<StoredEntityList>(alex.get(`${base}?kind=computer&where=Capabilities.os:windows`));
		expect(windows.entities.map((e) => e.id)).toEqual([`computer:${pc!.id}`]);
		expect(windows.entities[0]!.components.Capabilities?.data).toMatchObject({ os: "windows", cpus: 8, memGb: 32, gpu: ["NVIDIA RTX 4070"], docker: false, labels: ["org", "workspaces"] });
		const found = await json<StoredEntityList>(alex.get(`${base}?kind=computer&q=windows`));
		expect(found.entities.map((e) => e.id)).toEqual([`computer:${pc!.id}`]);

		const forAlex = await json<StoredEntityList>(alex.get(`${base}?kind=computer`));
		expect(forAlex.entities.map((e) => e.id)).not.toContain(`computer:${laptop!.id}`);
		const forMia = await json<StoredEntityList>(mia.get(`${base}?kind=computer`));
		expect(forMia.entities.map((e) => e.id)).toContain(`computer:${laptop!.id}`);
		expect(forMia.entities.find((e) => e.id === `computer:${laptop!.id}`)?.components.Status?.data).toMatchObject({ state: "waiting" });
		expect((await alex.get(`${base}/computer:${laptop!.id}`)).status).toBe(404);
	});

	test("docs, conversations and monitors are entities from their own tables, kept in step and found by search", async () => {
		const ws = (await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId)))[0]!;
		// A doc: what the API keeps of it is its search row (written once its writing pauses).
		await entityChanged(t.deps, { workspaceId: wsId, id: "doc:doc_brief", event: "component.set", search: { title: "Onboarding brief", body: "Welcome **aboard**" } });
		const docs = await json<StoredEntityList>(mia.get(`${base}?kind=doc`));
		const doc = docs.entities.find((e) => e.id === "doc:doc_brief")!;
		expect(doc.source).toBe("doc");
		expect(doc.components.Title?.data).toEqual({ text: "Onboarding brief" });
		expect(doc.components.Preview?.data).toEqual({ href: "/docs/doc_brief", inPlace: "doc" });
		expect(doc.components.Context?.data).toMatchObject({ contextual: true });
		// The list leaves the text out; one doc has it.
		expect(doc.components.Text).toBeUndefined();
		expect((await json<StoredEntity>(mia.get(`${base}/doc:doc_brief`))).components.Text?.data).toEqual({ markdown: "Welcome **aboard**" });
		// A store entity of the kind, made before docs had an adapter, is still listed and still the store's.
		const old = await createEntity(t.deps.db, { orgId: ws.orgId, workspaceId: wsId, kind: "doc", components: { Title: { text: "Old store doc" } }, by: alex.id, createdBy: alex.id });
		expect((await json<StoredEntityList>(mia.get(`${base}?kind=doc`))).entities.map((e) => e.id)).toContain(old.id);
		expect((await json<StoredEntity>(mia.get(`${base}/${old.id}`))).components.Title?.data).toEqual({ text: "Old store doc" });
		expect(docs.entities.some((e) => e.id === old.id)).toBe(false);
		expect((await alex.patch(`${base}/doc:doc_brief/components/Tags`, { data: { tags: ["x"] } })).status).toBe(400);
		expect((await alex.delete(`${base}/doc:doc_brief`)).status).toBe(400);

		// A channel: listed and found by its members only.
		const channel = await json<{ id: string }>(alex.post(`/v1/workspaces/${wsId}/conversations`, { kind: "channel", name: "launch-room", members: [mia.id] }));
		const id = `conversation:${channel.id}`;
		const forMia = await json<StoredEntity>(mia.get(`${base}/${id}`));
		expect(forMia.components.Title?.data).toEqual({ text: "launch-room" });
		expect(forMia.components.Chat?.data).toEqual({ conversationId: channel.id });
		expect(forMia.components.Status?.data).toMatchObject({ state: "open", label: "Channel" });
		expect(forMia.components.Title?.visibleTo?.sort()).toEqual([alex.id, mia.id].sort());
		expect((await json<StoredEntityList>(mia.get(`${base}?kind=conversation`))).entities.map((e) => e.id)).toContain(id);
		expect((await json<StoredEntityList>(viewer.get(`${base}?kind=conversation`))).entities.map((e) => e.id)).not.toContain(id);
		expect((await viewer.get(`${base}/${id}`)).status).toBe(404);
		expect((await stranger.get(`${base}/${id}`)).status).toBe(404);
		const search = async (as: TestUser, q: string) => (await json<SearchResults>(as.get(`/v1/workspaces/${wsId}/entities/search?q=${q}`))).results.map((r) => r.ref);
		expect(await search(mia, "launch-room")).toContain(id);
		expect(await search(viewer, "launch-room")).not.toContain(id);
		// Someone added finds it too.
		expect((await alex.post(`/v1/conversations/${channel.id}/members`, { members: [viewer.id] })).status).toBe(200);
		expect(await search(viewer, "launch-room")).toContain(id);
		// A project's chat is open to the workspace and is in its project.
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "chat-home", title: "Chat home", instructions: "", createdBy: alex.id }).returning();
		const projectChat = await json<{ id: string }>(mia.get(`/v1/containers/${ctr!.id}/conversation`));
		const inProject = await json<StoredEntityList>(viewer.get(`${base}?place=project:${ctr!.id}`));
		expect(inProject.entities.map((e) => e.id)).toEqual([`conversation:${projectChat.id}`]);
		expect(inProject.entities[0]!.components.Status?.data).toMatchObject({ label: "Project chat" });

		// Monitors: made, renamed and deleted where they live, and search follows.
		const cron = await t.deps.monitors.cron.create(ws, { name: "Nightly backup", schedule: "0 3 * * *", timezone: "UTC", graceSeconds: 300, maxRuntimeSeconds: null }, alex.id);
		const mid = `monitor:${cron.id}`;
		const monitor = await json<StoredEntity>(mia.get(`${base}/${mid}`));
		expect(monitor.components.Status?.data).toMatchObject({ state: "new", label: "Cron new" });
		expect(monitor.components.Schedule?.data).toEqual({ cron: "0 3 * * *", timezone: "UTC", paused: false });
		expect(monitor.components.Preview?.data).toEqual({ href: `/monitors/cron/${cron.id}`, inPlace: "monitor" });
		expect(monitor.components.Owner?.data).toEqual({ userId: alex.id });
		expect(await search(mia, "backup")).toContain(mid);
		await t.deps.monitors.cron.update(cron, { name: "Nightly snapshot" });
		expect(await search(mia, "backup")).not.toContain(mid);
		expect(await search(mia, "snapshot")).toContain(mid);
		const listed = await json<StoredEntityList>(mia.get(`${base}?kind=monitor&q=snapshot`));
		expect(listed.entities.map((e) => e.id)).toEqual([mid]);
		await t.deps.monitors.cron.remove((await t.deps.db.select().from(cronMonitor).where(eq(cronMonitor.id, cron.id)))[0]!);
		expect(await search(mia, "snapshot")).not.toContain(mid);
		expect((await mia.get(`${base}/${mid}`)).status).toBe(404);
		expect((await json<StoredEntityList>(mia.get(`${base}?kind=monitor`))).entities.map((e) => e.id)).not.toContain(mid);
	});

	test("one entity search: a project renamed and a monitor's status are entity changes, heard by open tabs", async () => {
		const ws = (await t.deps.db.select().from(workspace).where(eq(workspace.id, wsId)))[0]!;
		const heard: { entityId: string; component: string | null }[] = [];
		t.deps.broker.subscribe(`ws:${wsId}`, { send: (text) => {
			const frame = JSON.parse(text) as { name: string; payload: { entityId: string; component: string | null } };
			if (frame.name === "entity.changed") heard.push(frame.payload);
		} });
		const find = async (q: string, kinds?: string) => (await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/entities/search?q=${q}${kinds ? `&kinds=${kinds}` : ""}`))).results.map((r) => r.ref);
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "spring-sale", title: "Spring sale", instructions: "", createdBy: alex.id }).returning();
		const pid = `project:${ctr!.id}`;
		await t.deps.containers.rename(ctr!, "Autumn sale");
		// The project tells its change once it is saved, without holding up the rename.
		for (let i = 0; i < 50 && !heard.some((h) => h.entityId === pid); i++) await Bun.sleep(20);
		expect(heard.map((h) => h.entityId)).toContain(pid);
		expect(await find("autumn", "project")).toEqual([pid]);
		expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/entities/search?q=autumn`))).results.find((r) => r.ref === pid)?.title).toBe("Autumn sale");
		// By its slug too, and only the kinds asked for.
		expect(await find("spring-sale")).toContain(pid);
		expect(await find("autumn", "doc")).toEqual([]);

		const cron = await t.deps.monitors.cron.turnOn(await t.deps.monitors.cron.create(ws, { name: "Hourly import", schedule: "0 * * * *", timezone: "UTC", graceSeconds: 300, maxRuntimeSeconds: null }, alex.id));
		heard.length = 0;
		await t.deps.monitors.cron.recordPing(cron.pingToken, { kind: "fail", sourceIp: null });
		expect(heard).toContainEqual(expect.objectContaining({ entityId: `monitor:${cron.id}`, component: "Status" }));
		expect((await json<StoredEntity>(mia.get(`${base}/monitor:${cron.id}`))).components.Status?.data).toMatchObject({ state: "failed" });
		// The old path answers with the same search.
		expect((await json<SearchResults>(mia.get(`/v1/workspaces/${wsId}/search?q=autumn&kinds=project`))).results.map((r) => r.ref)).toEqual([pid]);
	});

	test("a place lists what was put into it", async () => {
		const chart = await json<StoredEntity>(alex.post(base, { kind: "chart", components: { Title: { text: "Placed" }, Chart: { chart: "bar", x: "w", y: ["n"], rows: [] } } }));
		await alex.post(`${base}/${chart.id}/embed`, { place: { key: "doc:placed" }, as: "live" });
		expect((await json<StoredEntityList>(mia.get(`${base}?place=doc:placed`))).entities.map((e) => e.id)).toEqual([chart.id]);
		expect((await json<StoredEntityList>(mia.get(`${base}?place=doc:elsewhere`))).entities).toEqual([]);
	});

	test("the component types are listed with their schemas", async () => {
		const res = await json<{ types: { type: string; indexed: string[] }[] }>(mia.get("/v1/component-types"));
		expect(res.types.find((x) => x.type === "Status")?.indexed).toEqual(["state"]);
	});
});
