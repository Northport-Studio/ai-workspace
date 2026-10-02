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
	request(path: string, init?: RequestInit & { json?: unknown; cookie?: string; origin?: string | null }): Promise<Response>;
	close(): Promise<void>;
}

/** A fully migrated app on in-memory Postgres. Each call is isolated. */
export async function createTestApp(overrides: Record<string, string> = {}): Promise<TestApp> {
	const env = loadEnv({ NODE_ENV: "test", WEB_ORIGINS: TEST_ORIGIN, HORUS_TEST_ENDPOINTS: "1", ...overrides });
	const dbHandle = await createDb("pglite://memory");
	await dbHandle.migrate();
	const deps = createDeps(env, dbHandle.db);
	const app = createApp(deps);
	return {
		app,
		deps,
		env,
		dbHandle,
		async request(path, init = {}) {
			const { json, cookie, origin, ...rest } = init;
			const headers = new Headers(rest.headers);
			if (origin !== null) headers.set("origin", origin ?? TEST_ORIGIN);
			if (cookie) headers.set("cookie", cookie);
			let body = rest.body;
			if (json !== undefined) {
				headers.set("content-type", "application/json");
				body = JSON.stringify(json);
			}
			return app.fetch(new Request(`http://api.test${path}`, { ...rest, headers, body }), { ip: "127.0.0.1" });
		},
		close: () => dbHandle.close(),
	};
}

/** Response body for assertions. Tests assert on shape, so this is deliberately loose. */
// biome-ignore lint/suspicious/noExplicitAny: test helper
export const body = async <T = any>(res: Response): Promise<T> => (await res.json()) as T;
