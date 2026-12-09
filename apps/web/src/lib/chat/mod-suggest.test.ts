import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import type { Preferences } from "@yard/shared/contract";
import "#lib/testing/runes.ts";
import type * as SuggestModule from "./mod-suggest.svelte.ts";

/*
 * "This could be a mod": the who/key line, the count, and Not now / Never kept per member by topic on the account
 * (the preferences are faked: each change is merged the way the account merges a section), and Make the mod opening
 * Make a mod in place with the card's text, name and whom it is for.
 */

const calls: { path: string; body?: unknown }[] = [];
const post = (path: string, init?: { body?: unknown }) => {
	calls.push({ path, body: init?.body });
	return Promise.resolve({ data: {}, response: { ok: true, status: 200 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET: post, POST: post, PUT: post, PATCH: post, DELETE: post }, ApiRequestError, settle, unwrap }));

let mod: typeof SuggestModule;
beforeAll(async () => {
	mod = await import("./mod-suggest.svelte.ts");
});

const NOW = Date.parse("2026-12-07T10:00:00Z");
const action = { kind: "mod" as const, name: "Stripe payouts", topic: "Payouts", what: "Show a payout card.", parts: ["chat card"], for: "org" as const, key: { name: "Stripe key", owner: "org" as const }, count: 3 };

function setup(canOrg = true) {
	let prefs: Preferences = {};
	const started: string[] = [];
	const opened: string[] = [];
	const state = new mod.ModSuggestions({
		workspaceId: () => "ws1",
		orgName: () => "Northport Studio",
		canOrg: () => canOrg,
		preferences: () => prefs,
		updatePreferences: (change) => (prefs = { ...prefs, modSuggest: { ...prefs.modSuggest, ...change.modSuggest } }),
		startChat: (text) => (started.push(text), Promise.resolve(null)),
		openMod: (id) => void opened.push(id),
		now: () => now,
	});
	let now = NOW;
	return { state, prefs: () => prefs, started, opened, at: (time: number) => (now = time) };
}

describe("the card's lines", () => {
	test("who gets it and whose key it uses", () => {
		expect(mod.forLine(action, "Northport Studio")).toEqual({ who: "Northport Studio", rest: "the Stripe key stays the org's, nobody sees it" });
		expect(mod.forLine({ for: "user", key: undefined }, null)).toEqual({ who: "you only", rest: null });
		expect(mod.forLine({ for: "org", key: { name: "token", owner: "user" } }, null)).toEqual({ who: "the org", rest: "the token stays yours, nobody sees it" });
	});

	test("how often it was asked", () => {
		expect(mod.countText(3)).toBe("3rd time this week");
		expect(mod.countText(2)).toBe("2nd time this week");
		expect(mod.countText(11)).toBe("11th time this week");
		expect(mod.countText(1)).toBeNull();
		expect(mod.countText(undefined)).toBeNull();
	});

	test("the topic is the one named, else the name, lowercase", () => {
		expect(mod.topicOf(action)).toBe("payouts");
		expect(mod.topicOf({ name: "Stripe payouts" })).toBe("stripe payouts");
	});
});

describe("Not now and Never", () => {
	test("Not now hides the topic for a week, then it comes back", () => {
		const { state, prefs, at } = setup();
		expect(state.hidden(action)).toBe(false);
		state.notNow(action);
		expect(prefs().modSuggest?.later?.payouts).toBe(new Date(NOW + mod.NOT_NOW_MS).toISOString());
		expect(state.hidden({ ...action, name: "Other name" })).toBe(true);
		at(NOW + mod.NOT_NOW_MS + 1);
		expect(state.hidden(action)).toBe(false);
	});

	test("Never hides it for good, once in the list", () => {
		const { state, prefs, at } = setup();
		state.never(action);
		state.never(action);
		expect(prefs().modSuggest?.never).toEqual(["payouts"]);
		at(NOW + 365 * 24 * 3600 * 1000);
		expect(state.hidden(action)).toBe(true);
		expect(state.hidden({ ...action, topic: "invoices" })).toBe(false);
	});

	test("an ended Not now is dropped when another is kept", () => {
		const { state, prefs, at } = setup();
		state.notNow(action);
		at(NOW + mod.NOT_NOW_MS + 1);
		state.notNow({ name: "Invoices" });
		expect(Object.keys(prefs().modSuggest?.later ?? {})).toEqual(["invoices"]);
	});
});

describe("Make the mod", () => {
	test("opens Make a mod in place, filled in, for whom the card says", async () => {
		const { state, started, opened } = setup();
		state.make(action, action.for, "m1:0");
		expect(state.from).toBe("m1:0");
		const model = state.making!;
		expect(model.what).toBe("Show a payout card.");
		expect(model.name).toBe("Stripe payouts");
		expect(model.forWhom).toBe("org");
		expect(await model.make()).toBe(true);
		expect(calls.at(-1)?.body).toMatchObject({ id: model.id, name: "Stripe payouts", home: "org" });
		expect(started).toHaveLength(1);
		expect(opened).toEqual([model.id]);
		state.close();
		expect(state.making).toBeNull();
	});

	test("an org mod becomes the workspace's for someone who is not an org admin", () => {
		const { state } = setup(false);
		state.make(action, "org");
		expect(state.making?.forWhom).toBe("workspace");
	});
});
