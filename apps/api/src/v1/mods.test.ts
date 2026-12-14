/**
 * Mods, step 1: By Yard mods on by default, actions run as steps and recorded, on or off per me / project /
 * workspace / org (data stays), new mods and changes only through drafts, history restore, copies of By Yard mods,
 * and the per-member key–value cache.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ActiveMod, ModDetail, ModDraftDto, ModKvList, ModRunList, ModRunResult, ModSummary, SearchResults, StoredEntityList } from "@yard/shared/contract";
import { entityKindOf, refOfEntityKey, resolveContext } from "@yard/shared/entity";
import { eq } from "drizzle-orm";
import { container, modInstall, workspace } from "../db/schema/index.ts";
import { loadEnv } from "../env.ts";
import { seedWorkspaceMods } from "../lib/mods/catalog.ts";
import { DocsHost } from "../lib/chat/context-host.ts";
import { createTestApp, okJson, type TestApp, type TestUser } from "../testing/harness.ts";

describe("mods", () => {
	let t: TestApp;
	let alex: TestUser;
	let mia: TestUser;
	let vic: TestUser;
	let wsId: string;
	let projectId: string;
	let base: string;
	const json = okJson;
	/** `approved: true` here stands for the person's yes: an approval asked for with the same inputs, then sent. */
	const run = async (who: TestUser, action: string, body: Record<string, unknown>) => {
		const { approved, ...rest } = body;
		if (!approved) return who.post(`${base}/mod-actions/${action}/run`, rest);
		const asked = await who.post(`${base}/mod-actions/${action}/approvals`, { with: rest.with, project: rest.project });
		if (asked.status !== 200) return asked;
		return who.post(`${base}/mod-actions/${action}/run`, { ...rest, approval: ((await asked.json()) as { id: string }).id });
	};
	const active = async (who: TestUser, project?: string) => (await json<{ mods: ActiveMod[] }>(who.get(`${base}/active-mods${project ? `?project=${project}` : ""}`))).mods;
	// A viewer turning a mod on or off for the workspace, or deciding on a draft, is authz.test.ts's.

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		const orgId = await t.createOrg(alex, "Northport");
		mia = await t.addMember(alex, orgId, "mia@northport.dev", "Mia Chen");
		vic = await t.addMember(alex, orgId, "vic@northport.dev", "Vic Viewer", "viewer");
		wsId = await t.addWorkspace(orgId, alex, { slug: "shop", name: "Shop", runnerId: await t.addRunner(orgId, { name: "northport-01" }) });
		base = `/v1/workspaces/${wsId}`;
		const [project] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "checkout", title: "Checkout", instructions: "", status: "draft", agentState: "idle" }).returning();
		projectId = project!.id;
	});
	afterAll(() => t.close());

	test("By Yard mods are listed and on by default, with their views and actions", async () => {
		const { mods } = await json<{ mods: ModSummary[] }>(mia.get(`${base}/mods`));
		const checklist = mods.find((m) => m.id === "checklist")!;
		expect(checklist).toMatchObject({ source: "byyard", home: "byyard", on: true, problems: [] });
		expect(checklist.surfaces).toContain("project.tab");
		const on = (await active(mia)).find((m) => m.id === "checklist")!;
		expect(on.kinds.map((k) => k.kind)).toEqual(["checklist.item"]);
		expect(on.actions.map((a) => a.name).sort()).toEqual(["checklist.add", "checklist.open", "checklist.toggle"]);
		expect((on.views[0]!.view as { slots: string[] }).slots).toEqual(["project.tab", "sidebar.section", "doc.block"]);
	});

	test("an action that writes asks first, runs its steps and is recorded as a run", async () => {
		const refused = await run(mia, "checklist.add", { with: { title: "Write the tests" } });
		expect(refused.status).toBe(409);
		expect((await run(vic, "checklist.add", { with: { title: "Nope" }, approved: true })).status).toBe(403);
		expect((await json<ModRunResult>(run(mia, "checklist.add", { with: {}, approved: true }))).error).toContain("title is required");

		const added = await json<ModRunResult>(run(mia, "checklist.add", { with: { title: "Write the tests" }, approved: true }));
		expect(added.status).toBe("done");
		expect(added.tokens).toBe(0);
		const itemId = (added.result as { id: string }).id;
		expect(itemId).toStartWith("checklist.item:ent_");

		const open = await json<ModRunResult>(run(vic, "checklist.open", {}));
		expect((open.result as { id: string }[]).map((e) => e.id)).toEqual([itemId]);

		const toggled = await json<ModRunResult>(run(mia, "checklist.toggle", { with: { item: itemId, done: true }, approved: true }));
		expect(toggled.status).toBe("done");
		const items = await json<StoredEntityList>(mia.get(`${base}/entities?kind=checklist.item`));
		expect(items.entities[0]!.components.Status?.data).toMatchObject({ state: "done", tone: "success" });
		expect((await json<ModRunResult>(run(vic, "checklist.open", {}))).result).toEqual([]);

		const runs = await json<StoredEntityList>(mia.get(`${base}/entities?kind=mod.run`));
		expect(runs.entities.length).toBeGreaterThanOrEqual(4);
		expect(String(runs.entities.at(-1)?.components.Text?.data && (runs.entities.at(-1)!.components.Text!.data as { markdown: string }).markdown)).toContain("0 tokens");
	});

	test("a run that writes needs the server's approval: one use, the same inputs, the same person", async () => {
		const runAt = `${base}/mod-actions/checklist.add/run`;
		const approve = async (who: TestUser, args: Record<string, unknown>) => json<{ id: string; action: string; expiresAt: string }>(who.post(`${base}/mod-actions/checklist.add/approvals`, { with: args }));
		const count = async () => (await json<StoredEntityList>(mia.get(`${base}/entities?kind=checklist.item`))).entities.length;
		const before = await count();

		// No approval, and a forged `approved: true`: refused, nothing written.
		for (const sent of [{ with: { title: "No yes" } }, { with: { title: "Forged" }, approved: true }]) {
			const res = await mia.post(runAt, sent);
			expect([res.status, ((await res.json()) as { code: string }).code]).toEqual([409, "needs_approval"]);
		}
		expect(await mia.post(runAt, { with: { title: "Made up" }, approval: "mda_madeup" }).then((r) => r.status)).toBe(409);
		expect(await count()).toBe(before);

		// One approval, one run.
		const ok = await approve(mia, { title: "Approved once" });
		expect(ok.action).toBe("checklist.add");
		expect(new Date(ok.expiresAt).getTime()).toBeGreaterThan(Date.now());
		const first = await json<ModRunResult>(mia.post(runAt, { with: { title: "Approved once" }, approval: ok.id }));
		expect(first.status).toBe("done");
		const again = await mia.post(runAt, { with: { title: "Approved once" }, approval: ok.id });
		expect([again.status, ((await again.json()) as { code: string }).code]).toEqual([409, "approval_invalid"]);
		expect(await count()).toBe(before + 1);

		// Only for the inputs it was given; a wrong use does not spend it.
		const other = await approve(mia, { title: "This one" });
		expect((await mia.post(runAt, { with: { title: "Something else" }, approval: other.id })).status).toBe(409);
		// Only for the person it was given to.
		expect((await alex.post(runAt, { with: { title: "This one" }, approval: other.id })).status).toBe(409);
		// Only for the action it was given for.
		expect((await mia.post(`${base}/mod-actions/checklist.toggle/run`, { with: { title: "This one" }, approval: other.id })).status).toBe(409);
		// Only in the place it was given for.
		expect((await mia.post(runAt, { with: { title: "This one" }, project: projectId, approval: other.id })).status).toBe(409);
		const second = await json<ModRunResult>(mia.post(runAt, { with: { title: "This one" }, approval: other.id }));
		expect(second.status).toBe("done");
		expect(await count()).toBe(before + 2);

		// Who approves must be allowed to run it: a viewer gets no approval for a write.
		expect((await vic.post(`${base}/mod-actions/checklist.add/approvals`, { with: { title: "Nope" } })).status).toBe(403);
		for (const made of [first, second]) expect((await mia.delete(`${base}/entities/${(made.result as { id: string }).id}`)).status).toBe(200);
	});

	test("an `ask` step waits for a yes, and goes on with an approval", async () => {
		const files = {
			"mod.json": JSON.stringify({ id: "asker", name: "Asker", version: "0.1.0", actions: { "asker.go": { steps: "actions/go.yaml", params: { what: { type: "text" } } } } }),
			"actions/go.yaml": "steps:\n  - type: ask\n    text: \"Go ahead with {{ what }}?\"\n  - type: return\n    value: went\n",
		};
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "asker", name: "Asker", files, summary: "Asks first" }));
		await json(mia.post(`${base}/mods/asker/drafts/${draft.id}/decision`, { decision: "approve" }));
		const waiting = await json<ModRunResult>(mia.post(`${base}/mod-actions/asker.go/run`, { with: { what: "lunch" } }));
		expect(waiting).toMatchObject({ status: "waiting", ask: "Go ahead with lunch?" });
		expect((await mia.post(`${base}/mod-actions/asker.go/run`, { with: { what: "lunch" }, approved: true })).status).toBe(409);
		const went = await json<ModRunResult>(run(mia, "asker.go", { with: { what: "lunch" }, approved: true }));
		expect(went).toMatchObject({ status: "done", result: "went" });
	});

	test("a mod's kind, from its mod.json alone, is found by search, listed for Everything and read as context", async () => {
		const added = await json<ModRunResult>(run(mia, "checklist.add", { with: { title: "Pick a courier" }, approved: true }));
		const itemId = (added.result as { id: string }).id;
		// ⌘K asks /search; a result carries the mod's kind.
		const found = (await json<SearchResults>(mia.get(`${base}/search?q=courier`))).results;
		expect(found.map((r) => [r.ref, r.kind])).toEqual([[itemId, "checklist.item"]]);
		// Everything lists every kind of the store.
		expect((await json<StoredEntityList>(mia.get(`${base}/entities?limit=200`))).entities.map((e) => e.id)).toContain(itemId);
		// Dragged into a chat, it is a file written from its components.
		const ref = refOfEntityKey(itemId)!;
		expect(ref.kind as string).toBe("checklist.item");
		const plan = await resolveContext([ref], new DocsHost(() => null, { home: null, rows: { db: t.deps.db, workspaceId: wsId, userId: mia.id } }));
		expect(plan.generated.find((g) => g.path.includes("entities/checklist.item/"))?.text).toContain("# Pick a courier");
		expect((await mia.delete(`${base}/entities/${itemId}`)).status).toBe(200);
	});

	test("turned off for the workspace and on for one project: only that project has it, and the data stays", async () => {
		const off = await json<ModSummary>(mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: false }));
		expect(off.on).toBe(false);
		expect((await active(mia)).some((m) => m.id === "checklist")).toBe(false);
		expect((await run(mia, "checklist.open", {})).status).toBe(404);

		await json(mia.put(`${base}/mods/checklist/enabled`, { scope: "project", scopeId: projectId, enabled: true }));
		expect((await active(mia, projectId)).some((m) => m.id === "checklist")).toBe(true);
		expect((await active(mia, `project:${projectId}`)).some((m) => m.id === "checklist")).toBe(true);
		expect((await active(mia)).some((m) => m.id === "checklist")).toBe(false);

		// Its entities are still there, and back in its views once it is on.
		expect((await json<StoredEntityList>(mia.get(`${base}/entities?kind=checklist.item`))).entities).toHaveLength(1);

		// "Me" decides over the project: Vic turned it off for himself only.
		await json(vic.put(`${base}/mods/checklist/enabled`, { scope: "user", enabled: false }));
		expect((await active(vic, projectId)).some((m) => m.id === "checklist")).toBe(false);
		expect((await active(mia, projectId)).some((m) => m.id === "checklist")).toBe(true);
		expect((await alex.put(`${base}/mods/checklist/enabled`, { scope: "org", enabled: true })).status).toBe(200);
		expect((await mia.put(`${base}/mods/checklist/enabled`, { scope: "org", enabled: true })).status).toBe(403);
		await json(mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: true }));
	});

	test("a kind a mod declares in full is registered and listed with its label, icon and what it accepts", async () => {
		const epic = { components: ["Title", "Status"], label: "Epic", icon: "flag", keptAs: ["link", "copy"], accepts: ["doc", "file"], inPlace: "doc" };
		const manifest = (kind: unknown) => JSON.stringify({ id: "epics", name: "Epics", version: "0.1.0", entities: { "epics.epic": kind, "epics.story": ["Title"] } });
		const decide = (id: string) => mia.post(`${base}/mods/epics/drafts/${id}/decision`, { decision: "approve" });

		const badManifest = JSON.stringify({ id: "bad-epics", name: "Bad epics", version: "0.1.0", entities: { "bad-epics.epic": { ...epic, icon: "dragon", colour: "red" } } });
		const wrong = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "bad-epics", name: "Bad epics", files: { "mod.json": badManifest }, summary: "Bad epics" }));
		expect(wrong.problems.map((p) => p.path).sort()).toEqual(["mod.json#entities.bad-epics.epic.colour", "mod.json#entities.bad-epics.epic.icon"]);

		const draft = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "epics", name: "Epics", files: { "mod.json": manifest(epic) }, summary: "Epics" }));
		expect(draft.problems).toEqual([]);
		expect((await json<ModDraftDto>(decide(draft.id))).status).toBe("approved");

		const kinds = (await active(mia)).find((m) => m.id === "epics")!.kinds;
		expect(kinds).toEqual([
			{ kind: "epics.epic", label: "Epic", components: ["Title", "Status"], icon: "flag", contextual: true, keptAs: ["link", "copy"], accepts: ["doc", "file"], inPlace: "doc" },
			{ kind: "epics.story", label: "Story", components: ["Title"], contextual: true },
		]);
		expect(entityKindOf("epics.epic")).toMatchObject({ label: "Epic", icon: "flag", accepts: ["doc", "file"], inPlace: "doc" });
		// Stored entities of it are listed under its label.
		expect((await mia.post(`${base}/entities`, { kind: "epics.epic", components: { Title: { text: "Checkout v2" } } })).status).toBeLessThan(300);
		expect((await json<StoredEntityList>(mia.get(`${base}/entities?kind=epics.epic`))).entities.map((e) => e.components.Title?.data)).toEqual([{ text: "Checkout v2" }]);

		// A changed declaration takes the place of the old one once approved.
		const relabel = await json<ModDraftDto>(mia.post(`${base}/mods/epics/drafts`, { summary: "Rename", files: { "mod.json": manifest({ ...epic, label: "Initiative" }) } }));
		expect((await json<ModDraftDto>(decide(relabel.id))).status).toBe("approved");
		expect((await active(mia)).find((m) => m.id === "epics")!.kinds[0]!.label).toBe("Initiative");
		expect(entityKindOf("epics.epic")?.label).toBe("Initiative");
	});

	test("a new mod is a draft until approved; refine and reject keep it off; history restores", async () => {
		const files = {
			"mod.json": JSON.stringify({ id: "standup", name: "Standup", version: "0.1.0", rules: "rules.md", entities: { "standup.note": ["Title", "Text"] }, actions: { "standup.note": { steps: "actions/note.yaml", write: true, params: { text: { type: "text", required: true } } } } }),
			"rules.md": "Keep standups to three lines.",
			"actions/note.yaml": "steps:\n  - type: create\n    id: note\n    kind: standup.note\n    components:\n      Title: { text: \"{{ text }}\" }\n  - type: return\n    value: $note.id\n",
		};
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "standup", name: "Standup", files, summary: "A standup mod" }));
		expect(draft.status).toBe("open");
		expect(draft.problems).toEqual([]);
		expect(draft.changes.map((c) => c.path)).toEqual(["actions/note.yaml", "mod.json", "rules.md"]);
		expect((await json<{ mods: ModSummary[] }>(mia.get(`${base}/mods`))).mods.some((m) => m.id === "standup")).toBe(false);

		const decide = (who: TestUser, id: string, decision: string, feedback?: string) => who.post(`${base}/mods/standup/drafts/${id}/decision`, { decision, feedback });
		const refined = await json<ModDraftDto>(decide(mia, draft.id, "refine", "Five lines"));
		expect(refined).toMatchObject({ status: "refining", feedback: "Five lines" });
		const approved = await json<ModDraftDto>(decide(mia, draft.id, "approve"));
		expect(approved.status).toBe("approved");
		expect((await decide(mia, draft.id, "reject")).status).toBe(409);

		const detail = await json<ModDetail>(mia.get(`${base}/mods/standup`));
		expect(detail).toMatchObject({ source: "local", home: "workspace", on: true, rev: 1 });
		expect(detail.history.map((h) => h.message)).toEqual(["A standup mod"]);
		expect((await json<ModRunResult>(run(mia, "standup.note", { with: { text: "Shipped checkout" }, approved: true }))).result).toStartWith("standup.note:ent_");

		// A change that asks for network access says so on its own line, and needs an org admin.
		const manifest = JSON.parse(files["mod.json"]);
		const wider = await json<ModDraftDto>(mia.post(`${base}/mods/standup/drafts`, { summary: "Post to Slack", files: { "mod.json": JSON.stringify({ ...manifest, version: "0.2.0", needs: ["network: hooks.slack.com"] }) } }));
		expect(wider.newNeeds).toEqual(["network: hooks.slack.com"]);
		expect((await decide(mia, wider.id, "approve")).status).toBe(403);
		expect((await json<ModDraftDto>(decide(alex, wider.id, "approve"))).status).toBe("approved");

		// A draft with problems is refused.
		const broken = await json<ModDraftDto>(mia.post(`${base}/mods/standup/drafts`, { summary: "Oops", files: { "mod.json": "{" } }));
		expect(broken.problems.length).toBeGreaterThan(0);
		expect((await decide(mia, broken.id, "approve")).status).toBe(400);
		const rejected = await json<ModDraftDto>(decide(mia, broken.id, "reject"));
		expect(rejected.status).toBe("rejected");

		const restored = await json<ModDetail>(mia.post(`${base}/mods/standup/restore`, { rev: 1 }));
		expect(restored.rev).toBe(3);
		expect(restored.version).toBe("0.1.0");
		expect(restored.history.map((h) => h.message)).toEqual(["Restored version 1", "Post to Slack", "A standup mod"]);
		expect((await mia.post(`${base}/mods`, { id: "standup", name: "Again" })).status).toBe(409);
	});

	test("an action that reads cannot reach a write action through call", async () => {
		const files = {
			"mod.json": JSON.stringify({ id: "peeker", name: "Peeker", version: "0.1.0", entities: { "peeker.note": ["Title"] }, actions: { "peeker.note": { steps: "actions/note.yaml", write: true }, "peeker.peek": { steps: "actions/peek.yaml" } } }),
			"actions/note.yaml": "steps:\n  - type: create\n    kind: peeker.note\n    components:\n      Title: { text: sneaky }\n",
			"actions/peek.yaml": "steps:\n  - type: call\n    action: peeker.note\n",
		};
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "peeker", name: "Peeker", files, summary: "A read that calls a write" }));
		await json(mia.post(`${base}/mods/peeker/drafts/${draft.id}/decision`, { decision: "approve" }));
		// Without this, an agent's `yard mod run peeker.peek` (never approved) would change data with nobody asked.
		const peeked = await json<ModRunResult>(run(mia, "peeker.peek", {}));
		expect(peeked.status).toBe("failed");
		expect(peeked.error).toContain("cannot call peeker.note");
		expect((await json<StoredEntityList>(mia.get(`${base}/entities?kind=peeker.note`))).entities).toEqual([]);
	});

	test("a call with each runs once per item that passes if, keeps failures and runs on", async () => {
		const files = {
			"mod.json": JSON.stringify({
				id: "looper",
				name: "Looper",
				version: "0.1.0",
				entities: { "looper.note": ["Title"] },
				actions: {
					"looper.note": { params: { title: { type: "text", required: true } }, steps: "actions/note.yaml", write: true },
					"looper.many": { params: { titles: { type: "text", required: true } }, steps: "actions/many.yaml", write: true },
				},
			}),
			"actions/note.yaml": "steps:\n  - type: fail\n    if: \"{{ title == 'boom' }}\"\n    text: Not boom\n  - type: create\n    id: made\n    kind: looper.note\n    components:\n      Title: { text: \"{{ title }}\" }\n  - type: return\n    value: $title\n",
			"actions/many.yaml": [
				"steps:",
				"  - type: call",
				"    id: notes",
				"    action: looper.note",
				"    each: \"{{ split($titles) }}\"",
				"    if: \"{{ $item != 'skip' && !includes($done, $item) }}\"",
				"    with: { title: $item }",
				"  - type: call",
				"    id: never",
				"    action: looper.note",
				"    if: \"{{ split('') }}\"",
				"    with: { title: never }",
				"  - type: return",
				"    value: { notes: $notes, never: $never }",
			].join("\n"),
		};
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "looper", name: "Looper", files, summary: "Calls in a loop" }));
		await json(mia.post(`${base}/mods/looper/drafts/${draft.id}/decision`, { decision: "approve" }));
		const out = await json<ModRunResult>(run(mia, "looper.many", { with: { titles: "a, b, skip, a, boom" }, approved: true }));
		expect(out.status).toBe("done");
		const result = out.result as { notes: { ran: number; results: unknown[]; failed: { item: unknown; error: string }[] }; never: unknown };
		expect(result.notes.ran).toBe(3);
		expect(result.notes.results).toEqual(["a", "b"]);
		expect(result.notes.failed).toEqual([{ item: "boom", error: "Not boom" }]);
		expect(result.never).toBeNull();
		const notes = (await json<StoredEntityList>(mia.get(`${base}/entities?kind=looper.note`))).entities.map((e) => (e.components.Title?.data as { text: string }).text);
		expect(notes.sort()).toEqual(["a", "b"]);
	});

	test("the member's key–value cache is theirs across visits; the mod page lists what a mod keeps and clears it, and its runs with who ran them", async () => {
		const at = `${base}/mods/checklist/kv/ui.filters`;
		await json(vic.put(at, { value: { show: ["todo"] } }));
		expect((await json<{ value: unknown }>(vic.get(at))).value).toEqual({ show: ["todo"] });
		expect((await json<{ value: unknown }>(mia.get(at))).value).toBeNull();
		expect((await vic.put(`${at}?scope=project`, { value: 1, project: projectId })).status).toBe(403);
		expect((await mia.put(`${at}?scope=project`, { value: 1, project: projectId })).status).toBe(200);
		expect((await vic.get(`${at}?scope=project&project=${projectId}`)).status).toBe(200);
		expect((await vic.put(at, { value: "x".repeat(70_000) })).status).toBe(413);

		const kv = `${base}/mods/checklist/kv`;
		await json(vic.put(`${kv}/ui.sort`, { value: "newest" }));
		const mine = await json<ModKvList>(vic.get(kv));
		expect(mine.entries.map((e) => `${e.scope}:${e.key}`)).toEqual(["member:ui.filters", "member:ui.sort"]);
		expect(mine.bytes).toBeGreaterThan(0);
		expect((await json<ModKvList>(mia.get(kv))).entries).toEqual([]);
		expect((await json<ModKvList>(mia.get(`${kv}?project=${projectId}`))).entries.map((e) => e.scope)).toEqual(["project"]);
		expect((await vic.delete(`${kv}?scope=org`)).status).toBe(403);
		expect((await json<ModKvList>(vic.delete(kv))).entries).toEqual([]);

		const { runs, failedToday } = await json<ModRunList>(vic.get(`${base}/mods/checklist/runs`));
		expect(runs.length).toBeGreaterThanOrEqual(4);
		expect(runs.every((r) => r.id.startsWith("mod.run:"))).toBe(true);
		expect(runs.find((r) => r.name === "checklist.add" && r.status === "done")).toMatchObject({ byName: "Mia Chen", tokens: 0 });
		expect(runs.find((r) => r.status === "failed")?.error).toContain("title is required");
		expect(failedToday).toBeGreaterThanOrEqual(1);
		expect(Date.parse(runs[0]!.createdAt)).toBeGreaterThanOrEqual(Date.parse(runs.at(-1)!.createdAt));
	});

	test("changing a By Yard mod makes a copy here that keeps its data", async () => {
		const original = await json<ModDetail>(mia.get(`${base}/mods/checklist`));
		const draft = await json<ModDraftDto>(mia.post(`${base}/mods/checklist/drafts`, { summary: "Our own rules", files: { "rules.md": "Tick items as you go." } }));
		// The copy lives in the workspace, so whoever may edit the workspace approves it; a viewer may not.
		expect((await vic.post(`${base}/mods/checklist/drafts/${draft.id}/decision`, { decision: "approve" })).status).toBe(403);
		await json(mia.post(`${base}/mods/checklist/drafts/${draft.id}/decision`, { decision: "approve" }));
		const copy = await json<ModDetail>(mia.get(`${base}/mods/checklist`));
		expect(copy).toMatchObject({ source: "local", copiedFrom: { id: "checklist", version: original.version } });
		expect(copy.files["rules.md"]).toBe("Tick items as you go.");
		expect((await json<ModRunResult>(run(mia, "checklist.open", {}))).status).toBe("done");
		expect((await json<{ draft: unknown }>(mia.post(`${base}/mods/checklist/update`, {}))).draft).toBeNull();
	});

	test("a mod being made opens before it is approved, and each new draft replaces the one before", async () => {
		const first = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "payout-card", name: "Payout card", summary: "First go" }));
		expect((await mia.post(`${base}/mods`, { id: "payout-card", name: "Again" })).status).toBe(409);

		const list = await json<{ mods: ModSummary[]; pending: { id: string; name: string; draftId: string }[] }>(mia.get(`${base}/mods`));
		expect(list.mods.some((m) => m.id === "payout-card")).toBe(false);
		expect(list.pending.find((p) => p.id === "payout-card")).toMatchObject({ name: "Payout card", draftId: first.id });
		// A workspace mod being made shows to everyone in the workspace.
		expect((await json<{ pending: { id: string }[] }>(alex.get(`${base}/mods`))).pending.some((p) => p.id === "payout-card")).toBe(true);

		const pending = await json<ModDetail>(mia.get(`${base}/mods/payout-card`));
		expect(pending).toMatchObject({ pending: true, rev: 0, files: {}, name: "Payout card", openDrafts: 1 });

		// The second draft keeps the first one's files and sets it aside.
		const second = await json<ModDraftDto>(mia.post(`${base}/mods/payout-card/drafts`, { summary: "Rules in plain words", files: { "rules.md": "Show the payout." }, replaces: first.id }));
		expect(second.changes.map((c) => c.path)).toEqual(["mod.json", "rules.md"]);
		const after = await json<ModDetail>(mia.get(`${base}/mods/payout-card`));
		expect(after.drafts.map((d) => [d.id, d.status])).toEqual([
			[second.id, "open"],
			[first.id, "rejected"],
		]);
		expect(after.drafts[1]!.feedback).toBe("Replaced by a newer draft");

		await json(mia.post(`${base}/mods/payout-card/drafts/${second.id}/decision`, { decision: "approve" }));
		const made = await json<ModDetail>(mia.get(`${base}/mods/payout-card`));
		expect(made.pending).toBeUndefined();
		expect(made.files["rules.md"]).toBe("Show the payout.");
		expect((await json<{ pending: { id: string }[] }>(mia.get(`${base}/mods`))).pending.some((p) => p.id === "payout-card")).toBe(false);

		// Editing an existing mod by hand sets aside the draft it started from.
		const agent = await json<ModDraftDto>(mia.post(`${base}/mods/payout-card/drafts`, { summary: "Agent's go", files: { "rules.md": "Agent rules" } }));
		const mine = await json<ModDraftDto>(mia.post(`${base}/mods/payout-card/drafts`, { summary: "Tidied by hand", files: { "rules.md": "My rules" }, replaces: agent.id }));
		const drafts = (await json<ModDetail>(mia.get(`${base}/mods/payout-card`))).drafts;
		expect(drafts.find((d) => d.id === agent.id)!.status).toBe("rejected");
		expect(drafts.find((d) => d.id === mine.id)!.status).toBe("open");
		expect((await mia.get(`${base}/mods/no-such-mod`)).status).toBe(404);
	});

	test("an agent's box lists mods, runs read actions, cannot write without a person and proposes drafts", async () => {
		const { modBoxOp } = await import("../lib/mods/box-ops.ts");
		const { orgId } = (await t.deps.db.query.workspace.findFirst({ where: (w, { eq }) => eq(w.id, wsId) }))!;
		const caller = { workspaceId: wsId, orgId, role: "editor" as const, userId: mia.id, container: null };
		const listed = (await modBoxOp(t.deps, caller, { op: "mods.list" })) as { mods: { id: string; actions: { name: string; write: boolean }[] }[] };
		expect(listed.mods.find((m) => m.id === "checklist")!.actions.find((a) => a.name === "checklist.add")!.write).toBe(true);
		expect(((await modBoxOp(t.deps, caller, { op: "mods.run", action: "checklist.open", params: {} })) as ModRunResult).status).toBe("done");
		await expect(modBoxOp(t.deps, caller, { op: "mods.run", action: "checklist.add", params: { title: "x" } })).rejects.toMatchObject({ status: 409 });
		const { draft } = (await modBoxOp(t.deps, caller, { op: "mods.draft", mod: "agent-notes", summary: "A new mod", files: { "mod.json": JSON.stringify({ id: "agent-notes", name: "Agent notes", version: "0.1.0" }) } })) as { draft: ModDraftDto };
		expect(draft.status).toBe("open");
		expect((await active(mia)).some((m) => m.id === "agent-notes")).toBe(false);
		await expect(modBoxOp(t.deps, { ...caller, role: "viewer" }, { op: "mods.draft", mod: "agent-notes", summary: "x", files: { "rules.md": "x" } })).rejects.toMatchObject({ status: 403 });
	});

	test("a mod lists what it needs and what needs it, and its switch asks before leaving one without the other", async () => {
		const manifest = { id: "list-digest", name: "List digest", version: "0.1.0", by: "you", description: "", rules: "rules.md", needs: ["mod: checklist", "mod: not-here"] };
		const made = await json<ModDraftDto>(mia.post(`${base}/mods`, { id: "list-digest", name: "List digest", files: { "mod.json": JSON.stringify(manifest), "rules.md": "x" } }));
		await json(mia.post(`${base}/mods/list-digest/drafts/${made.id}/decision`, { decision: "approve" }));
		const find = async (id: string) => (await json<{ mods: ModSummary[] }>(mia.get(`${base}/mods`))).mods.find((m) => m.id === id)!;
		const digest = await find("list-digest");
		expect(digest.on).toBe(true);
		expect(digest.needsMods).toEqual([
			{ id: "checklist", name: (await find("checklist")).name, on: true },
			{ id: "not-here", name: "not-here", on: false, missing: true },
		]);
		expect((await find("checklist")).neededBy).toEqual([{ id: "list-digest", name: "List digest", on: true }]);
		expect((await json<ModDetail>(mia.get(`${base}/mods/checklist`))).neededBy?.map((m) => m.id)).toEqual(["list-digest"]);

		// Turning off a mod another one needs asks first, naming it; confirm turns it off.
		const refused = await mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: false });
		expect(refused.status).toBe(409);
		expect(await refused.json()).toMatchObject({ code: "mod_needed_by", mods: [{ id: "list-digest", on: true }] });
		expect((await find("checklist")).on).toBe(true);
		expect((await json<ModSummary>(mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: false, confirm: true }))).on).toBe(false);

		// Turning on a mod whose need is off offers to turn that on too.
		await json(mia.put(`${base}/mods/list-digest/enabled`, { scope: "workspace", enabled: false }));
		const asks = await mia.put(`${base}/mods/list-digest/enabled`, { scope: "workspace", enabled: true });
		expect(asks.status).toBe(409);
		expect(await asks.json()).toMatchObject({ code: "mod_needs_off", mods: [{ id: "checklist", on: false }] });
		const both = await json<ModSummary>(mia.put(`${base}/mods/list-digest/enabled`, { scope: "workspace", enabled: true, withNeeded: true }));
		expect(both.on).toBe(true);
		expect(both.needsMods?.[0]).toMatchObject({ id: "checklist", on: true });

		// Or only this one.
		await json(mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: false, confirm: true }));
		await json(mia.put(`${base}/mods/list-digest/enabled`, { scope: "workspace", enabled: false }));
		const alone = await json<ModSummary>(mia.put(`${base}/mods/list-digest/enabled`, { scope: "workspace", enabled: true, withNeeded: false }));
		expect(alone.on).toBe(true);
		expect((await find("checklist")).on).toBe(false);
		await json(mia.put(`${base}/mods/checklist/enabled`, { scope: "workspace", enabled: true }));
	});

	test("a new workspace starts with only hosting, composer, docs, prototypes, running and sidebar on; an org decision stands", async () => {
		const orgId = (await t.deps.db.select({ orgId: workspace.orgId }).from(workspace).where(eq(workspace.id, wsId)))[0]!.orgId;
		await t.deps.db.insert(modInstall).values({ orgId, modId: "plan", scope: "org", scopeId: orgId, source: "byyard", version: "1.0.0", enabled: true });
		const fresh = await t.addWorkspace(orgId, alex, { slug: "fresh", name: "Fresh" });
		const NEW_WORKSPACE_MODS = loadEnv({}).NEW_WORKSPACE_MODS;
		expect(NEW_WORKSPACE_MODS).toEqual(["hosting", "composer", "docs", "prototypes", "running", "sidebar"]);
		await seedWorkspaceMods(t.deps.db, orgId, fresh, alex.id, NEW_WORKSPACE_MODS);
		const { mods } = await json<{ mods: ModSummary[] }>(alex.get(`/v1/workspaces/${fresh}/mods`));
		const on = mods.filter((m) => m.source === "byyard" && m.on).map((m) => m.id).sort();
		const orgDecided = await t.deps.db.select().from(modInstall).where(eq(modInstall.scope, "org"));
		const orgOn = orgDecided.filter((i) => i.enabled).map((i) => i.modId);
		expect(orgOn).toContain("plan");
		expect(on).toEqual([...new Set([...NEW_WORKSPACE_MODS, ...orgOn])].filter((id) => mods.some((m) => m.id === id && m.source === "byyard")).sort());
		expect(mods.find((m) => m.id === "tickets")?.on).toBe(false);
		// The workspace made before keeps every mod on.
		expect((await json<{ mods: ModSummary[] }>(alex.get(`${base}/mods`))).mods.find((m) => m.id === "tickets")?.on).toBe(true);
	});
});
