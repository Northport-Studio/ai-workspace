import type { Db } from "./db/client.ts";
import type { Env } from "./env.ts";
import type { WsRoute } from "./ws/router.ts";

/** Everything a request handler or background job may need. Built once in `bootApi`. */
export interface AppDeps {
	env: Env;
	db: Db;
	/** WebSocket endpoints, matched in order before Hono sees the request. */
	wsRoutes: WsRoute<unknown>[];
}

export function createDeps(env: Env, db: Db): AppDeps {
	return { env, db, wsRoutes: [] };
}
