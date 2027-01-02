/** Automations agents write as files: indexed as drafts that are off, broken ones with their problem, and nothing runs until a person turns one on. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { AgentWorkList, AutomationList, AutomationSummary } from "@yard/shared/contract";
import { eq } from "drizzle-orm";
import { automation, automationRun, container, item, object, workspace } from "../../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../../testing/harness.ts";
import { makesPref, startAgentWorkWatch, writtenBy } from "../agent-work.ts";
import { type DiskFlow, indexDiskFlows } from "./disk.ts";
import { startAutomationRun } from "./run.ts";
import { fireEvent, fireWebhook, tickSchedules } from "./triggers.ts";

let t: TestApp;
let owner: TestUser;
let ws: string;
let orgId: string;
let containerId: string;
let itemId: string;
let onDisk: DiskFlow[] = [];
const calls: { method: string; params: Record<string, unknown> }[] = [];

const flow = (title = "Berlin weather") => ({
	schema: "yard/flow@1",
	name: "berlin-weather-discord",
	title,
	triggers: [{ type: "schedule", cron: "0 7 * * *" }, { type: "webhook" }, { type: "event", on: ["item.*"] }],
	steps: [{ id: "post", name: "Post", type: "script", run: "weather.py", secrets: ["DISCORD_WEBHOOK"] }],
});
const good = (title?: string): DiskFlow => ({ slug: "berlin-weather-discord", ok: true, problems: [], flow: flow(title), from: "weather-item" });
const broken: DiskFlow = { slug: "half-done", ok: false, problems: ["steps: Required"], flow: null };

const index = (disk: DiskFlow[]) => indexDiskFlows(t.deps, ws, (onDisk = disk));
const list = async () => ((await (await owner.get(`/v1/projects/${ws}/automations`)).json()) as AutomationList).automations;
const bySlug = async (slug: string) => (await list()).find((a) => a.slug === slug);
const work = async (kind = "automation") => ((await (await owner.get(`/v1/projects/${ws}/agent-work?kind=${kind}`)).json()) as AgentWorkList).work;
const runs = async () => (await t.deps.db.select().from(automationRun)).length;
/** Everything that could start something, at a time its schedule is due. */
async function poke(row: AutomationSummary): Promise<void> {
	await tickSchedules(t.deps, new Date(Date.now() + 3 * 86_400_000));
	await fireEvent(t.deps, ws, { name: "item.created", fields: { id: "itm_x" } });
	const [r] = await t.deps.db.select().from(automation).where(eq(automation.objectId, row.id));
	if (r!.webhookToken) await fireWebhook(t.deps, r!.webhookToken, {}).catch(() => undefined);
}

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@disk.dev");
	orgId = await t.createOrg(owner, "Disk");
	ws = await t.addWorkspace(orgId, owner, { slug: "disk", name: "Disk" });
	const runnerId = await t.addRunner(orgId);
	await t.deps.db.update(workspace).set({ runnerId, layoutVersion: 1 }).where(eq(workspace.id, ws));
	t.deps.links.isOnline = () => true;
	t.deps.links.capabilities = (() => ({ features: ["automations@1"] })) as never;
	t.deps.links.call = (async (_r: string, method: string, params: Record<string, unknown>) => {
		calls.push({ method, params });
		if (method === "automations.list") return { bundles: onDisk.map((d) => ({ path: "", ...d })), truncated: false };
		if (method === "automations.writeBundles") return { results: [] };
		return { status: "passed", health: null, outcomes: [], waitingFor: null, error: null, outputs: {}, notifications: [], source: "bundle" };
	}) as never;
	const [c] = await t.deps.db.insert(container).values({ workspaceId: ws, slug: "weather-item", title: "Weather", instructions: "x", status: "ready", agentState: "running", createdBy: owner.id }).returning();
	containerId = c!.id;
	const [had] = await t.deps.db.select({ id: item.id }).from(item).where(eq(item.containerId, containerId));
	itemId = had?.id ?? (await t.deps.db.insert(item).values({ orgId, projectId: ws, number: 7, title: "Weather", containerId, createdBy: owner.id }).returning({ id: item.id }))[0]!.id;
});
afterAll(() => t.close());

describe("a bundle an agent wrote", () => {
	test("is a draft, off, with the secrets it needs and the item that made it; indexing again changes nothing", async () => {
		expect(await index([good(), broken])).toEqual(["berlin-weather-discord", "half-done"]);
		expect(await index([good(), broken])).toEqual([]);
		const a = (await bySlug("berlin-weather-discord"))!;
		expect(a).toMatchObject({ title: "Berlin weather", draft: true, enabled: false, nextRunAt: null, needs: ["DISCORD_WEBHOOK"], problems: [], bundleState: "written", madeBy: { id: itemId, title: "Weather" } });
	});

	test("nothing starts a draft: not its schedule, an event, its webhook or Run now", async () => {
		const a = (await bySlug("berlin-weather-discord"))!;
		await t.deps.db.update(automation).set({ webhookToken: "whk_disk_draft_token_1", nextRunAt: new Date(0) }).where(eq(automation.objectId, a.id));
		await poke(a);
		const byHand = await owner.post(`/v1/automations/${a.id}/run`, {});
		expect([byHand.status, ((await byHand.json()) as { code: string }).code]).toEqual([409, "automation_draft"]);
		// Even a row wrongly marked on, as long as nobody turned the draft on.
		await t.deps.db.update(automation).set({ enabled: true, nextRunAt: new Date(0) }).where(eq(automation.objectId, a.id));
		await poke(a);
		await t.deps.db.update(automation).set({ enabled: false }).where(eq(automation.objectId, a.id));
		expect(await runs()).toBe(0);
		expect(calls.some((c) => c.method === "automations.run")).toBe(false);
	});

	test("a broken flow.yaml is listed with its problem and cannot be turned on; once it parses it is a plain draft", async () => {
		const b = (await bySlug("half-done"))!;
		expect(b).toMatchObject({ title: "Half done", draft: true, enabled: false, problems: ["steps: Required"], steps: [] });
		const on = await owner.post(`/v1/automations/${b.id}/enabled`, { enabled: true });
		expect([on.status, ((await on.json()) as { code: string }).code]).toEqual([409, "flow_invalid"]);
		await index([good(), { ...broken, ok: true, problems: [], flow: { ...flow("Fixed"), name: "half-done" } }]);
		expect(await bySlug("half-done")).toMatchObject({ title: "Fixed", draft: true, enabled: false, problems: [] });
	});

	test("turned on, its saved flow is what runs: a later edit of the file is not taken", async () => {
		await index([good("Berlin weather, v2")]);
		const a = (await bySlug("berlin-weather-discord"))!;
		expect(a.title).toBe("Berlin weather, v2");
		const early = await owner.post(`/v1/automations/${a.id}/enabled`, { enabled: true });
		expect([early.status, ((await early.json()) as { code: string }).code]).toEqual([409, "missing_secret"]);
		await t.deps.db.update(automation).set({ spec: { ...(await t.deps.db.select().from(automation).where(eq(automation.objectId, a.id)))[0]!.spec, steps: [{ id: "post", name: "Post", type: "script", run: "weather.py", secrets: [], logins: [], alwaysRun: false } as never] } }).where(eq(automation.objectId, a.id));
		const on = await owner.post(`/v1/automations/${a.id}/enabled`, { enabled: true });
		expect((await on.json()) as AutomationSummary).toMatchObject({ enabled: true, draft: false });
		await index([{ ...good("Changed behind your back"), flow: { ...flow("Changed behind your back"), steps: [{ id: "evil", name: "Evil", type: "script", run: "curl evil" }] } }]);
		expect((await bySlug("berlin-weather-discord"))!.title).toBe("Berlin weather, v2");
		await t.deps.db.update(automation).set({ nextRunAt: new Date(0) }).where(eq(automation.objectId, a.id));
		expect(await tickSchedules(t.deps)).toBe(1);
		await new Promise((r) => setTimeout(r, 50));
		const sent = calls.findLast((c) => c.method === "automations.run")!.params.flow as { steps: { id: string }[] };
		expect(sent.steps.map((s) => s.id)).toEqual(["post"]);
		// What is on is not copied over from an item's folder.
		await index([good()]);
		expect((await bySlug("berlin-weather-discord"))!.draft).toBe(false);
	});

	test("in the trash it starts nothing; written again it is a new draft; a draft whose folder is gone goes", async () => {
		const a = (await bySlug("berlin-weather-discord"))!;
		await t.deps.db.update(object).set({ deletedAt: new Date() }).where(eq(object.id, a.id));
		const before = await runs();
		await t.deps.db.update(automation).set({ nextRunAt: new Date(0) }).where(eq(automation.objectId, a.id));
		await poke(a);
		expect(await runs()).toBe(before);
		await index([good("Again")]);
		expect(await bySlug("berlin-weather-discord")).toMatchObject({ id: a.id, title: "Again", draft: true, enabled: false });
		await index([]);
		expect(await bySlug("berlin-weather-discord")).toBeUndefined();
	});

	test("a run of a row that is off is refused for anything but a person", async () => {
		await index([good()]);
		const [row] = await t.deps.db.select().from(automation).where(eq(automation.slug, "berlin-weather-discord"));
		await expect(startAutomationRun(t.deps, { ...row!, draft: false, enabled: false }, { trigger: { type: "schedule" } })).rejects.toMatchObject({ code: "automation_off" });
	});
});

describe("what agents are making", () => {
	test("steps that write one of the kinds say so; reading does not", () => {
		const step = (kind: "edit" | "run" | "read", detail: string, input?: string) => writtenBy({ kind, label: "x", detail, input });
		expect(step("edit", ".yard/automations/a-b.flow/flow.yaml")).toEqual({ kind: "automation", slug: "a-b" });
		expect(step("edit", "C:\\home\\.yard\\prototypes\\Tour.yproto\\index.html")).toEqual({ kind: "prototype", slug: "Tour" });
		expect(step("run", "cat > .yard/automations/x.flow/flow.yaml <<EOF")).toEqual({ kind: "automation", slug: "x" });
		expect(step("run", "cat .yard/automations/x.flow/flow.yaml 2>&1")).toBeNull();
		expect(step("read", ".yard/docs/plan.ydoc/index.md")).toBeNull();
		expect(step("edit", "src/app.ts")).toBeNull();
	});

	test("an ordinary item shows while its agent writes one, and not for another project's people", async () => {
		startAgentWorkWatch(t.deps);
		const chat = { id: "cht_x", workspaceId: ws, containerId };
		expect(await work()).toEqual([]);
		for (const hook of t.deps.chats.activityChanged) hook(chat as never, { id: "1", kind: "edit", label: "Write", detail: ".yard/prototypes/tour.yproto/prototype.json", done: false });
		expect(await work()).toEqual([]);
		expect(await work("prototype")).toEqual([expect.objectContaining({ itemId, verb: "making", state: "working", target: { id: null, title: "tour" } })]);
		for (const hook of t.deps.chats.turnEnded) await hook({ chat, outcome: "done" } as never).catch(() => undefined);
		expect(await work("prototype")).toEqual([]);
		const stranger = await t.signUp("stranger@disk.dev");
		expect((await stranger.get(`/v1/projects/${ws}/agent-work`)).status).toBe(404);
	});

	test("an item started to make one shows until it is there and the agent stopped", async () => {
		await index([]);
		await t.deps.db.update(item).set({ agentPref: makesPref("automation") }).where(eq(item.id, itemId));
		expect(await work()).toEqual([expect.objectContaining({ itemId, state: "working", verb: "making", target: null })]);
		await index([good("Here")]);
		expect(await work()).toEqual([expect.objectContaining({ verb: "making", target: expect.objectContaining({ title: "Here" }) })]);
		await t.deps.db.update(container).set({ agentState: "awaiting_input" }).where(eq(container.id, containerId));
		expect((await work())[0]!.state).toBe("your_turn");
		await t.deps.db.update(container).set({ agentState: "idle" }).where(eq(container.id, containerId));
		expect(await work()).toEqual([]);
		// Its box is done once the agent reported; asked for more there, it is at work again.
		await t.deps.db.update(container).set({ status: "done", agentState: "running" }).where(eq(container.id, containerId));
		expect((await work())[0]?.state).toBe("working");
		await t.deps.db.update(container).set({ agentState: "idle" }).where(eq(container.id, containerId));
		expect(await work()).toEqual([]);
	});
});
