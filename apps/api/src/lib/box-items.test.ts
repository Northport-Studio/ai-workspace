/**
 * `yard item show|describe` (`box.call` ops `item.*`, wave 21): an agent reads an item's description and saves a new
 * version; a viewer only reads; an item of a project the person cannot open is not found.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { Item } from "@yard/shared/contract";
import { BoxCliOp } from "@yard/shared/protocol";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { BoxCli } from "./box-cli.ts";

let t: TestApp;
let alex: TestUser;
let hannah: TestUser;
let wsId: string;
let runnerId: string;
let cli: BoxCli;

type Answer = { ok: true; data: Record<string, any> } | { ok: false; code: string; error: string };
function call(request: Record<string, unknown>, who: TestUser = alex): Promise<Answer> {
	const session = t.deps.boxSessions.issue({ userId: who.id, workspaceId: wsId, container: null, kind: "turn", ref: "turn-1", ttlMs: 60_000 });
	// biome-ignore lint/suspicious/noExplicitAny: the private dispatcher, as `box.call` runs it
	const run = (cli as any).run.bind(cli);
	return run(runnerId, { workspaceId: wsId, container: null, session, request: BoxCliOp.parse(request) }).then(
		(data: Record<string, unknown>) => ({ ok: true, data }),
		(err: { code: string; message: string }) => ({ ok: false, code: err.code, error: err.message }),
	);
}

beforeAll(async () => {
	t = await createTestApp();
	alex = await t.signUp("alex@northport.dev", "Alex Kim");
	const orgId = await t.createOrg(alex, "Northport");
	hannah = await t.addMember(alex, orgId, "hannah@northport.dev", "Hannah Lee");
	runnerId = await t.addRunner(orgId);
	wsId = await t.addWorkspace(orgId, alex, { runnerId, slug: "shed", name: "Shed", key: "SHED" });
	expect((await alex.put(`/v1/workspaces/${wsId}/share/members/${hannah.id}`, { role: "viewer" })).status).toBe(200);
	t.deps.links.isOnline = () => true;
	t.deps.links.version = () => "0.66.0";
	cli = new BoxCli(t.deps);
});
afterAll(() => t.close());

describe("yard item in a box", () => {
	test("show reads the description; describe saves the next version; a stale base and a viewer are refused", async () => {
		const made = (await (await alex.post(`/v1/projects/${wsId}/items`, { title: "Tidy the shed", body: "Sweep first." })).json()) as Item;
		const shown = await call({ op: "item.show", item: made.key });
		expect(shown.ok && shown.data).toMatchObject({ key: "SHED-1", description: "Sweep first.", version: 0 });
		expect(shown.ok && shown.data.url).toContain("/SHED/items/SHED-1");
		// A bare number is the box's project's item.
		expect((await call({ op: "item.show", item: "1" })).ok).toBe(true);

		const saved = await call({ op: "item.describe", item: "SHED-1", markdown: "# Plan\n\nSweep, then sort.", base: 0 });
		expect(saved.ok && saved.data).toMatchObject({ version: 2, changed: true, updatedBy: "Alex Kim" });
		const same = await call({ op: "item.describe", item: "SHED-1", markdown: "# Plan\n\nSweep, then sort." });
		expect(same.ok && same.data).toMatchObject({ version: 2, changed: false });
		const stale = await call({ op: "item.describe", item: "SHED-1", markdown: "Old", base: 0 });
		expect(stale.ok ? null : stale.code).toBe("description_conflict");

		const viewer = await call({ op: "item.describe", item: "SHED-1", markdown: "Mine now" }, hannah);
		expect(viewer.ok ? null : viewer.code).toBe("forbidden");
		expect((await call({ op: "item.show", item: "SHED-1" }, hannah)).ok).toBe(true);
		expect(((await call({ op: "item.show", item: "NOPE-9" })) as { code?: string }).code).toBe("item_not_found");
	});
});
