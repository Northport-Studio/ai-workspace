import { describe, expect, test } from "bun:test";
import { mayCall } from "../view/bind.ts";
import { agentNeeds, cliNeeds, grantedNeeds, guardedNeeds, isGuardedNeed, mayRead, needLabel, networkHosts, parseNeed, readKinds, reauthAsks, setupHost, setupNetworkNeeds } from "./needs.ts";

const oauth = (scopes: string[], scope: "person" | "org" = "person") => ({ authorize: "https://id.test/a", token: "https://id.test/t", clientId: "x", scopes, scope });

describe("cli needs", () => {
	test("a command's name, nothing else; each need reads as a sentence", () => {
		expect(parseNeed("cli: stripe")).toEqual({ type: "cli", name: "stripe", raw: "cli: stripe" });
		expect(parseNeed("cli: gcloud")).toMatchObject({ type: "cli", name: "gcloud" });
		for (const bad of ["cli: /usr/bin/git", "cli: git --help", "cli: ..", "cli: Stripe"]) expect(parseNeed(bad).type).toBe("unknown");
		expect(cliNeeds(["cli: stripe", "network: api.stripe.com", "cli: gh"])).toEqual(["stripe", "gh"]);
		expect(needLabel("cli: stripe")).toBe("Runs the stripe CLI");
		expect(needLabel("network: api.stripe.com")).toBe("Calls api.stripe.com");
		expect(needLabel("secret: STRIPE_KEY person")).toBe("Key STRIPE_KEY, each member's own");
		expect(needLabel("oauth: atlassian")).toBe("Signs in to atlassian");
		expect(needLabel("nonsense here")).toBe("nonsense here");
	});
});

describe("reauthAsks", () => {
	test("a new key of each member's own, a new sign-in, and a sign-in with more scopes; nothing for a new mod, the same access, or fewer scopes", () => {
		const before = { needs: ["secret: ORG_KEY"], oauth: { jira: oauth(["read:jira-work"]) } };
		const after = { needs: ["secret: ORG_KEY", "secret: MINE person", "secret: NEW_ORG org", "secret: OPT member-optional"], oauth: { jira: oauth(["read:jira-work", "write:jira-work"]), slack: oauth([]), admin: oauth(["x"], "org") } };
		expect(reauthAsks(before, after)).toEqual([
			{ name: "MINE", kind: "secret", scopes: [] },
			{ name: "OPT", kind: "secret", scopes: [] },
			{ name: "jira", kind: "oauth", scopes: ["write:jira-work"] },
			{ name: "slack", kind: "oauth", scopes: [] },
		]);
		const m = { needs: ["secret: MINE person"], oauth: { jira: oauth(["a", "b"]) } };
		expect(reauthAsks(null, m)).toEqual([]);
		expect(reauthAsks(m, m)).toEqual([]);
		expect(reauthAsks(m, { ...m, oauth: { jira: oauth(["a"]) } })).toEqual([]);
	});
});

describe("read, agent and core needs", () => {
	test("read: <kind> and agent: <name> parse; a mod reads its own kinds and the ones it lists", () => {
		expect(parseNeed("read: task")).toMatchObject({ type: "read", kind: "task" });
		expect(parseNeed("agent: local")).toMatchObject({ type: "agent", name: "local" });
		expect(readKinds(["read: task", "read: project", "core.task.create"])).toEqual(["task", "project"]);
		expect(agentNeeds(["agent: local"])).toEqual(["local"]);
		expect(mayRead("tickets", ["read: task"], "task")).toBe(true);
		expect(mayRead("tickets", ["read: task"], "project")).toBe(false);
		expect(mayRead("tickets", [], "tickets.note")).toBe(true);
		expect(mayRead("tickets", [], "jira.issue")).toBe(false);
		expect(needLabel("read: task")).toContain("task");
		expect(needLabel("agent: local")).toContain("local");
	});

	test("task and project actions must be listed; entity ones need not", () => {
		expect(mayCall("tickets", [], "core.task.create")).toBe(false);
		expect(mayCall("tickets", ["core.task.create"], "core.task.create")).toBe(true);
		expect(mayCall("tickets", [], "core.project.approve")).toBe(false);
		expect(mayCall("tickets", [], "core.entity.list")).toBe(true);
	});
});

describe("network: setup", () => {
	test("names a setup field's address, not a host", () => {
		expect(parseNeed("network: setup server.url")).toMatchObject({ type: "network", setup: { key: "server", input: "url" } });
		expect(parseNeed("network: setup server").type).toBe("unknown");
		expect(parseNeed("network: setup server.url extra").type).toBe("unknown");
		const needs = ["network: api.example.com", "network: setup server.url"];
		expect(networkHosts(needs)).toEqual(["api.example.com"]);
		expect(setupNetworkNeeds(needs)).toEqual([{ key: "server", input: "url" }]);
		expect(needLabel("network: setup server.url")).toContain("server");
	});

	test("the host of a typed address", () => {
		expect(setupHost("http://localhost:11434")).toBe("localhost:11434");
		expect(setupHost("localhost:1234/v1")).toBe("localhost:1234");
		expect(setupHost("https://llm.example.com")).toBe("llm.example.com");
		expect(setupHost("")).toBeNull();
		expect(setupHost("not an address")).toBeNull();
	});
});

describe("consent", () => {
	test("reading kinds, adding an agent and core actions on tasks and projects wait for an org admin; the rest do not", () => {
		expect(isGuardedNeed("read: task")).toBe(true);
		expect(isGuardedNeed("agent: local")).toBe(true);
		expect(isGuardedNeed("core.task.start")).toBe(true);
		expect(isGuardedNeed("core.project.reply")).toBe(true);
		expect(isGuardedNeed("network: *.example.test")).toBe(false);
		expect(isGuardedNeed("secret: KEY org")).toBe(false);
		const needs = ["read: task", "network: models.test", "core.task.create", "core.project.approve"];
		expect(guardedNeeds(needs)).toEqual(["read: task", "core.task.create", "core.project.approve"]);
		expect(grantedNeeds(needs, [])).toEqual(["network: models.test"]);
		expect(grantedNeeds(needs, ["read: task", "core.task.create"])).toEqual(["read: task", "network: models.test", "core.task.create"]);
	});
});
