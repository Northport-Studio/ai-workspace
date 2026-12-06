import "./polyfills.ts";
import { LONG_REQUEST } from "@yard/shared/client";
import { LINK_MAX_FRAME_BYTES } from "@yard/shared/protocol";
import { createApp } from "./app.ts";
import { convertOldChats } from "./lib/chat/chat-conversion.ts";
import { createDb, resolveDatabaseUrl, type DbHandle } from "./db/client.ts";
import { createDeps, type AppDeps } from "./deps.ts";
import { loadEnv, type Env } from "./env.ts";
import { hubRoute } from "./ws/hub.ts";
import { runnerLinkRoute } from "./ws/runner-link.ts";
import { terminalRoute } from "./ws/terminal.ts";
import { websocketHandlers, type WsData } from "./ws/router.ts";
import { forwardedClient } from "./lib/client-ip.ts";
import { startSearchBackfill } from "./lib/search-index.ts";
import { startOutboxWorker } from "./lib/entities/systems.ts";
import { startModWorker } from "./lib/mods/webhooks.ts";


export interface BootOptions {
	env?: Env;
	/** Reuse an already-open database (tests). */
	dbHandle?: DbHandle;
	port?: number;
	/** The address to listen on; every interface unless given (`yard server` keeps to 127.0.0.1 by default). */
	hostname?: string;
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
	await deps.cluster.start(env.DATABASE_URL);
	// No turn survives a restart as such: cut-off turns are queued to carry on once their runner is connected, and work
	// left running in the box is still followed. The projects then read as their chats do, in this order.
	// First, every chat with no place of its own becomes a project, so nothing below carries one on as it was.
	await convertOldChats(deps);
	await deps.chats.recover();
	await deps.containers.recover();
	// After the recovery above: an item left resolving by the restart is looked at again.
	await deps.mergeQueue.start();
	// Goals were removed: their rows stay in the database unread, and nothing drives them any more.
	// Buckets from before the registry become registry entries; every workspace is pinned to the one holding its files.
	await deps.storage.importLegacy();
	await deps.storageMoves.resume();
	if (env.NODE_ENV !== "test") deps.retention.start((name, job) => deps.cluster.leader(name, job));
	if (env.NODE_ENV !== "test") deps.vaultMigration.start((name, job) => deps.cluster.leader(name, job));
	if (env.NODE_ENV !== "test") deps.workspaces.startSetupSweep((name, job) => deps.cluster.leader(name, job));
	if (env.NODE_ENV !== "test") deps.direct.startChecks();
	if (env.NODE_ENV !== "test") deps.hosting.start();
	if (env.NODE_ENV !== "test") deps.monitors.start();
	if (env.NODE_ENV !== "test") deps.actions.start();
	if (env.NODE_ENV !== "test") deps.status.start();
	// What was there before search: docs, uploads, projects and comments are indexed once.
	if (env.NODE_ENV !== "test") startSearchBackfill(deps, (name, job) => deps.cluster.leader(name, job));
	if (env.NODE_ENV !== "test") startOutboxWorker(deps, (name, job) => deps.cluster.leader(name, job));
	// Mod webhooks that came in, and mod systems on a schedule.
	if (env.NODE_ENV !== "test") startModWorker(deps, (name, job) => deps.cluster.leader(name, job));

	deps.links.handle("api.time", () => ({ time: new Date().toISOString() }));
	deps.wsRoutes.push(runnerLinkRoute(deps), terminalRoute(deps), hubRoute(deps));
	const app = createApp(deps);

	const server = Bun.serve<WsData>({
		port: options.port ?? env.PORT,
		...(options.hostname ? { hostname: options.hostname } : {}),
		async fetch(req, srv) {
			const url = new URL(req.url);
			// A private preview's host is not the API: the request goes to a port in a project's box (docs/previews.md).
			if (deps.previews.owns(req.headers.get("host") ?? url.hostname)) return deps.previews.fetch(req, srv);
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
			// git and transfer calls wait on the runner for minutes: the idle timeout below must not cut them off (the
			// proxy in front then answers 502 without CORS headers, which the browser reports as "Failed to fetch").
			if (LONG_REQUEST.test(url.pathname)) srv.timeout(req, 0);
			// Rate limits key on the client address; behind trusted proxies, the entry the nearest of them added
			// (`TRUST_PROXY_HOPS` from the right), never one the client wrote itself.
			const forwarded = env.TRUST_PROXY ? forwardedClient(req.headers.get("x-forwarded-for"), env.TRUST_PROXY_HOPS) : undefined;
			return app.fetch(req, { ip: forwarded || srv.requestIP(req)?.address });
		},
		// Bun's default is 10 seconds, shorter than many requests that wait on a runner; 255 is its maximum.
		idleTimeout: 255,
		// The runner link's limit: both ends refuse a larger frame themselves (`fitsLinkFrame`), so this never closes a link.
		websocket: { ...websocketHandlers, idleTimeout: 120, maxPayloadLength: LINK_MAX_FRAME_BYTES },
	});

	const port = server.port ?? env.PORT;
	return {
		url: `http://localhost:${port}`,
		port,
		deps,
		async stop() {
			deps.containers.shutdown();
			deps.mergeQueue.shutdown();

			deps.repos.shutdown();
			deps.chats.shutdown();
			deps.retention.stop();
			deps.status.stop();

			deps.hosting.stop();
			await deps.cluster.stop();
			// Force-closing can wait on sockets whose close handlers are still running; do not let shutdown hang on them.
			await Promise.race([server.stop(true), Bun.sleep(1_000)]);
			if (!options.dbHandle) await dbHandle.close();
		},
	};
}

if (import.meta.main) {
	const api = await bootApi();
	console.log(JSON.stringify({ tag: "api_listening", url: api.url }));
}
