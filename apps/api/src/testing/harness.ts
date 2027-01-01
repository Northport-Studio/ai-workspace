import { spyOn } from "bun:test";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { createApp, type App } from "../app.ts";
import type { DbHandle } from "../db/client.ts";
import { runner, workspace } from "../db/schema/index.ts";
import { createDeps, type AppDeps } from "../deps.ts";
import { loadEnv, type Env } from "../env.ts";
import { createTestDatabase } from "./database.ts";

export const TEST_ORIGIN = "http://localhost:5173";

export interface TestApp {
	app: App;
	deps: AppDeps;
	env: Env;
	dbHandle: DbHandle;
	/** Calls the app in-process, as a browser on the allowed origin would. */
	request(path: string, init?: RequestInit & { json?: unknown; cookie?: string; origin?: string | null; ip?: string }): Promise<Response>;
	/** Signs up a fresh user (verified unless `verified: false`) and returns a client that sends their session cookie. */
	signUp(email: string, name?: string, options?: { verified?: boolean }): Promise<TestUser>;
	/** The verification code or invite link most recently "sent" to an address. */
	lastEmail(to: string): string;
	/** A new org owned by `owner`; its id. */
	createOrg(owner: TestUser, name: string): Promise<string>;
	/** Invites `email` to the org, signs them up and accepts: the new member. */
	addMember(owner: TestUser, orgId: string, email: string, name?: string, role?: "admin" | "member" | "viewer"): Promise<TestUser>;
	/** An org runner row ("box-01", the shared `caps`); its id. */
	addRunner(orgId: string, values?: Partial<typeof runner.$inferInsert>): Promise<string>;
	/** A ready workspace row ("atlas") made by `by`; its id. */
	addWorkspace(orgId: string, by: TestUser, values?: Partial<typeof workspace.$inferInsert>): Promise<string>;
	close(): Promise<void>;
}

/** What a stand-in runner reports: a Linux box with Docker. */
export const caps: RunnerCapabilities = { os: "linux", arch: "x64", hostname: "box-01", cpus: 4, memBytes: 8 * 1024 ** 3, docker: "27.1", gpu: [], display: false, driver: "docker", posixMode: "numeric" };

export interface TestUser {
	id: string;
	email: string;
	cookie: string;
	get(path: string): Promise<Response>;
	post(path: string, json?: unknown): Promise<Response>;
	patch(path: string, json?: unknown): Promise<Response>;
	put(path: string, json?: unknown): Promise<Response>;
	delete(path: string): Promise<Response>;
}

export const TEST_PASSWORD = "correct horse battery";

/** `name=value` from a Set-Cookie header, ready to send back. */
export function cookieFrom(res: Response): string {
	const header = res.headers.get("set-cookie") ?? "";
	return header.split(";")[0] ?? "";
}

/**
 * A fully migrated app on its own database: in-memory PGlite, or a fresh database on the Postgres server
 * `TEST_DATABASE_URL` names (`./database.ts`), reached through postgres-js as in production. PGlite accepts some
 * parameters postgres-js refuses (a JS Date inside a raw sql template), so run there before trusting a query. Each call is isolated.
 */
export async function createTestApp(overrides: Record<string, string> = {}): Promise<TestApp> {
	// Every mod on in a new workspace, as tests expect; mods.test.ts checks the starting set itself.
	const env = loadEnv({ NODE_ENV: "test", WEB_ORIGINS: TEST_ORIGIN, YARD_TEST_ENDPOINTS: "1", NEW_WORKSPACE_MODS: "all", ...overrides });
	const database = await createTestDatabase();
	const dbHandle = await database.open().catch(async (error) => {
		await database.drop();
		throw error;
	});
	const deps = createDeps(env, dbHandle.db);
	const app = createApp(deps);
	const request: TestApp["request"] = async (path, init = {}) => {
			const { json, cookie, origin, ...rest } = init;
			const headers = new Headers(rest.headers);
			if (origin !== null) headers.set("origin", origin ?? TEST_ORIGIN);
			if (cookie) headers.set("cookie", cookie);
			let body = rest.body;
			if (json !== undefined) {
				headers.set("content-type", "application/json");
				body = JSON.stringify(json);
			}
		return app.fetch(new Request(`http://api.test${path}`, { ...rest, headers, body }), { ip: (init as { ip?: string }).ip ?? "127.0.0.1" });
	};
	const clientFor = (id: string, email: string, cookie: string): TestUser => ({
		id,
		email,
		cookie,
		get: (path) => request(path, { cookie }),
		post: (path, json) => request(path, { method: "POST", cookie, json: json ?? {} }),
		patch: (path, json) => request(path, { method: "PATCH", cookie, json: json ?? {} }),
		put: (path, json) => request(path, { method: "PUT", cookie, json: json ?? {} }),
		delete: (path) => request(path, { method: "DELETE", cookie }),
	});
	let signups = 0;
	const t: TestApp = {
		app,
		deps,
		env,
		dbHandle,
		request,
		createOrg: async (owner, name) => (await body<{ id: string }>(owner.post("/v1/orgs", { name }))).id,
		async addMember(owner, orgId, email, name, role = "member") {
			const invite = await body<{ url: string }>(owner.post(`/v1/orgs/${orgId}/invites`, { email, role }));
			const member = await t.signUp(email, name);
			const res = await member.post(`/v1/invites/${invite.url.split("/invite/")[1]}/accept`);
			if (res.status !== 200) throw new Error(`accepting the invite failed: ${res.status} ${await res.text()}`);
			return member;
		},
		async addRunner(orgId, values = {}) {
			const name = values.name ?? "box-01";
			const [row] = await deps.db.insert(runner).values({ scope: "org", orgId, name, tokenHash: `h-${name}`, version: "0.66.0", capabilities: caps, ...values }).returning();
			return row!.id;
		},
		async addWorkspace(orgId, by, values = {}) {
			const [row] = await deps.db.insert(workspace).values({ orgId, slug: "atlas", name: "Atlas", status: "ready", createdBy: by.id, ...values }).returning();
			return row!.id;
		},
		async signUp(email, name = email.split("@")[0]!, { verified = true } = {}) {
			// Each signup comes from its own address so the per-IP signup limit never trips in tests.
			const res = await request("/v1/auth/signup", { method: "POST", json: { email, password: TEST_PASSWORD, name }, ip: `10.0.0.${++signups}` } as never);
			if (res.status !== 200) throw new Error(`signup failed: ${res.status} ${await res.text()}`);
			const { user } = (await res.json()) as { user: { id: string; email: string } };
			const client = clientFor(user.id, user.email, cookieFrom(res));
			if (verified) {
				const code = deps.mailer.list(user.email).at(-1)?.text.match(/\b(\d{6})\b/)?.[1];
				const ok = code && (await client.post("/v1/auth/verify", { code }));
				if (!ok || ok.status !== 200) throw new Error(`verification failed for ${email}`);
			}
			return client;
		},
		lastEmail(to) {
			const message = deps.mailer.list(to).at(-1);
			if (!message) throw new Error(`no email was sent to ${to}`);
			return message.text;
		},
		close: async () => {
			deps.chats.shutdown();
			await deps.remoteRuns.shutdown();
			await dbHandle.close();
			await database.drop();
		},
	};
	return t;
}

/** Response body for assertions. Tests assert on shape, so this is deliberately loose. */
// biome-ignore lint/suspicious/noExplicitAny: test helper
export const body = async <T = any>(res: Response | Promise<Response>): Promise<T> => (await (await res).json()) as T;
/** The same as `body`, under the name most tests use. */
// biome-ignore lint/suspicious/noExplicitAny: test helper
export const json = <T = any>(res: Response | Promise<Response>): Promise<T> => body<T>(res);
/** Like `json`, but throws unless the response is a 200. */
// biome-ignore lint/suspicious/noExplicitAny: test helper
export const okJson = async <T = any>(res: Response | Promise<Response>): Promise<T> => {
	const r = await res;
	if (r.status !== 200) throw new Error(`${r.status}: ${await r.text()}`);
	return (await r.json()) as T;
};

/** Asks for the code to claim the instance's first admin, and reads it from the console as the operator would. */
export async function claimCode(who: TestUser): Promise<string> {
	const log = spyOn(console, "log").mockImplementation(() => {});
	try {
		await okJson(who.post("/v1/admin/claim/request"));
		const line = log.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith("admin claim code for"));
		return line!.match(/(\d{4}-\d{4})/)![1]!;
	} finally {
		log.mockRestore();
	}
}

/** Makes `who` the instance's first admin (and its owner). */
export async function claimAdmin(who: TestUser): Promise<void> {
	await okJson(who.post("/v1/admin/claim", { code: await claimCode(who) }));
}
