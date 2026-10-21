import { createApp, type App } from "../app.ts";
import { createDb, type DbHandle } from "../db/client.ts";
import { createDeps, type AppDeps } from "../deps.ts";
import { loadEnv, type Env } from "../env.ts";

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
	close(): Promise<void>;
}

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
 * A database of its own for one test app. In-memory PGlite by default; with `TEST_DATABASE_URL` set to a
 * `postgres://` server, a fresh database on it through postgres-js, the driver production uses. PGlite accepts
 * some parameters postgres-js refuses (a JS Date inside a raw sql template), so run there before trusting a query.
 */
async function testDb(): Promise<{ handle: DbHandle; drop(): Promise<void> }> {
	const server = process.env.TEST_DATABASE_URL;
	if (!server) {
		const handle = await createDb("pglite://memory");
		return { handle, drop: () => handle.close() };
	}
	const name = `yard_test_${crypto.randomUUID().replaceAll("-", "")}`;
	const { default: postgres } = await import("postgres");
	const admin = postgres(server, { max: 1, onnotice: () => {} });
	await admin.unsafe(`create database ${name}`);
	const url = new URL(server);
	url.pathname = `/${name}`;
	const handle = await createDb(url.toString());
	return {
		handle,
		async drop() {
			await handle.close();
			await admin.unsafe(`drop database if exists ${name} with (force)`);
			await admin.end({ timeout: 5 });
		},
	};
}

/**
 * A fully migrated app on its own Postgres (see `testDb`). Each call is isolated. Billing is off unless a test turns it on
 * (`BILLING: "1"`), so tests about other things are not limited by plans; pass `BILLING: ""` for the default.
 */
export async function createTestApp(overrides: Record<string, string> = {}): Promise<TestApp> {
	const env = loadEnv({ NODE_ENV: "test", WEB_ORIGINS: TEST_ORIGIN, YARD_TEST_ENDPOINTS: "1", BILLING: "0", ...overrides });
	const { handle: dbHandle, drop } = await testDb();
	await dbHandle.migrate();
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
	return {
		app,
		deps,
		env,
		dbHandle,
		request,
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
		close: () => {
			deps.chats.shutdown();
			return drop();
		},
	};
}

/** Response body for assertions. Tests assert on shape, so this is deliberately loose. */
// biome-ignore lint/suspicious/noExplicitAny: test helper
export const body = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;
