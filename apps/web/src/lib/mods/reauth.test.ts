import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, beforeEach, describe, expect, mock, test } from "bun:test";
import type { ModReauthDto, ModSetupDto } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import { needsYouRows } from "#lib/workspace/home-lists.ts";
import type * as ReauthModule from "./reauth.svelte.ts";
import type * as SetupModule from "./mod-setup.svelte.ts";

/*
 * Signing in again after a change of a mod asked for more: what it asks in words, Re-authorise mine on setup and the
 * Keys tab (a key: its step; a sign-in: Connect), a saved key clearing it, and Home's Needs you row. The API is faked.
 */

const calls: { method: string; path: string; body?: unknown }[] = [];
let answers: Record<string, unknown> = {};
const answer = (method: string) => (path: string, init?: { body?: unknown }) => {
	calls.push({ method, path, body: init?.body });
	const data = answers[`${method} ${path}`];
	return Promise.resolve(data === undefined ? { error: { error: "not here", message: "Not here" }, response: { ok: false, status: 404 } } : { data, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: answer("GET"), POST: answer("POST"), PUT: answer("PUT"), PATCH: answer("PATCH"), DELETE: answer("DELETE") }, ApiRequestError, settle, unwrap }));

let R: typeof ReauthModule;
let ModSetupState: typeof SetupModule.ModSetupState;
beforeAll(async () => {
	R = await import("./reauth.svelte.ts");
	({ ModSetupState } = await import("./mod-setup.svelte.ts"));
});
beforeEach(() => {
	calls.length = 0;
	answers = {};
});

const REAUTH: ModReauthDto = {
	modId: "payouts",
	asks: [
		{ name: "STRIPE_KEY", kind: "secret", scopes: [], setupStep: 2 },
		{ name: "atlassian", kind: "oauth", scopes: ["write:jira-work"], setupStep: null },
	],
	mine: ["STRIPE_KEY", "atlassian"],
	since: "2026-12-07T10:00:00Z",
	done: 0,
	members: 3,
};
const SETUP: ModSetupDto = { steps: [], secrets: [], networks: [], rateLimitedUntil: null, problems: [], oauth: [], answers: {} };

describe("re-authorise: words", () => {
	test("each ask, and how many members are done", () => {
		expect(REAUTH.asks.map(R.reauthText)).toEqual(["your own STRIPE_KEY", "atlassian: write:jira-work"]);
		expect(R.reauthText({ name: "github", kind: "oauth", scopes: [] })).toBe("sign in to github");
		expect(R.reauthCount(REAUTH)).toBe("0 of 3 members re-authorised");
		expect(R.reauthCount({ done: 0, members: 1 })).toBeNull();
	});

	test("the next ask is the caller's first not given yet", () => {
		expect(R.nextAsk(REAUTH)?.name).toBe("STRIPE_KEY");
		expect(R.nextAsk({ ...REAUTH, mine: ["atlassian"] })?.name).toBe("atlassian");
		expect(R.nextAsk({ ...REAUTH, mine: [] })).toBeNull();
		expect(R.nextAsk(null)).toBeNull();
	});
});

describe("re-authorise: setup", () => {
	test("setup loads what waits; Re-authorise mine points at the key's step; saving it reads again", async () => {
		answers["GET /v1/workspaces/{ws}/mods/{mod}/setup"] = SETUP;
		answers["GET /v1/workspaces/{ws}/mods/{mod}/webhooks"] = { webhooks: [] };
		answers["GET /v1/workspaces/{ws}/mods/{mod}/reauth"] = REAUTH;
		const model = new ModSetupState("ws_1", "payouts");
		await model.load();
		expect(model.reauth?.mine).toEqual(["STRIPE_KEY", "atlassian"]);

		expect(await model.reauthorise()).toBe(2);
		expect(model.focus).toBe(2);

		answers["PUT /v1/workspaces/{ws}/mods/{mod}/secrets/{name}"] = SETUP;
		answers["GET /v1/workspaces/{ws}/mods/{mod}/reauth"] = { ...REAUTH, mine: ["atlassian"] };
		model.type("STRIPE_KEY", "sk_test_1");
		await model.saveSecret("STRIPE_KEY", "person");
		expect(calls.filter((c) => c.path.endsWith("/reauth"))).toHaveLength(2);
		expect(model.reauth?.mine).toEqual(["atlassian"]);
	});

	test("a reauth that cannot be read shows nothing", async () => {
		answers["GET /v1/workspaces/{ws}/mods/{mod}/setup"] = SETUP;
		answers["GET /v1/workspaces/{ws}/mods/{mod}/webhooks"] = { webhooks: [] };
		const model = new ModSetupState("ws_1", "payouts");
		await model.load();
		expect(model.reauth).toBeNull();
		expect(await model.reauthorise()).toBeNull();
	});
});

describe("re-authorise: Home", () => {
	test("the list loads, and each mod is a Needs you row to its Keys tab", async () => {
		answers["GET /v1/workspaces/{ws}/mod-reauth"] = { items: [{ modId: "payouts", name: "Stripe payouts", asks: ["STRIPE_KEY"], since: "2026-12-07T10:00:00Z" }] };
		const list = new R.ModReauthListState();
		await list.load("ws_1");
		const opened: string[] = [];
		const rows = needsYouRows([], { project: (s) => `/o/w/x/c/${s}`, mod: (id) => `/o/w/x/mods/${id}` }, (href) => opened.push(href), [], list.items);
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ label: "Stripe payouts", href: "/o/w/x/mods/payouts?tab=keys", status: { label: "Sign in again", tone: "warn" }, action: { label: "Re-authorise" } });
		rows[0]!.action!.onclick();
		expect(opened).toEqual(["/o/w/x/mods/payouts?tab=keys"]);
	});

	test("a list that cannot be read is empty", async () => {
		const list = new R.ModReauthListState();
		await list.load("ws_1");
		expect(list.items).toEqual([]);
	});
});
