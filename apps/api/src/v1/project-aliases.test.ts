/**
 * A `/v1/projects/{ws}/…` alias (project-aliases.ts) is the route it aliases under another name: the same answer, the
 * same refusals for people and API keys, the same params. The web app and the CLI call the alias; old clients keep
 * the workspace path.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createTestApp, json, type TestApp, type TestUser } from "../testing/harness.ts";
import { projectAliasOf } from "./project-aliases.ts";

let t: TestApp;
let owner: TestUser;
let outsider: TestUser;
let wsId: string;

const withKey = (key: string, path: string, init: { method?: string; json?: unknown } = {}) =>
	t.request(path, { method: init.method ?? "GET", json: init.json, origin: null, headers: { authorization: `Bearer ${key}` } });
/** Status and error code of one call. */
const answer = async (res: Response | Promise<Response>) => {
	const r = await res;
	return [r.status, r.ok ? null : (await json<{ code?: string }>(r)).code ?? null];
};
const both = (rest: string) => [`/v1/workspaces/${wsId}/${rest}`, `/v1/projects/${wsId}/${rest}`] as const;

beforeAll(async () => {
	t = await createTestApp();
	owner = await t.signUp("owner@northport.dev", "Owner");
	const orgId = await t.createOrg(owner, "Northport");
	outsider = await t.signUp("outsider@elsewhere.dev");
	wsId = await t.addWorkspace(orgId, owner);
});
afterAll(() => t.close());

describe("/v1/projects aliases", () => {
	test("only the listed families have an alias, never a path an API-key rule names", () => {
		expect(projectAliasOf("/workspaces/{ws}/git/status")).toBe("/projects/{ws}/git/status");
		expect(projectAliasOf("/v1/workspaces/{ws}/repos/{id}/branches")).toBe("/v1/projects/{ws}/repos/{id}/branches");
		for (const path of ["/workspaces/{ws}/share", "/workspaces/{ws}/docs/{doc}/share", "/workspaces/{ws}/agent-accounts", "/workspaces/{ws}/mods/{mod}/oauth", "/workspaces/{ws}/chat", "/workspaces/{ws}/chat-logs", "/workspaces/{ws}/repo-access-requests", "/workspaces/{ws}/file"]) {
			expect([path, projectAliasOf(path)]).toEqual([path, null]);
		}
	});

	test("a person gets the same answer on both paths, and a stranger the same 404", async () => {
		for (const rest of ["chats", "repos", "chats?doc=none"]) {
			const [old, alias] = both(rest);
			const a = await owner.get(old);
			const b = await owner.get(alias);
			expect([rest, a.status, b.status]).toEqual([rest, 200, 200]);
			expect(await b.json()).toEqual(await a.json());
			expect(await answer(outsider.get(alias))).toEqual(await answer(outsider.get(old)));
			expect(await answer(t.request(alias))).toEqual(await answer(t.request(old)));
		}
		// Params are read the same: a bad query is refused alike.
		const [old, alias] = both("chats?doc=nope");
		expect(await answer(owner.get(alias))).toEqual(await answer(owner.get(old)));
		const made = await json<{ id: string }>(owner.post(both("chats")[1], { title: "From the alias" }));
		expect((await json<{ chats: { id: string }[] }>(owner.get(both("chats")[0]))).chats.map((c) => c.id)).toContain(made.id);
	});

	test("an API key is let in and refused alike on both paths", async () => {
		const res = await owner.post("/v1/me/api-keys", { name: "reading", scopes: ["read"] });
		const { secret } = await json<{ secret: string }>(res);
		for (const [old, alias] of [both("chats"), both("repos")]) {
			expect(await answer(withKey(secret, alias))).toEqual([200, null]);
			expect(await answer(withKey(secret, old))).toEqual([200, null]);
		}
		const [old, alias] = both("chats");
		const write = await answer(withKey(secret, alias, { method: "POST", json: { title: "x" } }));
		expect(write).toEqual([403, "key_scope"]);
		expect(await answer(withKey(secret, old, { method: "POST", json: { title: "x" } }))).toEqual(write);
	});
});
