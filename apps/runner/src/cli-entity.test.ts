/**
 * `yard entity list|get|set|delete` against a real API: a store entity is made, changed and deleted from a terminal;
 * a channel and a cron monitor are listed through their adapters and refused for `set` (they change where they live).
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const CLI = join(import.meta.dir, "cli.ts");
let stack: TestStack;
let alex: Person;
let wsId: string;
let key: string;
let home: string;

async function yard(args: string[], env: Record<string, string> = {}) {
	const proc = Bun.spawn(["bun", CLI, ...args, "--server", stack.url], {
		env: { ...process.env, YARD_CONFIG_DIR: home, YARD_CREDENTIAL_STORE: "file", YARD_API_KEY: key, YARD_WORKSPACE: "", ...env },
		stdin: "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
	return { code, out, err };
}

beforeAll(async () => {
	home = mkdtempSync(join(tmpdir(), "yard-entity-"));
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	const orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	const { runnerId } = await stack.startRunner(alex, orgId);
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Growth", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
	key = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "entity cli", scopes: ["read", "write"] } })).secret;
});
afterAll(() => stack.stop());

describe("yard entity", () => {
	test("list, get, set and delete a store entity; adapters' entities are listed and changed where they live", async () => {
		const made = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/entities`, { json: { kind: "stat", components: { Title: { text: "Weekly signups" }, Status: { state: "draft" } } } });
		const channel = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/conversations`, { json: { kind: "channel", name: "growth-team" } });

		const listed = await yard(["entity", "list", "--workspace", "growth"]);
		expect(listed.code).toBe(0);
		expect(listed.out).toContain(made.id);
		expect(listed.out).toContain("Weekly signups");
		expect(listed.out).toContain(`conversation:${channel.id}`);

		// Inside a box the workspace comes from $YARD_WORKSPACE; --kind narrows.
		const stats = await yard(["entity", "list", "--kind", "stat", "--json"], { YARD_WORKSPACE: wsId });
		expect(stats.code).toBe(0);
		expect((JSON.parse(stats.out) as { entities: { id: string }[] }).entities.map((e) => e.id)).toEqual([made.id]);

		const got = await yard(["entity", "get", made.id, "--workspace", "growth"]);
		expect(got.out).toContain(`${made.id}  (stat, from store)`);
		expect(got.out).toContain('Title          {"text":"Weekly signups"}');

		const set = await yard(["entity", "set", made.id, "Status", '{"state":"done"}', "--workspace", "growth"]);
		expect(set.code).toBe(0);
		expect(set.out).toContain("Status is now version 2");
		expect((await alex.json<{ components: { Status: { data: unknown } } }>(`/v1/workspaces/${wsId}/entities/${made.id}`)).components.Status.data).toEqual({ state: "done" });

		const stale = await yard(["entity", "set", made.id, "Status", '{"state":"draft"}', "--version", "1", "--workspace", "growth"]);
		expect(stale.code).toBe(1);
		expect(stale.err).toContain("yard entity get");
		expect((await yard(["entity", "set", made.id, "Status", "not json", "--workspace", "growth"])).err).toContain("is not JSON");
		expect((await yard(["entity", "set", made.id, "Status", '{"tone":"loud"}', "--workspace", "growth"])).code).toBe(1);

		const refused = await yard(["entity", "set", `conversation:${channel.id}`, "Title", '{"text":"x"}', "--workspace", "growth"]);
		expect(refused.code).toBe(1);
		expect(refused.err).toContain("changed on its own page");

		const deleted = await yard(["entity", "delete", made.id, "--workspace", "growth"]);
		expect(deleted.code).toBe(0);
		expect(deleted.out).toContain(`deleted ${made.id}`);
		const gone = await yard(["entity", "get", made.id, "--workspace", "growth"]);
		expect(gone.code).toBe(1);
		expect(gone.err).toContain("404");

		const lost = await yard(["entity", "list"]);
		expect(lost.code).toBe(1);
		expect(lost.err).toContain("which workspace?");
		expect((await yard(["entity"])).out).toContain("yard entity list");
	}, 90_000);
});
