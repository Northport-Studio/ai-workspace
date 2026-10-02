import { createApp } from "./app.ts";
import { createDb, resolveDatabaseUrl, type DbHandle } from "./db/client.ts";
import { createDeps, type AppDeps } from "./deps.ts";
import { loadEnv, type Env } from "./env.ts";
import { websocketHandlers, type WsData } from "./ws/router.ts";

export interface BootOptions {
	env?: Env;
	/** Reuse an already-open database (tests). */
	dbHandle?: DbHandle;
	port?: number;
}

export interface RunningApi {
	url: string;
	port: number;
	deps: AppDeps;
	stop(): Promise<void>;
}

/** Boots the API: migrate, then listen. WebSocket upgrades are matched before Hono. */
export async function bootApi(options: BootOptions = {}): Promise<RunningApi> {
	const env = options.env ?? loadEnv();
	const dbHandle = options.dbHandle ?? (await createDb(resolveDatabaseUrl(env)));
	await dbHandle.migrate();

	const deps = createDeps(env, dbHandle.db);
	const app = createApp(deps);

	const server = Bun.serve<WsData>({
		port: options.port ?? env.PORT,
		async fetch(req, srv) {
			const url = new URL(req.url);
			if (url.pathname.startsWith("/ws")) {
				for (const route of deps.wsRoutes) {
					const params = route.match(url);
					if (!params) continue;
					const result = await route.upgrade(req, params);
					if (result instanceof Response) return result;
					if (srv.upgrade(req, { data: { route, data: result } })) return undefined;
					return new Response("upgrade failed", { status: 400 });
				}
				return new Response("not found", { status: 404 });
			}
			return app.fetch(req, { ip: srv.requestIP(req)?.address });
		},
		websocket: { ...websocketHandlers, idleTimeout: 120, maxPayloadLength: 16 * 1024 * 1024 },
	});

	const port = server.port ?? env.PORT;
	return {
		url: `http://localhost:${port}`,
		port,
		deps,
		async stop() {
			await server.stop(true);
			if (!options.dbHandle) await dbHandle.close();
		},
	};
}

if (import.meta.main) {
	const api = await bootApi();
	console.log(JSON.stringify({ tag: "api_listening", url: api.url }));
}
