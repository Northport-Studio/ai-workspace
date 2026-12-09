import { describe, expect, test } from "bun:test";
import { cliNeeds, needLabel, parseNeed, reauthAsks } from "./needs.ts";

const oauth = (scopes: string[], scope: "person" | "org" = "person") => ({ authorize: "https://id.test/a", token: "https://id.test/t", clientId: "x", scopes, scope });

describe("cli needs", () => {
	test("a command's name, nothing else", () => {
		expect(parseNeed("cli: stripe")).toEqual({ type: "cli", name: "stripe", raw: "cli: stripe" });
		expect(parseNeed("cli: gcloud")).toMatchObject({ type: "cli", name: "gcloud" });
		for (const bad of ["cli: /usr/bin/git", "cli: git --help", "cli: ..", "cli: Stripe"]) expect(parseNeed(bad).type).toBe("unknown");
		expect(cliNeeds(["cli: stripe", "network: api.stripe.com", "cli: gh"])).toEqual(["stripe", "gh"]);
	});

	test("each need reads as a sentence", () => {
		expect(needLabel("cli: stripe")).toBe("Runs the stripe CLI");
		expect(needLabel("network: api.stripe.com")).toBe("Calls api.stripe.com");
		expect(needLabel("secret: STRIPE_KEY person")).toBe("Key STRIPE_KEY, each member's own");
		expect(needLabel("oauth: atlassian")).toBe("Signs in to atlassian");
		expect(needLabel("nonsense here")).toBe("nonsense here");
	});
});

describe("reauthAsks", () => {
	test("a new key of each member's own, a new sign-in, and a sign-in with more scopes", () => {
		const before = { needs: ["secret: ORG_KEY"], oauth: { jira: oauth(["read:jira-work"]) } };
		const after = { needs: ["secret: ORG_KEY", "secret: MINE person", "secret: NEW_ORG org", "secret: OPT member-optional"], oauth: { jira: oauth(["read:jira-work", "write:jira-work"]), slack: oauth([]), admin: oauth(["x"], "org") } };
		expect(reauthAsks(before, after)).toEqual([
			{ name: "MINE", kind: "secret", scopes: [] },
			{ name: "OPT", kind: "secret", scopes: [] },
			{ name: "jira", kind: "oauth", scopes: ["write:jira-work"] },
			{ name: "slack", kind: "oauth", scopes: [] },
		]);
	});

	test("nothing for a new mod, the same access, or fewer scopes", () => {
		const m = { needs: ["secret: MINE person"], oauth: { jira: oauth(["a", "b"]) } };
		expect(reauthAsks(null, m)).toEqual([]);
		expect(reauthAsks(m, m)).toEqual([]);
		expect(reauthAsks(m, { ...m, oauth: { jira: oauth(["a"]) } })).toEqual([]);
	});
});
