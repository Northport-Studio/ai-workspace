import { describe, expect, test } from "bun:test";
import { secretToken } from "@yard/shared/mod";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildJobArgs } from "./box/docker.ts";
import type { BoxDriver, BoxSpec, RunResult } from "./box/driver.ts";
import { modsOauth } from "./mods-oauth.ts";
import { modsScript, SCRIPT_BOOTSTRAP } from "./mods-script.ts";

const spec = { id: "ws_1", workspaceId: "ws_1", uid: 61001, gid: 61000, user: "yws-1", home: "/var/lib/yard/home/yws-1", runDir: "/var/lib/yard/run/yws-1", workdir: "/var/lib/yard/home/yws-1" } as unknown as BoxSpec;
const base = { workspaceId: "ws_1", modId: "demo", sealedSecrets: {}, plainSecrets: {}, network: false, timeoutMs: 10_000, maxBytes: 100_000 };

/** Runs the bootstrap with this Bun, as the box would (no container): the real file layout and stdin/stdout. */
async function runHere(_spec: BoxSpec, argv: string[], options: { stdin: string }): Promise<RunResult> {
	const cwd = mkdtempSync(join(tmpdir(), "mods-script-"));
	try {
		const proc = Bun.spawn([process.execPath, ...argv.slice(1)], { cwd, stdin: new Blob([options.stdin]), stdout: "pipe", stderr: "pipe" });
		const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
		return { code, stdout, stderr, truncated: false, timedOut: false };
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
}

describe("mods.script", () => {
	test("writes the mod's files, gives the script its input on stdin and passes its stdout on", async () => {
		const res = await modsScript(
			{ open: async () => "", driver: {} as BoxDriver, box: async () => spec, run: runHere },
			{
				...base,
				files: {
					"scripts/sum.ts": `import { add } from "./lib/add.ts";\nconst args = await Bun.stdin.json();\nconsole.log(JSON.stringify({ total: add(args.a, args.b) }));`,
					"scripts/lib/add.ts": "export const add = (a: number, b: number) => a + b;",
					"../escape.ts": "never written",
				},
				run: "scripts/sum.ts",
				input: JSON.stringify({ a: 2, b: 40 }),
			},
		);
		expect(res.code).toBe(0);
		expect(JSON.parse(res.stdout)).toEqual({ total: 42 });
	});

	test("secrets are filled just before it starts and masked in what comes back", async () => {
		const res = await modsScript(
			{ open: async () => "s3cr3t-value", driver: {} as BoxDriver, box: async () => spec, run: runHere },
			{ ...base, sealedSecrets: { API_KEY: { sealed: "env", aad: "aad" } }, files: { "s.ts": "const a = await Bun.stdin.json(); console.log(a.key.length, a.key); console.error(a.key);" }, run: "s.ts", input: JSON.stringify({ key: secretToken("API_KEY") }) },
		);
		expect(res.stdout.trim()).toBe("12 ••••");
		expect(res.stderr).not.toContain("s3cr3t-value");
	});

	test("a failing script gives its exit code and stderr; the job is sandboxed with no network unless allowed", async () => {
		const seen: { network: boolean }[] = [];
		const res = await modsScript(
			{
				open: async () => "",
				driver: {} as BoxDriver,
				box: async () => spec,
				run: async (s, argv, o) => {
					seen.push({ network: o.network });
					return runHere(s, argv, o);
				},
			},
			{ ...base, files: { "s.ts": "console.error('nope'); process.exit(3);" }, run: "s.ts", input: "{}" },
		);
		expect(res.code).toBe(3);
		expect(res.stderr).toContain("nope");
		expect(seen).toEqual([{ network: false }]);
		expect(SCRIPT_BOOTSTRAP).toContain("startsWith(dir + path.sep)");
	});

	test("the sandbox job has no workspace files and no network", () => {
		const args = buildJobArgs(spec, "yard-box:latest", "/var/lib/yard/box-tools", "yard-job-x", ["bun", "-e", "1"], { stdin: "{}", sandbox: { network: false } });
		const line = args.join(" ");
		expect(line).toContain("--network none");
		expect(line).toContain("--read-only");
		expect(line).toContain("--memory 512m");
		expect(line).not.toContain(spec.home);
		expect(line).not.toContain("/opt/yard");
		const online = buildJobArgs(spec, "yard-box:latest", "/var/lib/yard/box-tools", "yard-job-x", ["bun"], { sandbox: { network: true } }).join(" ");
		expect(online).not.toContain("--network none");
		expect(online).toContain("--network yard-box-ws_1");
	});
});

describe("mods.oauth", () => {
	test("authorize fills the client id; token posts the form to the token host only and seals what comes back", async () => {
		const open = async () => "client-123";
		const auth = await modsOauth({ open }, { op: "authorize", workspaceId: "ws_1", modId: "demo", url: `https://auth.example.com/authorize?client_id=${secretToken("CLIENT_ID")}`, sealedSecrets: { CLIENT_ID: { sealed: "e", aad: "a" } }, plainSecrets: {} });
		expect(auth.url).toBe("https://auth.example.com/authorize?client_id=client-123");

		const bodies: string[] = [];
		const res = await modsOauth(
			{
				open,
				fetchHop: async (url, init) => {
					bodies.push(`${url} ${String(init.body)}`);
					return new Response(JSON.stringify({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600 }), { headers: { "content-type": "application/json" } });
				},
			},
			{ op: "token", workspaceId: "ws_1", modId: "demo", url: "https://auth.example.com/token", form: { grant_type: "refresh_token", refresh_token: "rt-0", client_id: secretToken("CLIENT_ID") }, sealedSecrets: { CLIENT_ID: { sealed: "e", aad: "a" } }, plainSecrets: {}, allowPrivate: true, sealTo: null, timeoutMs: 5000 },
		);
		expect(bodies[0]).toBe("https://auth.example.com/token grant_type=refresh_token&refresh_token=rt-0&client_id=client-123");
		expect(res).toEqual({ access: { value: "at-1" }, refresh: { value: "rt-1" }, expiresIn: 3600, error: null });
	});

	test("a refused grant is an answer, not a throw", async () => {
		const res = await modsOauth(
			{ open: async () => "", fetchHop: async () => new Response(JSON.stringify({ error: "invalid_grant", error_description: "expired" }), { status: 400 }) },
			{ op: "token", workspaceId: "ws_1", modId: "demo", url: "https://auth.example.com/token", form: { grant_type: "authorization_code", code: "x" }, sealedSecrets: {}, plainSecrets: {}, allowPrivate: true, sealTo: null, timeoutMs: 5000 },
		);
		expect(res.error).toBe("invalid_grant: expired");
	});
});
