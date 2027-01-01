/** Old identifiers (plan D, DM4): resolved inside one org only; a current identifier beats an alias; the newest alias wins. */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, type TestApp, type TestUser } from "../testing/harness.ts";
import { addAliases, resolveAlias } from "./aliases.ts";

let t: TestApp;
let owner: TestUser;
let stranger: TestUser;
let orgId: string;
let otherOrg: string;
let ws: string;
let ws2: string;
let foreignWs: string;
beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@alias.dev");
	stranger = await t.signUp("stranger@elsewhere.dev");
	orgId = await t.createOrg(owner, "Alias");
	otherOrg = await t.createOrg(stranger, "Elsewhere");
	ws = await t.addWorkspace(orgId, owner, { slug: "atlas", name: "Atlas" });
	ws2 = await t.addWorkspace(orgId, owner, { slug: "maps", name: "Maps" });
	foreignWs = await t.addWorkspace(otherOrg, stranger, { slug: "secret-plans", name: "Secret plans" });
});
afterAll(() => t.close());

describe("resolve", () => {
	test("an alias resolves, with where it opens", async () => {
		await addAliases(t.deps.db, [{ orgId, kind: "workspace_slug", oldValue: "old-atlas", targetKind: "project", targetId: ws }]);
		const res = await owner.get(`/v1/orgs/${orgId}/resolve?kind=workspace_slug&value=old-atlas`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as { target: { kind: string; id: string; path: string | null }; href: string };
		expect(body.target).toEqual({ kind: "project", id: ws, path: null });
		expect(body.href).toBe("/alias/w/atlas");
	});

	test("another org's identifiers are a 404, as if they did not exist", async () => {
		await addAliases(t.deps.db, [{ orgId: otherOrg, kind: "workspace_slug", oldValue: "leaked", targetKind: "project", targetId: foreignWs }]);
		// The caller's org does not have it.
		expect((await owner.get(`/v1/orgs/${orgId}/resolve?kind=workspace_slug&value=secret-plans`)).status).toBe(404);
		expect((await owner.get(`/v1/orgs/${orgId}/resolve?kind=workspace_slug&value=leaked`)).status).toBe(404);
		// The other org itself: not a member.
		const res = await owner.get(`/v1/orgs/${otherOrg}/resolve?kind=workspace_slug&value=secret-plans`);
		expect(res.status).toBe(404);
		expect(((await res.json()) as { code: string }).code).toBe("org_not_found");
		// A project of another org as the scope.
		expect((await owner.get(`/v1/orgs/${orgId}/resolve?kind=container_slug&value=x&project=${foreignWs}`)).status).toBe(404);
		expect(await resolveAlias(t.deps.db, orgId, "workspace_slug", "leaked")).toBeNull();
	});

	test("a current identifier beats an alias for the same value", async () => {
		// `maps` is ws2's slug now; an alias that says it was ws's loses.
		await addAliases(t.deps.db, [{ orgId, kind: "workspace_slug", oldValue: "maps", targetKind: "project", targetId: ws }]);
		expect((await resolveAlias(t.deps.db, orgId, "workspace_slug", "maps"))?.id).toBe(ws2);
	});

	test("the newest alias wins", async () => {
		await addAliases(t.deps.db, [{ orgId, kind: "conversation_id", oldValue: "cnv_gone", targetKind: "conversation", targetId: "cnv_first" }]);
		await addAliases(t.deps.db, [{ orgId, kind: "conversation_id", oldValue: "cnv_gone", targetKind: "conversation", targetId: "cnv_second" }]);
		expect((await resolveAlias(t.deps.db, orgId, "conversation_id", "cnv_gone"))?.id).toBe("cnv_second");
	});

	test("nothing known is a 404", async () => {
		expect((await owner.get(`/v1/orgs/${orgId}/resolve?kind=task_id&value=tsk_nope`)).status).toBe(404);
	});
});
