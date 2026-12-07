import { ApiRequestError, settle, unwrap } from "@yard/shared/client";
// @ts-expect-error The web app's TypeScript program does not load bun's types; `bun test` provides this module.
import { beforeAll, describe, expect, mock, test } from "bun:test";
import "#lib/testing/runes.ts";
import type * as PanelModule from "./doc-block-panel.svelte.ts";

/* The side panel of a mod block in a doc: what it says about the block, and the mod's keys loaded once. */

let gets = 0;
let setup: unknown = { secrets: [{ name: "STRIPE_KEY", scope: "org", forOrg: true, forMe: false, ready: true, setupStep: 1 }] };
const GET = () => {
	gets++;
	return Promise.resolve(setup ? { data: setup, response: { ok: true, status: 200 } } : { error: { error: "not here", code: "not_found" }, response: { ok: false, status: 404 } });
};
mock.module("#lib/api.ts", () => ({ api: { GET }, ApiRequestError, settle, unwrap }));

let panel: typeof PanelModule;
beforeAll(async () => {
	panel = await import("./doc-block-panel.svelte.ts");
});

describe("a mod block's facts", () => {
	test("names its mod, what it reads and what it sends", () => {
		const facts = panel.blockFacts("stripe/payments", "", { title: "Recent payments", data: { rows: { action: "stripe.payments" }, limit: { value: 3 } } });
		expect(facts).toEqual({ mod: "stripe", title: "Recent payments", reads: "Live · reads the mod's actions, fixed values", sends: ["rows", "limit"], runsActions: true });
	});

	test("a view not installed here still names its mod, by the block", () => {
		const facts = panel.blockFacts("crm/pipeline", "Pipeline", null);
		expect(facts.mod).toBe("crm");
		expect(facts.title).toBe("Pipeline");
		expect(panel.fallbackText(facts)).toContain("the crm mod, which you cannot use here");
	});

	test("whose key, by the secret's scope", () => {
		expect(panel.keyOwner({ scope: "org" })).toBe("Org");
		expect(panel.keyOwner({ scope: "person" })).toBe("Each reader's own");
		expect(panel.keyOwner({ scope: "member-optional" })).toBe("Yours, else the org's");
	});
});

describe("the mod's keys", () => {
	test("load once per mod, and a failure says it could not be read", async () => {
		const keys = new panel.ModKeys();
		await keys.load("ws1", "stripe");
		await keys.load("ws1", "stripe");
		expect(gets).toBe(1);
		const found = keys.of("ws1", "stripe");
		expect(found && !found.loading && found.secrets?.[0]?.name).toBe("STRIPE_KEY");
		setup = null;
		await keys.load("ws1", "crm");
		const missing = keys.of("ws1", "crm");
		expect(missing && !missing.loading && missing.secrets).toBeNull();
	});
});
