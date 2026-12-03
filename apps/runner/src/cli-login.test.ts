/**
 * The `yard` CLI against a real API and runner: the device-code sign-in,
 * where the key ends up, and the workspace commands it unlocks.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

const CLI = join(import.meta.dir, "cli.ts");
let stack: TestStack;
let alex: Person;
let orgId: string;
let runnerId: string;
let wsId: string;
let home: string;

/** Runs `yard …` with its own config directory and the file credential store (this machine has no keychain to test). */
function yard(args: string[], options: { stdin?: string; env?: Record<string, string> } = {}) {
	const proc = Bun.spawn(["bun", CLI, ...args], {
		env: { ...process.env, YARD_CONFIG_DIR: home, YARD_CREDENTIAL_STORE: "file", YARD_API_KEY: "", ...options.env },
		stdin: options.stdin !== undefined ? new TextEncoder().encode(options.stdin) : "ignore",
		stdout: "pipe",
		stderr: "pipe",
	});
	let out = "";
	const reader = (async () => {
		for await (const chunk of proc.stdout) out += new TextDecoder().decode(chunk);
	})();
	return {
		out: () => out,
		done: async () => {
			const code = await proc.exited;
			await reader;
			return { code, out, err: await new Response(proc.stderr).text() };
		},
	};
}

beforeAll(async () => {
	home = mkdtempSync(join(tmpdir(), "yard-cli-"));
	stack = await bootStack();
	alex = await stack.signUp("alex@northport.dev", "Alex Kim");
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;
	({ runnerId } = await stack.startRunner(alex, orgId));
	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Asset library", runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 10_000, "workspace");
});
afterAll(() => stack.stop());

describe("the yard CLI", () => {
	test("yard login is yard connect: the code is confirmed in the browser (terminal only) and the key is kept in a file only its user can read", async () => {
		const login = yard(["login", "--server", stack.url, "--no-browser"]);
		await until(() => /Code\s+([A-Z0-9]{4}-[A-Z0-9]{4})/.test(login.out()), 10_000, "the code");
		const code = login.out().match(/Code\s+([A-Z0-9]{4}-[A-Z0-9]{4})/)![1]!;
		expect((await alex.request(`/v1/connect/${code}/approve`, { method: "POST", json: { runner: false } })).status).toBe(200);
		const result = await login.done();
		expect(result.code).toBe(0);
		expect(result.out).toContain("yard commands act as you");
		const file = join(home, "credentials.json");
		expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(Object.values(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>)[0]).toMatch(/^yard_pk_/);
		const keys = await alex.json<{ keys: { name: string }[] }>("/v1/me/api-keys");
		expect(keys.keys.some((k) => k.name.startsWith("yard on "))).toBe(true);

		const who = await yard(["whoami", "--json"]).done();
		expect(JSON.parse(who.out)).toMatchObject({ api: stack.url, user: { email: "alex@northport.dev" } });
	});

	test("workspace list, status, pull and push", async () => {
		const list = await yard(["workspace", "list", "--json"]).done();
		expect(list.code).toBe(0);
		expect((JSON.parse(list.out) as { slug: string }[]).map((w) => w.slug)).toContain("asset-library");
		expect((await yard(["workspace", "status", "asset-library"]).done()).out).toContain("Asset library (asset-library) · ready");

		await stack.api.deps.links.call(runnerId, "fs.write", { root: { workspaceId: wsId, scope: "workspace" }, path: "notes/plan.md", content: "# Plan\n", encoding: "utf8" });
		const into = mkdtempSync(join(tmpdir(), "yard-pull-"));
		expect((await yard(["workspace", "pull", "asset-library", "notes", "--to", into]).done()).code).toBe(0);
		expect(readFileSync(join(into, "plan.md"), "utf8")).toBe("# Plan\n");

		const local = mkdtempSync(join(tmpdir(), "yard-push-"));
		mkdirSync(join(local, "docs"));
		writeFileSync(join(local, "docs", "brief.md"), "the brief\n");
		writeFileSync(join(local, "image.bin"), Buffer.from([0, 1, 2]));
		const pushed = await yard(["workspace", "push", "asset-library", local, "incoming"]).done();
		expect(pushed.code).toBe(0);
		expect(pushed.err).toContain("skipped incoming/image.bin");
		const read = await stack.api.deps.links.call(runnerId, "fs.read", { root: { workspaceId: wsId, scope: "workspace" }, path: "incoming/docs/brief.md" });
		expect(read.content).toBe("the brief\n");
	});

	test("the terminal socket takes a write key (yard workspace shell) and refuses a read-only one", async () => {
		const open = (key: string, id: string) =>
			new Promise<boolean>((resolve) => {
				const ws = new WebSocket(`${stack.url.replace("http", "ws")}/ws/terminals/${id}?cols=80&rows=24`, { headers: { authorization: `Bearer ${key}` } } as never);
				ws.addEventListener("open", () => {
					resolve(true);
					ws.close();
				});
				ws.addEventListener("error", () => resolve(false));
				ws.addEventListener("close", () => resolve(false));
			});
		const term = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/terminals`, { json: {} });
		const write = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "shell", scopes: ["read", "write"] } })).secret;
		const read = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "look only", scopes: ["read"] } })).secret;
		expect(await open(write, term.id)).toBe(true);
		expect(await open(read, term.id)).toBe(false);
		expect(await open("yard_pk_not_a_key", term.id)).toBe(false);
	});

	test("a read-only key cannot push, and says why; logout revokes the key", async () => {
		const readKey = (await alex.json<{ secret: string }>("/v1/me/api-keys", { json: { name: "read only", scopes: ["read"] } })).secret;
		const local = join(mkdtempSync(join(tmpdir(), "yard-ro-")), "x.md");
		writeFileSync(local, "x");
		const refused = await yard(["workspace", "push", "asset-library", local], { env: { YARD_API_KEY: readKey } }).done();
		expect(refused.code).toBe(1);
		expect(refused.err).toContain("`write` scope");

		const out = await yard(["logout"]).done();
		expect(out.code).toBe(0);
		const keys = await alex.json<{ keys: { name: string }[] }>("/v1/me/api-keys");
		expect(keys.keys.some((k) => k.name.startsWith("yard CLI on "))).toBe(false);
		expect((await yard(["whoami"]).done()).code).toBe(1);
	});
});
