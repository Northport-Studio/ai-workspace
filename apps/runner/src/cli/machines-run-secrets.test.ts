/**
 * O28–O30: `yard machines`, `yard run --on`, `yard secrets` and `yard.toml` `[runs]`. The API is a stand-in: these
 * check what the commands send, print and decide, not the API.
 */
import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { MachineRow, RemoteRunLog } from "@yard/shared/contract";
import { generateKeyPair, open, sealedAad } from "@yard/shared/vault";
import { loadRunConfig, parseYardToml } from "../config/yard-toml.ts";
import type { Session } from "./api.ts";
import { machineLine, machinesCommand, problemsOf, redeemCode } from "./machines.ts";
import { pickMachine, planFrom, type RunDeps, runOn, shellJoin } from "./run.ts";
import { secretsCommand } from "./secrets.ts";

const GB = 1024 ** 3;
const row = (over: Partial<MachineRow> = {}): MachineRow => ({
	id: "rnr_box",
	name: "box-eu",
	kind: "box",
	scope: "org",
	owner: null,
	online: true,
	status: "online",
	primary: true,
	mode: "full",
	disk: { totalBytes: 500 * GB, freeBytes: 200 * GB, reportedAt: "2026-12-01T00:00:00Z" },
	keepProjectIds: [],
	region: null,
	version: "0.71.0",
	lastSeenAt: null,
	canManage: true,
	...over,
});

let argv: string[];
let logs: string[];
const realLog = console.log;
const realError = console.error;
beforeEach(() => {
	argv = process.argv;
	logs = [];
	console.log = (...a: unknown[]) => void logs.push(a.join(" "));
	console.error = (...a: unknown[]) => void logs.push(a.join(" "));
});
afterEach(() => {
	process.argv = argv;
	console.log = realLog;
	console.error = realError;
});
const setArgv = (...args: string[]) => (process.argv = ["bun", "yard", ...args]);

/** A session whose typed client answers from `routes` and records what it was sent. */
function fakeSession(routes: Record<string, unknown>, sent: { method: string; path: string; body: unknown }[] = []): Session {
	const answer = (method: string) => async (path: string, init?: { body?: unknown }) => {
		sent.push({ method, path, body: init?.body });
		const data = routes[`${method} ${path}`];
		return data === undefined ? { error: { code: "not_found", message: "nothing here" }, response: new Response(null, { status: 404 }) } : { data, response: new Response(null, { status: 200 }) };
	};
	const client = { GET: answer("GET"), PUT: answer("PUT"), POST: answer("POST"), PATCH: answer("PATCH"), DELETE: answer("DELETE") };
	return { apiUrl: "http://api.test", key: "k", client: client as never, raw: async () => new Response(null), org: "studio" };
}

describe("yard machines", () => {
	test("list lines and problems", () => {
		expect(machineLine(row())).toContain("Full copy");
		expect(machineLine(row({ kind: "phone", mode: "runner_only" }))).toContain("upload source");
		expect(problemsOf(row())).toEqual([]);
		expect(problemsOf(row({ online: false, status: "offline" }))[0]).toContain("offline");
		expect(problemsOf(row({ status: "stopped", disk: { totalBytes: 500 * GB, freeBytes: 5 * GB, reportedAt: "" } }))[0]).toContain("stopped taking copies");
	});

	test("add redeems the code and hands the setup token to runner up in its environment, not argv", async () => {
		const posted: { url: string; body: unknown }[] = [];
		const fetcher = (async (url: string, init: RequestInit) => {
			posted.push({ url, body: JSON.parse(String(init.body)) });
			return Response.json({ runnerId: "rnr_new", name: "render-01", org: "studio", setupToken: "yrs_secret_setup", server: "http://api.test" });
		}) as unknown as typeof fetch;
		let upEnv: Record<string, string> = {};
		setArgv("machines", "add", "render-01", "--code", "ymc_abc12345", "--region", "eu", "--server", "http://api.test");
		const code = await machinesCommand({ session: async () => fakeSession({}), fetch: fetcher, runUp: async (_s, env) => ((upEnv = env), 0), say: (l) => logs.push(l) });
		expect(code).toBe(0);
		expect(posted[0]).toEqual({ url: "http://api.test/v1/machine-codes/redeem", body: { code: "ymc_abc12345", name: "render-01", region: "eu" } });
		expect(upEnv.RUNNER_TOKEN).toBe("yrs_secret_setup");
		expect(logs.join("\n")).not.toContain("yrs_secret_setup");
	});

	test("a refused code says why", async () => {
		const fetcher = (async () => Response.json({ code: "code_invalid", message: "This code is not valid." }, { status: 404 })) as unknown as typeof fetch;
		await expect(redeemCode({ fetch: fetcher }, "http://api.test", { code: "ymc_used_code", name: "x" })).rejects.toThrow("This code is not valid.");
	});

	test("check fails for an offline machine, json lists it", async () => {
		setArgv("machines", "check", "box-eu", "--json");
		const said: string[] = [];
		const s = fakeSession({ "GET /v1/orgs/{org}/machines": { machines: [row({ online: false, status: "offline" })] } });
		const code = await machinesCommand({ session: async () => s, fetch, runUp: async () => 0, say: (l) => said.push(l) });
		expect(code).toBe(1);
		expect(JSON.parse(said[0]!)).toMatchObject({ ok: false, machines: [{ name: "box-eu", online: false }] });
	});
});

describe("yard.toml [runs]", () => {
	test("parses the table and refuses unknown keys", () => {
		expect(parseYardToml(`[runs]\ndefault = "box-eu"\nfallback = "none"\nmax_minutes = 30\n[runs.tests]\non = "remote_box"\n`)).toEqual({ ok: true, runs: { default: "box-eu", fallback: "none", max_minutes: 30, tests: { on: "remote_box" } } });
		expect(parseYardToml(`[other]\nx = 1\n`)).toEqual({ ok: true, runs: null });
		const bad = parseYardToml(`[runs]\ndefualt = "x"\n`);
		expect(bad.ok).toBe(false);
		expect(parseYardToml(`[runs\n`).ok).toBe(false);
	});

	test("the plan: --on, then [runs.tests] on for --tests, then [runs] default", () => {
		const dir = mkdtempSync(join(tmpdir(), "yard-toml-"));
		try {
			writeFileSync(join(dir, "yard.toml"), `[runs]\ndefault = "box-eu"\nmax_minutes = 10\n[runs.tests]\non = "mac-mini"\n`);
			expect(loadRunConfig(dir).ok).toBe(true);
			setArgv("run", "--", "bun", "test");
			expect(planFrom(process.argv, dir, {})).toMatchObject({ target: "box-eu", maxMinutes: 10, command: ["bun", "test"], container: null });
			setArgv("run", "--tests", "--", "bun", "test");
			expect(planFrom(process.argv, dir, { YARD_CONTAINER: "ctr_1" })).toMatchObject({ target: "mac-mini", container: "ctr_1" });
			setArgv("run", "--on", "local", "--", "ls");
			expect(planFrom(process.argv, dir, {}).target).toBe("local");
			setArgv("run", "--fallback", "none", "--max-minutes", "5", "--", "ls");
			expect(planFrom(process.argv, dir, {})).toMatchObject({ fallback: "none", maxMinutes: 5 });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

describe("yard run --on", () => {
	const done = (over: Partial<RemoteRunLog["run"]> = {}): RemoteRunLog => ({ run: { state: "passed", exitCode: 0, error: null, ...over } as RemoteRunLog["run"], lines: ["ok"], total: 1 });
	function deps(machines: () => MachineRow[], log: RemoteRunLog = done()) {
		let clock = 0;
		const said: string[] = [];
		const calls: string[] = [];
		const d: RunDeps = {
			machines: async () => machines(),
			choose: async (_c, id) => void calls.push(`choose ${id}`),
			start: async (_c, command, timeout) => (calls.push(`start ${command} ${timeout ?? ""}`.trim()), { id: "rrn_1" }),
			poll: async () => log,
			local: async (command) => (calls.push(`local ${command.join(" ")}`), 0),
			sleep: async (ms) => void (clock += ms),
			now: () => clock,
			say: (l) => said.push(l),
		};
		return { d, said, calls };
	}

	test("quotes a command for the remote shell", () => {
		expect(shellJoin(["bun", "test", "a b", "it's"])).toBe(`bun test 'a b' 'it'\\''s'`);
	});

	test("remote_box picks an online box", () => {
		expect(pickMachine([row({ id: "a", online: false }), row({ id: "b" })], "remote_box")?.id).toBe("b");
	});

	test("an online machine runs it, with max_minutes as the timeout", async () => {
		const { d, calls, said } = deps(() => [row()]);
		expect(await runOn(d, { target: "box-eu", fallback: undefined, maxMinutes: 15, command: ["bun", "test"], container: "ctr_1" })).toBe(0);
		expect(calls).toEqual(["choose rnr_box", "start bun test 15"]);
		expect(said).toContain("ok");
	});

	test("a sleeping box: Waiting for box, then Box unreachable after 5 minutes, then here", async () => {
		const { d, calls, said } = deps(() => [row({ online: false, status: "offline" })]);
		expect(await runOn(d, { target: "box-eu", fallback: "local", command: ["make"], container: "ctr_1" })).toBe(0);
		expect(said[0]).toStartWith("Waiting for box");
		expect(said.some((l) => l.startsWith("Box unreachable"))).toBe(true);
		expect(calls.at(-1)).toBe("local make");
	});

	test("fallback none fails instead", async () => {
		const { d, calls } = deps(() => [row({ online: false, status: "offline" })]);
		expect(await runOn(d, { target: "box-eu", fallback: "none", command: ["make"], container: "ctr_1" })).toBe(1);
		expect(calls.some((c) => c.startsWith("local"))).toBe(false);
	});

	test("a box that wakes in time runs it there", async () => {
		let n = 0;
		const { d, calls } = deps(() => [row({ online: ++n > 2 })]);
		expect(await runOn(d, { target: "box-eu", fallback: "local", command: ["make"], container: "ctr_1" })).toBe(0);
		expect(calls.at(-1)).toBe("start make");
	});

	test("a run stopped at max_minutes says Over run-minutes", async () => {
		const { d, said } = deps(() => [row()], done({ state: "error", exitCode: null, error: "Over run-minutes" }));
		expect(await runOn(d, { target: "box-eu", fallback: "local", maxMinutes: 1, command: ["make"], container: "ctr_1" })).toBe(1);
		expect(said.some((l) => l.startsWith("Over run-minutes"))).toBe(true);
	});

	test("local runs here without the API", async () => {
		const { d, calls } = deps(() => {
			throw new Error("no API for a local run");
		});
		expect(await runOn(d, { target: null, fallback: undefined, command: ["ls"], container: null })).toBe(0);
		expect(calls).toEqual(["local ls"]);
	});
});

describe("yard secrets", () => {
	const VALUE = "sk_live_never_in_argv_or_logs";

	test("set seals the value here; it is in neither argv, the logs nor the request", async () => {
		const pair = await generateKeyPair();
		const vault = { id: "vlt_testvault01", publicKey: pair.publicKey };
		const sent: { method: string; path: string; body: unknown }[] = [];
		const s = fakeSession(
			{
				"GET /v1/workspaces/{ws}": { id: "ws_atlas" },
				"GET /v1/orgs/{org}/workspaces/{slug}": { id: "ws_atlas" },
				"GET /v1/workspaces/{ws}/vault": { orgId: "org_studio", vault },
				"PUT /v1/projects/{project}/secrets/{name}": { id: "snm_1", name: "STRIPE_KEY", visibility: "owners", state: "set" },
			},
			sent,
		);
		setArgv("secrets", "set", "STRIPE_KEY", "--project", "ws_atlas");
		const code = await secretsCommand({ session: async () => s, readValue: async () => VALUE, say: (l) => logs.push(l) });
		expect(code).toBe(0);
		expect(process.argv.join(" ")).not.toContain(VALUE);
		expect(logs.join("\n")).not.toContain(VALUE);
		const put = sent.find((r) => r.method === "PUT")!;
		expect(JSON.stringify(put.body)).not.toContain(VALUE);
		const { sealed } = put.body as { sealed: { id: string; sealed: string } };
		expect(await open({ id: vault.id, privateKey: pair.privateKey }, sealed.sealed, sealedAad("org", "org_studio", sealed.id))).toBe(VALUE);
	});

	test("a value given as an argument is refused before anything is sent", async () => {
		const sent: { method: string; path: string; body: unknown }[] = [];
		setArgv("secrets", "set", "STRIPE_KEY", "sk_on_the_command_line", "--project", "ws_atlas");
		const code = await secretsCommand({ session: async () => fakeSession({}, sent), readValue: async () => "x", say: (l) => logs.push(l) });
		expect(code).toBe(1);
		expect(sent).toEqual([]);
		expect(logs.join("\n")).toContain("never an argument");
	});

	test("list shows names only", async () => {
		const s = fakeSession({ "GET /v1/workspaces/{ws}": { id: "ws_atlas" }, "GET /v1/workspaces/{ws}/vault": { orgId: "org_studio", vault: null }, "GET /v1/projects/{project}/secrets": { names: [{ id: "snm_1", name: "STRIPE_KEY", state: "set", visibility: "members" }] } });
		setArgv("secrets", "list", "--project", "ws_atlas");
		const said: string[] = [];
		expect(await secretsCommand({ session: async () => s, readValue: async () => null, say: (l) => said.push(l) })).toBe(0);
		expect(said[0]).toContain("STRIPE_KEY");
	});
});
