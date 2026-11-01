import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { RunnerOptions } from "../runner.ts";
import { createTestRunner, type TestRunner } from "./harness.ts";

const apiSrc = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..", "api", "src");

// Loaded dynamically: the runner package does not depend on the API, only its tests do.
const { bootApi } = (await import(join(apiSrc, "index.ts"))) as typeof import("../../../api/src/index.ts");
const { loadEnv } = (await import(join(apiSrc, "env.ts"))) as typeof import("../../../api/src/env.ts");
const { createDb } = (await import(join(apiSrc, "db", "client.ts"))) as typeof import("../../../api/src/db/client.ts");

export const ORIGIN = "http://localhost:5173";
export const PASSWORD = "correct horse battery";

export interface Person {
	id: string;
	email: string;
	cookie: string;
	request(path: string, init?: { method?: string; json?: unknown }): Promise<Response>;
	json<T = any>(path: string, init?: { method?: string; json?: unknown }): Promise<T>;
}

export interface TestStack {
	api: Awaited<ReturnType<typeof bootApi>>;
	url: string;
	signUp(email: string, name?: string): Promise<Person>;
	/** Registers an org runner through the API and connects a real runner process-driver instance to it. `token` is the runner token it was given for the setup token. */
	/** `env`: the runner's own settings (`RUNNER_*`). */
	startRunner(owner: Person, orgId: string, name?: string, env?: Record<string, string>, options?: Pick<RunnerOptions, "hosting">): Promise<{ runnerId: string; token: string; test: TestRunner }>;
	/** Connects a real runner with a token registered some other way (an official runner, say). */
	connectRunner(token: string, env?: Record<string, string>, options?: Pick<RunnerOptions, "hosting">): Promise<TestRunner>;
	/** Stops the HTTP server and starts a new one on the same port and database, as a deploy would. */
	restartApi(): Promise<void>;
	/** Boots another API process on the same database (several processes behind one load balancer). */
	addApi(extraEnv?: Record<string, string>): Promise<Awaited<ReturnType<typeof bootApi>>>;
	stop(): Promise<void>;
}

/** The API on a real port with in-memory Postgres, ready for runners to connect. */
export async function bootStack(extraEnv: Record<string, string> = {}): Promise<TestStack> {
	const dbHandle = await createDb("pglite://memory");
	const makeEnv = (port: number, more: Record<string, string> = {}) =>
		loadEnv({ NODE_ENV: "test", WEB_ORIGINS: ORIGIN, PUBLIC_WEB_URL: ORIGIN, PUBLIC_API_URL: `http://localhost:${port}`, INTERNAL_URL: `http://localhost:${port}`, YARD_TEST_ENDPOINTS: "1", TRUST_PROXY: "1", BILLING: "0", ...extraEnv, ...more });
	// The API needs to know its own public URL (upload links), so the port is chosen before it boots.
	const probe = Bun.serve({ port: 0, fetch: () => new Response() });
	const port = probe.port!;
	await probe.stop(true);
	let api = await bootApi({ port, env: makeEnv(port), dbHandle });
	const runners: TestRunner[] = [];
	const extra: Awaited<ReturnType<typeof bootApi>>[] = [];
	let signups = 0;

	const stack: TestStack = {
		api,
		get url() {
			return api.url;
		},
		async signUp(email, name = email.split("@")[0]!) {
			const res = await fetch(`${api.url}/v1/auth/signup`, {
				method: "POST",
				headers: { origin: ORIGIN, "content-type": "application/json", "x-forwarded-for": `10.1.0.${++signups}` },
				body: JSON.stringify({ email, name, password: PASSWORD }),
			});
			if (!res.ok) throw new Error(`signup failed: ${res.status} ${await res.text()}`);
			const cookie = (res.headers.get("set-cookie") ?? "").split(";")[0]!;
			const { user } = (await res.json()) as { user: { id: string } };
			const request: Person["request"] = (path, init = {}) =>
				fetch(`${api.url}${path}`, {
					method: init.method ?? (init.json !== undefined ? "POST" : "GET"),
					headers: { origin: ORIGIN, cookie, ...(init.json !== undefined ? { "content-type": "application/json" } : {}) },
					body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
				});
			// Every account confirms its email before it can use the app; the code is in the test outbox.
			const outbox = (await (await request(`/v1/test/outbox?to=${encodeURIComponent(email)}`)).json()) as { messages: { text: string }[] };
			const code = outbox.messages.at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
			const verified = code ? await request("/v1/auth/verify", { method: "POST", json: { code } }) : undefined;
			if (verified?.status !== 200) throw new Error(`verification failed for ${email}`);
			return {
				id: user.id,
				email,
				cookie,
				request,
				async json(path, init) {
					const r = await request(path, init);
					if (!r.ok) throw new Error(`${init?.method ?? "GET"} ${path} → ${r.status} ${await r.text()}`);
					return r.json() as never;
				},
			};
		},
		async startRunner(owner, orgId, name = `runner-${runners.length + 1}`, env = {}, options = {}) {
			const created = await owner.json<{ runner: { id: string }; token: string }>(`/v1/orgs/${orgId}/runners`, { json: { name } });
			const test = await stack.connectRunner(created.token, env, options);
			// The API answers with a setup token, which the first connection trades for the runner token (saved in the data
			// directory) and which stops working then. What is handed back is the token a second connection would use.
			await until(() => test.runner.link?.token !== created.token, 10_000, "the runner token for the setup token");
			return { runnerId: created.runner.id, token: test.runner.link!.token, test };
		},
		async connectRunner(token, env = {}, options = {}) {
			const test = createTestRunner(env, options);
			runners.push(test);
			const link = test.runner.connect(api.url, token, { backoffMinMs: 40 });
			await link.waitUntilConnected(10_000);
			return test;
		},
		async addApi(more = {}) {
			const probe = Bun.serve({ port: 0, fetch: () => new Response() });
			const port = probe.port!;
			await probe.stop(true);
			const second = await bootApi({ port, env: makeEnv(port, more), dbHandle });
			extra.push(second);
			return second;
		},
		async restartApi() {
			const port = api.port;
			await api.stop();
			api = await bootApi({ port, env: makeEnv(port), dbHandle });
			stack.api = api;
		},
		async stop() {
			for (const r of runners) await r.stop();
			for (const other of extra) await other.stop();
			await api.stop();
			await dbHandle.close();
		},
	};
	return stack;
}

export async function until(check: () => boolean | Promise<boolean>, ms = 8000, what = "condition"): Promise<void> {
	const start = Date.now();
	while (!(await check())) {
		if (Date.now() - start > ms) throw new Error(`timed out waiting for ${what}`);
		await Bun.sleep(25);
	}
}

const testCanvases = new Map<string, Promise<string>>();

/** A canvas of the workspace for tests that only need a chat in its box: the workspace has no chat of its own. */
export function testCanvas(who: Person, wsId: string): Promise<string> {
	let made = testCanvases.get(wsId);
	if (!made) {
		made = who.json<{ id: string }>(`/v1/workspaces/${wsId}/sheets`, { json: { name: "Chats" } }).then((r) => r.id);
		testCanvases.set(wsId, made);
	}
	return made;
}

/** This person's chat on that canvas, made when they have none. */
export async function plainChat<T = { id: string }>(who: Person, wsId: string): Promise<T> {
	return who.json<T>(`/v1/workspaces/${wsId}/chat?canvas=${await testCanvas(who, wsId)}`);
}

/** Another chat of theirs on that canvas. */
export async function newPlainChat<T = { id: string }>(who: Person, wsId: string): Promise<T> {
	return who.json<T>(`/v1/workspaces/${wsId}/chats`, { json: { canvasId: await testCanvas(who, wsId) } });
}

/** Their chats listed on that canvas. */
export async function plainChats<T = { chats: { id: string }[] }>(who: Person, wsId: string): Promise<T> {
	return who.json<T>(`/v1/workspaces/${wsId}/chats?canvas=${await testCanvas(who, wsId)}`);
}
