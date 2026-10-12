/**
 * "No secret in the API" (decision 22), end to end: a real API on PGlite and real runners. Every customer secret is
 * stored the way its real client stores it (sealed in the "browser" with `@yard/shared/vault`, as apps/web/src/lib/vault.ts
 * does, or sealed on the runner for the box CLI), and then:
 *
 * - its value is in no request body the people sent, no frame a runner sent over its link, no API log line, no row of
 *   any table of the API's database, and in nothing the master-key store can decrypt;
 * - the feature still works with it, on a runner that opens it just before the call.
 *
 * And with no runner of the org holding its vault online, signing for a bucket, a test alert and dictation each say
 * `vault_unavailable` instead of failing silently.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { newId } from "@yard/shared";
import type { AgentAccount, Chat, Container, ProjectApps } from "@yard/shared/contract";
import { detectChannelKind, insightTargetOf } from "@yard/shared/contract";
import { presign } from "@yard/shared/s3";
import { type FakeGithub, type FakeS3, startFakeGithub, startFakeS3 } from "@yard/shared/testing";
import { type SealedSecretInput, seal, sealedAad, sealSecret } from "@yard/shared/vault";
import type { BoxSpec } from "./box/driver.ts";
import { Link } from "./link.ts";
import { FakeDocker } from "./testing/fake-docker.ts";
import type { TestRunner } from "./testing/harness.ts";
import { LocalProxy } from "./testing/local-proxy.ts";
import { bootStack, type Person, type TestStack, until } from "./testing/stack.ts";

type Schema = typeof import("../../api/src/db/schema/index.ts");
const apiSrc = join(import.meta.dir, "..", "..", "api", "src");
// The runner package does not depend on drizzle; the API's copy reads the database directly.
const { sql } = (await import(Bun.resolveSync("drizzle-orm", apiSrc))) as typeof import("../../api/node_modules/drizzle-orm/index.d.ts");
const { isYardOwnSecret } = (await import(join(apiSrc, "lib", "vault-migrate.ts"))) as typeof import("../../api/src/lib/vault-migrate.ts");

const DOMAIN = "preview.northport.dev";
const rand = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

// ── What leaves the people, the runners and the API ───────────────────────

/** Every JSON body the test's people sent to the API. */
const bodies: string[] = [];
/** Every frame a runner sent to the API over its link. */
const frames: string[] = [];
/** Every line logged in this process while the test ran (the API's, and the in-process runners'). */
const logLines: string[] = [];

const linkSend = (Link.prototype as unknown as { send: (message: unknown) => void }).send;
(Link.prototype as unknown as { send: (message: unknown) => void }).send = function (this: Link, message: unknown) {
	frames.push(JSON.stringify(message));
	return linkSend.call(this, message);
};
const consoleKeys = ["log", "info", "warn", "error", "debug"] as const;
const consoleBefore = Object.fromEntries(consoleKeys.map((k) => [k, console[k]])) as Record<(typeof consoleKeys)[number], (...args: unknown[]) => void>;
for (const k of consoleKeys) {
	console[k] = (...args: unknown[]) => {
		logLines.push(args.map((a) => (typeof a === "string" ? a : a instanceof Error ? `${a.message}\n${a.stack}` : JSON.stringify(a))).join(" "));
		consoleBefore[k](...args);
	};
}

/** A person whose request bodies are recorded. */
function recorded(p: Person): Person {
	const request: Person["request"] = (path, init = {}) => {
		bodies.push(`${init.method ?? (init.json !== undefined ? "POST" : "GET")} ${path} ${init.json !== undefined ? JSON.stringify(init.json) : ""}`);
		return p.request(path, init);
	};
	return {
		...p,
		request,
		async json(path, init) {
			const r = await request(path, init);
			if (!r.ok) throw new Error(`${init?.method ?? "GET"} ${path} → ${r.status} ${await r.text()}`);
			return r.json() as never;
		},
	};
}

// ── The secrets ───────────────────────────────────────────────────────────

/** Each path's value, and the parts of it that must never show (for URLs: the whole URL and its secret part). */
const secrets = new Map<string, string[]>();
const track = (path: string, value: string, ...parts: string[]) => {
	secrets.set(path, [value, ...parts]);
	return value;
};

// ── Stand-ins the runner talks to ─────────────────────────────────────────

/** The monitor flow's target: records the headers the flow sent. */
const flowHits: { token: string | null; cli: string | null }[] = [];
const target = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	fetch(req) {
		flowHits.push({ token: req.headers.get("x-token"), cli: req.headers.get("x-cli-token") });
		return Response.json({ ok: true, echoed: req.headers.get("x-token") });
	},
});

/** Mistral: records the bearer keys it was called with. */
const mistralAuth: string[] = [];
const mistral = Bun.serve({
	port: 0,
	hostname: "127.0.0.1",
	fetch(req) {
		mistralAuth.push(req.headers.get("authorization") ?? "");
		const path = new URL(req.url).pathname;
		if (path === "/v1/models") return Response.json({ data: [] });
		if (path === "/v1/audio/transcriptions") return Response.json({ text: "hello from mistral" });
		return new Response("not found", { status: 404 });
	},
});
const mistralBefore = process.env.YARD_MISTRAL_API_URL;
process.env.YARD_MISTRAL_API_URL = `http://127.0.0.1:${mistral.port}`;

/**
 * A Postgres that only gets as far as the password: it asks for it in clear text, records it with the user, and
 * refuses. Enough to show the runner opened the sealed URL and the box connected with its credentials.
 */
const pgSeen: { user: string | null; password: string | null }[] = [];
const pg = Bun.listen<{ buf: Buffer; started: boolean }>({
	hostname: "127.0.0.1",
	port: 0,
	socket: {
		open(s) {
			s.data = { buf: Buffer.alloc(0), started: false };
		},
		data(s, chunk) {
			s.data.buf = Buffer.concat([s.data.buf, Buffer.from(chunk)]);
			for (;;) {
				const buf = s.data.buf;
				if (!s.data.started) {
					if (buf.length < 8 || buf.length < buf.readInt32BE(0)) return;
					const len = buf.readInt32BE(0);
					const code = buf.readInt32BE(4);
					const body = buf.subarray(8, len);
					s.data.buf = buf.subarray(len);
					if (code === 80877103) {
						s.write("N");
						continue;
					}
					const parts = body.toString("utf8").split("\0");
					const params: Record<string, string> = {};
					for (let i = 0; i + 1 < parts.length; i += 2) if (parts[i]) params[parts[i]!] = parts[i + 1]!;
					s.data.started = true;
					pgSeen.push({ user: params.user ?? null, password: null });
					const ask = Buffer.alloc(9);
					ask.write("R", 0);
					ask.writeInt32BE(8, 1);
					ask.writeInt32BE(3, 5);
					s.write(ask);
					continue;
				}
				if (buf.length < 5 || buf.length < buf.readInt32BE(1) + 1) return;
				const len = buf.readInt32BE(1);
				const type = String.fromCharCode(buf[0]!);
				const body = buf.subarray(5, len + 1);
				s.data.buf = buf.subarray(len + 1);
				if (type === "p") {
					pgSeen.at(-1)!.password = body.toString("utf8").replace(/\0$/, "");
					const fields = Buffer.from("SFATAL\0VFATAL\0C28P01\0Mpassword authentication failed\0\0", "utf8");
					const head = Buffer.alloc(5);
					head.write("E", 0);
					head.writeInt32BE(fields.length + 4, 1);
					s.write(Buffer.concat([head, fields]));
					s.end();
					return;
				}
			}
		},
	},
});

// ── The stack ─────────────────────────────────────────────────────────────

let gh: FakeGithub;
let s3: FakeS3;
let stack: TestStack;
let alex: Person;
let orgId: string;
let wsId: string;
let runner: { runnerId: string; test: TestRunner };
let docker: FakeDocker;
let project: Container;
let box: BoxSpec;
const releases: (() => void)[] = [];

/** What apps/web/src/lib/vault.ts does: the workspace's (or org's) vault key from the API, then `sealSecret`. */
const sealForWorkspace = async (who: Person, ws: string, plaintext: string): Promise<SealedSecretInput> => {
	const got = await who.json<{ orgId: string; vault: { id: string; publicKey: string } | null }>(`/v1/workspaces/${ws}/vault`);
	return sealSecret(got.vault!, "org", got.orgId, plaintext);
};
const sealForOrg = async (who: Person, org: string, plaintext: string): Promise<SealedSecretInput> => {
	const got = await who.json<{ orgId: string; vault: { id: string; publicKey: string } | null }>(`/v1/orgs/${org}/vault`);
	return sealSecret(got.vault!, "org", got.orgId, plaintext);
};
const sealForMe = async (who: Person, plaintext: string) => {
	const mine = await who.json<{ userId: string; vaults: { id: string; publicKey: string }[] }>("/v1/me/vaults");
	return Promise.all(
		mine.vaults.map(async (v) => {
			const id = newId("sec");
			return { vaultId: v.id, id, sealed: await seal({ id: v.id, publicKey: v.publicKey }, plaintext, sealedAad("user", mine.userId, id)) };
		}),
	);
};

/** True when `url` carries a SigV4 signature made with `secretAccessKey` (recomputed with the same date and expiry). */
function signedWith(url: string, bucket: { endpoint: string; bucket: string; accessKeyId: string }, secretAccessKey: string): boolean {
	const u = new URL(url);
	const amzDate = u.searchParams.get("X-Amz-Date");
	const signature = u.searchParams.get("X-Amz-Signature");
	if (!amzDate || !signature) return false;
	const now = new Date(amzDate.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, "$1-$2-$3T$4:$5:$6Z"));
	const region = u.searchParams.get("X-Amz-Credential")!.split("/")[2]!;
	const key = decodeURIComponent(u.pathname.split("/").slice(2).join("/"));
	const query = Object.fromEntries([...u.searchParams].filter(([k]) => !k.startsWith("X-Amz-")));
	const expiresIn = Number(u.searchParams.get("X-Amz-Expires"));
	return (["GET", "PUT", "DELETE", "HEAD"] as const).some((method) => {
		const again = presign({ endpoint: bucket.endpoint, region, bucket: bucket.bucket, accessKeyId: bucket.accessKeyId, secretAccessKey }, { method, key, expiresIn, query, now });
		return new URL(again).searchParams.get("X-Amz-Signature") === signature;
	});
}

/** The URLs runners signed (`storage.presign` results), from the link frames. */
const presignedUrls = () =>
	frames.flatMap((f) => {
		const m = JSON.parse(f) as { type: string; ok?: boolean; result?: { urls?: unknown } };
		return m.type === "rpc.res" && m.ok && Array.isArray(m.result?.urls) ? (m.result.urls as string[]) : [];
	});

const BUCKET_KEY_ID = "northport-key-id";
let bucketId: string;

beforeAll(async () => {
	gh = startFakeGithub();
	s3 = startFakeS3("northport-files");
	stack = await bootStack({ GITHUB_API_URL: gh.url, GITHUB_WEB_URL: gh.url, YARD_ENABLE_FAKE_AGENT: "1", CUSTOMER_SECRETS_SEALED: "1" });
	gh.addUser("alexkim-personal-token", { name: "Alex Kim", email: "alex@users.example", repos: ["northport/atlas"] });
	await gh.addRepo("northport/atlas", { files: { "README.md": "# atlas\n" } });
	alex = recorded(await stack.signUp("alex@northport.dev", "Alex Kim"));
	orgId = (await alex.json<{ id: string }>("/v1/orgs", { json: { name: "Northport" } })).id;

	// The org's runner: it makes the vault, hosts the workspace and its apps (a stand-in Docker and proxy).
	docker = new FakeDocker();
	const proxy = new LocalProxy({ resolve: () => `http://127.0.0.1:${target.port}` });
	runner = await stack.startRunner(alex, orgId, "northport-01", { RUNNER_HOSTING_LISTEN: "127.0.0.1:0" }, { hosting: { docker, proxy: () => proxy, probe: { http: async () => true, tcp: async () => true }, pollMs: 10, internalPort: 0 } });
	await until(async () => (await alex.json<{ vault: unknown }>(`/v1/orgs/${orgId}/vault`)).vault !== null, 8000, "the org vault");

	// Bucket credentials (Settings → Storage → Add bucket): the secret key sealed in the browser. It is the org's
	// default, so the workspace made next keeps its files there, signed for by the runner.
	const secretKey = track("bucket", `secret-bucket-${rand()}`);
	const sealedSecretAccessKey = await sealForOrg(alex, orgId, secretKey);
	bucketId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/storage/buckets`, { json: { name: "Northport files", provider: "s3c", endpoint: s3.url, bucket: s3.bucket, accessKeyId: BUCKET_KEY_ID, sealedSecretAccessKey, isDefault: true } })).id;

	// Hosting on the same runner: its domain verified by its TXT record.
	const settings = await alex.json<{ domain: { records: { type: string; value: string | null }[] } }>(`/v1/orgs/${orgId}/runners/${runner.runnerId}/hosting`, { method: "PUT", json: { enabled: true, domain: DOMAIN, acceptsWorkspaces: true } });
	const txt = settings.domain.records.find((r) => r.type === "TXT")!.value!;
	stack.api.deps.hosting.domains.resolveTxt = async (name) => (name === `_yard-verify.${DOMAIN}` ? [[txt]] : []);
	await alex.json(`/v1/orgs/${orgId}/runners/${runner.runnerId}/hosting/verify`, { method: "POST", json: {} });

	wsId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/workspaces`, { json: { name: "Northport", runnerId: runner.runnerId } })).id;
	await until(async () => (await alex.json<{ status: string }>(`/v1/workspaces/${wsId}`)).status === "ready", 15_000, "workspace");
	box = runner.test.runner.boxes.spec(runner.test.runner.account(wsId), null);
	releases.push(runner.test.runner.boxCli.hold(box));
	mkdirSync(join(box.runDir, "cli"), { recursive: true });
}, 120_000);

afterAll(async () => {
	for (const release of releases) release();
	await stack?.stop();
	gh?.stop();
	s3?.stop();
	target.stop(true);
	mistral.stop(true);
	pg.stop(true);
	if (mistralBefore === undefined) delete process.env.YARD_MISTRAL_API_URL;
	else process.env.YARD_MISTRAL_API_URL = mistralBefore;
	(Link.prototype as unknown as { send: typeof linkSend }).send = linkSend;
	for (const k of consoleKeys) console[k] = consoleBefore[k];
});

/** `yard …` in the workspace box, as an agent runs it (the runner's box CLI relay seals secrets before they leave). */
const yard = async (argv: string[]) => {
	const session = stack.api.deps.boxSessions.issue({ userId: alex.id, workspaceId: wsId, container: null, kind: "turn", ref: "evc_vault", ttlMs: 60_000 });
	const proc = Bun.spawn(["bun", join(import.meta.dir, "..", "..", "..", "docker", "box", "yard.ts"), ...argv], {
		env: { ...process.env, YARD_BOX_SESSION: session, YARD_RUN_DIR: box.runDir },
		cwd: box.home,
		stdout: "pipe",
		stderr: "pipe",
	});
	const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
	return { code: await proc.exited, out, err };
};

describe("every customer secret is sealed before it reaches the API, and still works", () => {
	test("bucket credentials: the runner signs with the sealed key; the workspace's files and the bucket test go through", async () => {
		const secretKey = secrets.get("bucket")![0]!;
		// The workspace is pinned to the sealed bucket and its files sync there with URLs the runner signed.
		await stack.api.deps.links.call(runner.runnerId, "fs.write", { root: { workspaceId: wsId, scope: "workspace" }, path: "uploads/plan.txt", content: "the plan", encoding: "utf8" });
		await until(async () => (await stack.api.deps.links.call(runner.runnerId, "sync.now", { workspaceId: wsId }), [...s3.objects.keys()].some((k) => k.endsWith("uploads/plan.txt"))), 15_000, "the file in the bucket");
		// Settings → Storage → Test: write, read and delete a probe object with URLs signed on the runner.
		expect(await alex.json<{ ok: boolean; step: string | null; detail: string | null }>(`/v1/orgs/${orgId}/storage/buckets/${bucketId}/test`, { method: "POST", json: {} })).toEqual({ ok: true, step: null, detail: null });
		const urls = presignedUrls().filter((u) => u.startsWith(s3.url));
		expect(urls.length).toBeGreaterThan(0);
		// Signed with exactly the key the browser sealed, and only the signature left the runner.
		for (const url of urls) expect(signedWith(url, { endpoint: s3.url, bucket: s3.bucket, accessKeyId: BUCKET_KEY_ID }, secretKey)).toBe(true);
	}, 30_000);

	test("a monitor environment secret (the form) and one set with `yard env set --secret` (the box CLI) reach the flow, masked in its result", async () => {
		const token = track("monitor-env", `secret-monitor-env-${rand()}`);
		const cliToken = track("box-cli", `secret-box-cli-${rand()}`);
		const env = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/monitors/environments`, { json: { name: "production" } });
		await alex.json(`/v1/monitors/environments/${env.id}/vars/HOST`, { method: "PUT", json: { value: `http://127.0.0.1:${target.port}`, secret: false } });
		await alex.json(`/v1/monitors/environments/${env.id}/vars/TOKEN`, { method: "PUT", json: { value: null, secret: true, sealed: await sealForWorkspace(alex, wsId, token) } });
		const set = await yard(["env", "set", "production", "CLI_TOKEN", cliToken, "--secret"]);
		expect(set.code).toBe(0);
		expect(set.out + set.err).not.toContain(cliToken);

		const flow = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/monitors/flows`, {
			json: { name: "Health", environmentId: env.id, steps: [{ id: "s1", name: "Health", method: "GET", url: "{{env.HOST}}/health", headers: { "x-token": "{{env.TOKEN}}", "x-cli-token": "{{env.CLI_TOKEN}}" }, assertions: [{ type: "status_code", expected: 200 }], timeoutMs: 5000 }] },
		});
		const run = await alex.json<{ status: string }>(`/v1/monitors/flows/${flow.id}/run`, { json: {} });
		expect(run.status).toBe("passed");
		expect(flowHits.at(-1)).toEqual({ token, cli: cliToken });
		// The target echoed the token in its body: the stored result has it masked.
		expect(JSON.stringify(run)).not.toContain(token);
		expect(JSON.stringify(run)).not.toContain(cliToken);
	}, 30_000);

	test("an app env secret: the app is started with it on the runner that hosts it", async () => {
		const value = track("app-env", `secret-app-env-${rand()}`);
		await alex.json("/v1/github/pat", { method: "PUT", json: { token: "ghp_alexkim-personal-token" } });
		const repoId = (await alex.json<{ id: string }>(`/v1/orgs/${orgId}/repos`, { json: { fullName: "northport/atlas" } })).id;
		await alex.json(`/v1/workspaces/${wsId}/repos`, { json: { repoId } });
		await until(async () => (await alex.json<{ repos: { status: string }[] }>(`/v1/workspaces/${wsId}/repos`)).repos[0]?.status === "ready", 15_000, "clone");
		project = await alex.json<Container>(`/v1/workspaces/${wsId}/containers`, { json: { instructions: "Menu", repos: [{ repoId, mode: "worktree" }] } });
		await until(async () => (await alex.json<Container>(`/v1/containers/${project.id}`)).status === "draft", 30_000, "the draft");
		project = await alex.json<Container>(`/v1/containers/${project.id}`);
		const home = runner.test.runner.account(wsId).home;
		mkdirSync(join(home, project.slug, "atlas", "web"), { recursive: true });
		writeFileSync(join(home, project.slug, "atlas", "web", "server.ts"), "Bun.serve({ port: 3000 })\n");
		await alex.json(`/v1/workspaces/${wsId}/apps/atlas/web`, { method: "PUT", json: { spec: { kind: "service", workdir: "web", start: "bun server.ts", ports: [{ port: 3000 }] } } });

		// What apps/web/src/lib/apps/client.ts sends: a secret's value sealed, `value: null`.
		const entries = [
			{ name: "FOO", value: "plain", secret: false },
			{ name: "API_KEY", value, secret: true },
		];
		const sealedEntries = await Promise.all(entries.map(async (e) => (e.secret && e.value !== null ? { ...e, value: null, sealed: await sealForWorkspace(alex, wsId, e.value) } : e)));
		await alex.json(`/v1/workspaces/${wsId}/apps/env`, { method: "PUT", json: { entries: sealedEntries } });

		expect((await alex.request(`/v1/containers/${project.id}/apps/atlas/web/start`, { method: "POST", json: {} })).status).toBe(200);
		await until(async () => (await alex.json<ProjectApps>(`/v1/containers/${project.id}/apps`)).apps.find((a) => a.name === "web")?.instance?.state === "running", 15_000, "the app running");
		// The container was started with the opened value, here on the runner.
		expect(docker.envs.some((e) => e.API_KEY === value && e.FOO === "plain")).toBe(true);
	}, 90_000);

	test("an insight source URL: the runner opens it, and the box connects with its credentials", async () => {
		const password = `secret-insight-${rand()}`;
		const user = `reader_${rand()}`;
		const url = track("insight", `postgres://${user}:${password}@127.0.0.1:${pg.port}/shop`, password);
		// What apps/web/src/lib/monitors/view.svelte.ts sends: the URL sealed, its target beside it.
		const source = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/insights/sources`, { json: { name: "Shop", sealedUrl: await sealForWorkspace(alex, wsId, url), target: insightTargetOf(url), sslMode: "disable", allowSelfSigned: false } });
		const res = await alex.request(`/v1/insights/sources/${source.id}/introspect`, { method: "POST", json: {} });
		const text = await res.text();
		expect(res.ok).toBe(false);
		expect(text).not.toContain(password);
		// The database was asked for exactly the sealed credentials: only the runner could have opened them.
		expect(pgSeen.at(-1)).toEqual({ user, password });
	}, 30_000);

	test("an agent API key: the runner opens it for the turn", async () => {
		const key = track("agent", `sk-ant-api03-secret-agent-${rand()}`);
		// What apps/web/src/lib/state/agent-accounts.svelte.ts sends: a copy sealed for each of the person's vaults.
		const account = await alex.json<AgentAccount>("/v1/agent-accounts", { json: { provider: "claude", sealedApiKey: await sealForMe(alex, key) } });
		expect(account).toMatchObject({ auth: "api_key", status: "active", isActive: true });

		// The turn receives the opened key. There is no Claude CLI here: the scripted agent runs the turn in its place.
		const turns = runner.test.runner.turns;
		const run = turns.run.bind(turns);
		const got: (string | undefined)[] = [];
		turns.run = (prepare, params, send) => {
			got.push(params.apiKey);
			return run(prepare, { ...params, provider: "fake" }, send);
		};
		try {
			const chat = await alex.json<Chat>(`/v1/workspaces/${wsId}/chat`);
			expect((await alex.request(`/v1/chats/${chat.id}/messages`, { json: { text: "@@say done", provider: "claude" } })).status).toBe(200);
			await until(async () => {
				const c = await alex.json<Chat>(`/v1/chats/${chat.id}`);
				return c.status !== "running" && c.queue.length === 0 && !c.live && c.messages.some((m) => m.role === "agent");
			}, 30_000, "the turn to end");
			expect(got).toEqual([key]);
			expect(JSON.stringify(await alex.json<Chat>(`/v1/chats/${chat.id}`))).toContain("done");
		} finally {
			turns.run = run;
		}
	}, 60_000);

	test("an alert channel's webhook URL: the runner opens it and refuses to post anywhere but its host", async () => {
		// The runner posts webhooks to public addresses only (secureFetch, allowPrivate: false), so no local server can
		// receive it here. That it got as far as refusing the address shows it opened the URL and matched its host.
		const token = `secret-alert-${rand()}`;
		const host = `127.0.0.1:${target.port}`;
		const url = track("alert", `https://${host}/hooks/${token}`, token);
		const channel = await alex.json<{ id: string; target: string }>(`/v1/workspaces/${wsId}/monitors/alert-channels`, { json: { name: "Ops", kind: detectChannelKind(url), host, sealedUrl: await sealForWorkspace(alex, wsId, url) } });
		expect(channel.target).toBe(host);
		const tested = await alex.json<{ ok: boolean; error: string | null }>(`/v1/monitors/alert-channels/${channel.id}/test`, { method: "POST", json: {} });
		expect(tested.ok).toBe(false);
		expect(tested.error).toMatch(/Blocked/i);
		expect(tested.error).not.toContain(token);
		// A sealed URL whose host is not the one the channel shows is refused before anything is sent.
		const elsewhere = `https://hooks.example.com/hooks/${token}`;
		const lying = await alex.json<{ id: string }>(`/v1/workspaces/${wsId}/monitors/alert-channels`, { json: { name: "Lying", kind: "webhook", host, sealedUrl: await sealForWorkspace(alex, wsId, elsewhere) } });
		expect((await alex.json<{ ok: boolean; error: string }>(`/v1/monitors/alert-channels/${lying.id}/test`, { method: "POST", json: {} })).error).toContain("does not point at the host");
	}, 30_000);

	test("the Mistral key: checked and used by the runner", async () => {
		const key = track("mistral", `secret-mistral-${rand()}`);
		// What apps/web/src/lib/integrations/integrations.svelte.ts sends for an organization's key.
		await alex.json(`/v1/orgs/${orgId}/integrations/mistral`, { method: "PUT", json: { sealed: await sealForOrg(alex, orgId, key) } });
		expect(mistralAuth.at(-1)).toBe(`Bearer ${key}`);
		const said = await alex.json<{ text: string }>("/v1/stt/transcribe", { json: { audio: Buffer.from("not really audio").toString("base64"), mimeType: "audio/webm", org: orgId } });
		expect(said.text).toBe("hello from mistral");
		expect(mistralAuth.at(-1)).toBe(`Bearer ${key}`);
	});
});

describe("with no runner holding the org vault online", () => {
	let sam: Person;
	let org2: string;
	let ws2: string;
	let holder: { runnerId: string; test: TestRunner };
	let channelId: string;

	beforeAll(async () => {
		sam = recorded(await stack.signUp("sam@harbor.dev", "Sam Lee"));
		org2 = (await sam.json<{ id: string }>("/v1/orgs", { json: { name: "Harbor" } })).id;
		// The first runner makes the vault; the second is never approved, so it holds nothing.
		holder = await stack.startRunner(sam, org2, "harbor-holder");
		await until(async () => (await sam.json<{ vault: unknown }>(`/v1/orgs/${org2}/vault`)).vault !== null, 8000, "the second org's vault");
		const other = await stack.startRunner(sam, org2, "harbor-other");
		const s3key = track("bucket-2", `secret-bucket-two-${rand()}`);
		await sam.json(`/v1/orgs/${org2}/storage/buckets`, { json: { name: "Harbor files", provider: "s3c", endpoint: s3.url, bucket: s3.bucket, accessKeyId: "harbor-key-id", sealedSecretAccessKey: await sealForOrg(sam, org2, s3key), isDefault: true } });
		ws2 = (await sam.json<{ id: string }>(`/v1/orgs/${org2}/workspaces`, { json: { name: "Harbor", runnerId: other.runnerId } })).id;
		await until(async () => (await sam.json<{ status: string }>(`/v1/workspaces/${ws2}`)).status === "ready", 15_000, "the second workspace");
		const url = track("alert-2", `https://hooks.slack.com/services/T000/B000/secret-alert-two-${rand()}`);
		channelId = (await sam.json<{ id: string }>(`/v1/workspaces/${ws2}/monitors/alert-channels`, { json: { name: "Ops", kind: detectChannelKind(url), host: "hooks.slack.com", sealedUrl: await sealForWorkspace(sam, ws2, url) } })).id;
		const key = track("mistral-2", `secret-mistral-two-${rand()}`);
		await sam.json(`/v1/orgs/${org2}/integrations/mistral`, { method: "PUT", json: { sealed: await sealForOrg(sam, org2, key) } });
		// Now the only runner holding the vault goes away.
		await holder.test.stop();
		await until(() => !stack.api.deps.links.isOnline(holder.runnerId), 8000, "the holder offline");
	}, 90_000);

	const refusal = async (res: Response) => ({ status: res.status, ...((await res.json()) as { code: string; error: string }) });

	test("signing for a sealed bucket (an upload) is vault_unavailable", async () => {
		const res = await sam.request(`/v1/workspaces/${ws2}/uploads`, { json: { name: "plan.txt", size: 10 } });
		const body = await refusal(res);
		expect(body).toMatchObject({ status: 409, code: "vault_unavailable" });
		expect(body.error).toMatch(/runner/i);
		// The bucket test says the same, at its signing step.
		const tested = await sam.json<{ ok: boolean; step: string; detail: string }>(`/v1/orgs/${org2}/storage/buckets/${(await sam.json<{ buckets: { id: string; name: string }[] }>(`/v1/orgs/${org2}/storage/buckets`)).buckets.find((b) => b.name === "Harbor files")!.id}/test`, { method: "POST", json: {} });
		expect(tested).toMatchObject({ ok: false, step: "sign" });
		expect(tested.detail).toMatch(/runner/i);
	});

	test("a test alert is not sent: it waits, with vault_unavailable", async () => {
		const tested = await sam.json<{ ok: boolean; error: string }>(`/v1/monitors/alert-channels/${channelId}/test`, { method: "POST", json: {} });
		expect(tested.ok).toBe(false);
		expect(tested.error).toContain("No runner with vault access is online");
		// The route shows the message; the delivery itself carries the code.
		const schema = (await import(join(apiSrc, "db", "schema", "index.ts"))) as Schema;
		const [row] = await stack.api.deps.db.select().from(schema.monitorAlertChannel).where(sql`${schema.monitorAlertChannel.id} = ${channelId}`);
		const delivered = await stack.api.deps.monitors.alerts.deliver(row!, { orgId: org2, workspaceId: ws2, monitorKind: "flow", monitorId: "test", monitorName: "Test", event: "failing", title: "Test", message: "Test", href: "/" });
		expect(delivered).toMatchObject({ ok: false, code: "vault_unavailable" });
	});

	test("dictation with the organization's Mistral key is vault_unavailable", async () => {
		const res = await sam.request("/v1/stt/transcribe", { json: { audio: Buffer.from("not really audio").toString("base64"), mimeType: "audio/webm", org: org2 } });
		const body = await refusal(res);
		expect(body).toMatchObject({ status: 409, code: "vault_unavailable" });
		expect(body.error).toContain("none with vault access is online");
	});
});

describe("nothing the API received, logged or keeps holds a secret", () => {
	const leaks = (haystack: string) => [...secrets].flatMap(([path, needles]) => (needles.some((n) => haystack.includes(n) || haystack.includes(Buffer.from(n).toString("base64")) || haystack.includes(Buffer.from(n).toString("base64url"))) ? [path] : []));

	test("every path stored a value", () => {
		expect([...secrets.keys()].sort()).toEqual(["agent", "alert", "alert-2", "app-env", "box-cli", "bucket", "bucket-2", "insight", "mistral", "mistral-2", "monitor-env"]);
	});

	test("no request body and no runner frame carries one", () => {
		expect(bodies.length).toBeGreaterThan(20);
		expect(frames.length).toBeGreaterThan(20);
		expect(bodies.flatMap((b) => leaks(b).map((path) => `${path}: ${b.slice(0, 120)}`))).toEqual([]);
		expect(frames.flatMap((f) => leaks(f).map((path) => `${path}: ${f.slice(0, 120)}`))).toEqual([]);
	});

	test("no log line carries one", () => {
		expect(logLines.length).toBeGreaterThan(0);
		expect(logLines.flatMap((l) => leaks(l).map((path) => `${path}: ${l.slice(0, 200)}`))).toEqual([]);
	});

	test("no row of any table of the API's database carries one", async () => {
		const { db } = stack.api.deps;
		const rowsOf = (r: unknown) => (Array.isArray(r) ? r : (r as { rows: unknown[] }).rows) as Record<string, unknown>[];
		const tables = rowsOf(await db.execute(sql.raw("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"))).map((r) => String(r.table_name));
		expect(tables).toContain("sealed_secret");
		expect(tables).toContain("secret");
		const bytes = (_k: string, v: unknown) => (v instanceof Uint8Array ? `${Buffer.from(v).toString("utf8")} ${Buffer.from(v).toString("base64")}` : v);
		const found: string[] = [];
		for (const table of tables) {
			const text = JSON.stringify(rowsOf(await db.execute(sql.raw(`select * from "${table}"`))), bytes);
			for (const path of leaks(text)) found.push(`${table}: ${path}`);
		}
		expect(found).toEqual([]);
		// Sealed envelopes are there instead, one per secret at least.
		expect(rowsOf(await db.execute(sql.raw("select count(*)::int as n from sealed_secret")))[0]!.n as number).toBeGreaterThanOrEqual(secrets.size);
	});

	test("the master-key store decrypts none of them, and holds only Yard's own secrets", async () => {
		const { db, secrets: store } = stack.api.deps;
		const schema = (await import(join(apiSrc, "db", "schema", "index.ts"))) as Schema;
		const rows = await db.select().from(schema.secret);
		for (const row of rows) {
			const value = await store.get(row.scope, row.ownerId, row.name);
			expect({ name: row.name, leaks: leaks(value ?? "") }).toEqual({ name: row.name, leaks: [] });
		}
		expect(rows.filter((r) => !isYardOwnSecret(r.scope, r.name)).map((r) => `${r.scope}:${r.name}`)).toEqual([]);
	});
});
