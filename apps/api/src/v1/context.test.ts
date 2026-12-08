/**
 * Context sizes before sending: each chip's tokens and the total against the model's budget, with what the caller
 * would not get (another workspace's, not context, personal fields hidden in the chat) counted as nothing.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { ContextPreview, StoredEntity } from "@yard/shared/contract";
import { contextBudget, estimateTokens, refOfEntityKey } from "@yard/shared/entity";
import { eq } from "drizzle-orm";
import { container, runner, workspace } from "../db/schema/index.ts";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";

describe("context preview", () => {
	let t: TestApp;
	let alex: TestUser;
	let sam: TestUser;
	let wsId: string;
	let otherWs: string;
	const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
	const asRef = (key: string) => ({ kind: refOfEntityKey(key)!.kind, id: refOfEntityKey(key)!.id });

	beforeAll(async () => {
		t = await createTestApp();
		alex = await t.signUp("alex@northport.dev", "Alex Kim");
		sam = await t.signUp("sam@elsewhere.dev", "Sam Ruiz");
		const make = async (who: TestUser, name: string) => {
			const orgId = ((await (await who.post("/v1/orgs", { name })).json()) as { id: string }).id;
			const [host] = await t.deps.db.insert(runner).values({ orgId, scope: "org", name: `${name}-01`, tokenHash: `hash-${name}`, version: "0.66.0" }).returning();
			const [ws] = await t.deps.db.insert(workspace).values({ orgId, slug: name.toLowerCase(), name, status: "ready", runnerId: host!.id, createdBy: who.id }).returning();
			return ws!.id;
		};
		wsId = await make(alex, "Northport");
		otherWs = await make(sam, "Elsewhere");
	});
	afterAll(() => t.close());

	test("each chip is sized from what the agent would read, and the total is held against the model's budget", async () => {
		const body = "Weekly signups by plan. ".repeat(200);
		const chart = await json<StoredEntity>(alex.post(`/v1/workspaces/${wsId}/entities`, { kind: "chart", components: { Title: { text: "Signups" }, Text: { markdown: body }, Chart: { chart: "bar", x: "week", y: ["n"], rows: [{ week: "w1", n: 3 }] } } }));
		const small = await json<StoredEntity>(alex.post(`/v1/workspaces/${wsId}/entities`, { kind: "chart", components: { Title: { text: "Churn" }, Chart: { chart: "line" } } }));
		const res = await alex.post(`/v1/workspaces/${wsId}/context/preview`, { context: [asRef(chart.id), asRef(small.id)], provider: "codex" });
		expect(res.status).toBe(200);
		const preview = await json<ContextPreview>(res);
		expect(preview.items.map((item) => item.key)).toEqual(["context[0]", "context[1]"]);
		expect(preview.items[0]!.title).toBe("Signups");
		// The file is the entity's Markdown: its text and a few lines of fields around it.
		expect(preview.items[0]!.tokens).toBeGreaterThanOrEqual(estimateTokens(body.length));
		expect(preview.items[0]!.tokens).toBeLessThan(estimateTokens(body.length) + 200);
		expect(preview.items[1]!.tokens).toBeLessThan(preview.items[0]!.tokens);
		expect(preview.total).toBe(preview.items[0]!.tokens + preview.items[1]!.tokens);
		expect(preview.budget).toBe(contextBudget("codex"));
		expect(preview.items.every((item) => item.hidden === null && !item.partial)).toBe(true);
	});

	test("what the caller would not get counts 0 and says why; hidden personal fields are not counted", async () => {
		const secret = "jo@customer.com, +44 7700 900123. ".repeat(100);
		const personal = await json<StoredEntity>(alex.post(`/v1/workspaces/${wsId}/entities`, { kind: "chart", components: { Title: { text: "Refunds by customer" }, Text: { markdown: secret }, PersonalData: { fields: ["Text.markdown"] } } }));
		const off = await json<StoredEntity>(alex.post(`/v1/workspaces/${wsId}/entities`, { kind: "chart", components: { Title: { text: "Draft" }, Text: { markdown: "x".repeat(4000) }, Context: { contextual: false } } }));
		const theirs = await json<StoredEntity>(sam.post(`/v1/workspaces/${otherWs}/entities`, { kind: "chart", components: { Title: { text: "Theirs" }, Text: { markdown: "y".repeat(4000) } } }));
		const preview = await json<ContextPreview>(alex.post(`/v1/workspaces/${wsId}/context/preview`, { context: [asRef(personal.id), asRef(off.id), asRef(theirs.id)] }));
		const [mine, notContext, other] = preview.items;
		expect(mine!.hidden).toBeNull();
		expect(mine!.hiddenFields).toBe(1);
		expect(mine!.tokens).toBeLessThan(estimateTokens(secret.length) / 4);
		expect(notContext).toMatchObject({ hidden: "not context", tokens: 0 });
		expect(other).toMatchObject({ hidden: "missing", tokens: 0, title: theirs.id.slice("chart:".length) });
		expect(preview.total).toBe(mine!.tokens);
		expect(preview.budget).toBe(contextBudget());
	});

	test("another workspace's preview is not found, and a viewer of none may not ask", async () => {
		expect((await sam.post(`/v1/workspaces/${wsId}/context/preview`, { context: [] })).status).toBe(404);
	});

	test("a drop's Undo takes the things it gave out of the project again: its Context, its manifest and the files Yard wrote", async () => {
		const given = [
			{ key: "chart:ent_a", kind: "chart", title: "Signups", files: [".yard/run/chart-a.md"] },
			{ key: "doc:doc_b", kind: "doc", title: "Plan", files: ["docs/plan.md"] },
		];
		const [ctr] = await t.deps.db.insert(container).values({ workspaceId: wsId, slug: "undo", title: "Undo", instructions: "x", status: "ready", createdBy: alex.id, context: given as never }).returning();
		const calls: { method: string; path: string; content?: string }[] = [];
		const { links } = t.deps;
		const before = { isOnline: links.isOnline, call: links.call };
		links.isOnline = () => true;
		links.call = (async (_runner: string, method: string, params: { path: string; content?: string }) => {
			calls.push({ method, path: params.path, ...(params.content ? { content: params.content } : {}) });
			if (method === "fs.read") return { content: JSON.stringify(given), encoding: "utf8", size: 1, truncated: false };
			return { ok: true, size: 1 };
		}) as never;
		try {
			expect((await sam.post(`/v1/containers/${ctr!.id}/context/forget`, { keys: ["chart:ent_a"] })).status).toBe(404);
			const res = await alex.post(`/v1/containers/${ctr!.id}/context/forget`, { keys: ["chart:ent_a"] });
			expect(await json<{ removed: number }>(res)).toEqual({ removed: 1 });
			const [after] = await t.deps.db.select().from(container).where(eq(container.id, ctr!.id));
			expect(after!.context.map((entry) => entry.key)).toEqual(["doc:doc_b"]);
			expect(calls.filter((call) => call.method === "fs.remove").map((call) => call.path)).toEqual([".yard/run/chart-a.md"]);
			const written = calls.find((call) => call.method === "fs.write");
			expect(written?.path).toBe(".yard/context.json");
			expect((JSON.parse(written!.content!) as { key: string }[]).map((entry) => entry.key)).toEqual(["doc:doc_b"]);
		} finally {
			Object.assign(links, before);
		}
	});
});
