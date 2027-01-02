import "./polyfills.ts";
import { LONG_REQUEST } from "@yard/shared/client";
import { LINK_MAX_FRAME_BYTES } from "@yard/shared/protocol";
import { createApp } from "./app.ts";
import { createDb, resolveDatabaseUrl, type DbHandle } from "./db/client.ts";
import { createDeps, type AppDeps } from "./deps.ts";
import { loadEnv, type Env } from "./env.ts";
import { hubRoute } from "./ws/hub.ts";
import { runnerLinkRoute } from "./ws/runner-link.ts";
import { terminalRoute } from "./ws/terminal.ts";
import { websocketHandlers, type WsData } from "./ws/router.ts";
import { forwardedClient } from "./lib/client-ip.ts";
import { envSourceOf, withInstanceSettings } from "./lib/instance-settings.ts";
import { startSearchBackfill } from "./lib/search-index.ts";
import { startWorkTimers } from "./lib/work-timers.ts";
import { watchCounts } from "./lib/counts.ts";
import { startAgentWorkWatch } from "./lib/agent-work.ts";
import { startFlowBundleWriter } from "./lib/automations/bundles.ts";
import { startDiskFlowWatch } from "./lib/automations/disk.ts";
import { startDraftWatch } from "./lib/automations/draft.ts";
import { startPhotoPurge } from "./lib/photo-purge.ts";
import { startLoginSweeper } from "./lib/logins.ts";
import { startOutboxWorker } from "./lib/entities/systems.ts";
import { startModWorker } from "./lib/mods/webhooks.ts";
import { DigestSender } from "./lib/digest.ts";
import { retryFeedbackToYard } from "./lib/feedback-to-yard.ts";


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

/**
 * Boots the API: migrate and recover what cannot wait, listen, then start the rest (the merge queues, storage moves and
 * the periodic jobs) in the background. WebSocket upgrades are matched before Hono.
 */
export async function bootApi(options: BootOptions = {}): Promise<RunningApi> {
	const loaded = options.env ?? loadEnv();
	const dbHandle = options.dbHandle ?? (await createDb(resolveDatabaseUrl(loaded)));
	await dbHandle.migrate();
	// The admin panel's instance settings, where the environment leaves them unset (read once, here).
	// An `env` handed in is its own source: what it sets wins over the panel, and nothing of this process's does.
	const env = await withInstanceSettings(loaded, dbHandle.db, options.env ? envSourceOf(options.env) : process.env);

	const deps = createDeps(env, dbHandle.db);
	await deps.cluster.start(env.DATABASE_URL);
	// No turn survives a restart as such: cut-off turns are queued to carry on once their runner is connected, and work
	// left running in the box is still followed. The projects then read as their chats do, in this order.
	await deps.chats.recover();
	await deps.containers.recover();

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

	// What can wait until the server listens. Goals were removed: their rows stay in the database unread.
	// The email digest (O11): off where mail is not configured.
	const digest = new DigestSender(deps);
	let feedbackWork = Promise.resolve();
	const retryFeedback = () => { feedbackWork = retryFeedbackToYard(deps).catch((error) => console.error(JSON.stringify({ tag: "feedback_retry_failed", error: String(error) }))); };
	const feedbackTimer = env.NODE_ENV !== "test" ? setInterval(retryFeedback, 60_000) : null;
	feedbackTimer?.unref();
	const started = (async () => {
		// After the recovery above: an item left resolving by the restart is looked at again.
		await deps.mergeQueue.start();
		await deps.storageMoves.resume();
		if (env.NODE_ENV === "test") return;
		deps.retention.start();
		digest.start();
		deps.vaultMigration.start();
		deps.dataMigrations.start();
		deps.metaMirror.start();
		deps.layoutMoves.start();
		deps.runMoves.startFailover();
		// DM20: indexed automations written out as `.flow` bundles.
		startFlowBundleWriter(deps);
		// Automations agents write as files become drafts; what agents are making shows in its app.
		startDiskFlowWatch(deps);
		startDraftWatch(deps);
		startAgentWorkWatch(deps);
		startPhotoPurge(deps);
		startLoginSweeper(deps);
		deps.workspaces.startSetupSweep();
		deps.direct.startChecks();
		deps.hosting.start();
		deps.monitors.start();
		deps.actions.start();
		deps.status.start();
		// What was there before search: docs, uploads, projects and comments are indexed once.
		startSearchBackfill(deps);
		startOutboxWorker(deps);
		// Mod webhooks that came in, and mod systems on a schedule.
		startModWorker(deps);
		// Plan W: the item queue (Start work) and the inbox's time snoozes and scheduled replies.
		startWorkTimers(deps);
		// F38: the sidebar's counts follow item and run events (one `counts` send a second per project and app).
		watchCounts(deps.db, deps.broker);
	})().catch((err) => console.error(JSON.stringify({ tag: "api_start_failed", error: String(err) })));

	const port = server.port ?? env.PORT;
	return {
		url: `http://localhost:${port}`,
		port,
		deps,
		async stop() {
			await started;
			if (feedbackTimer) clearInterval(feedbackTimer);
			await feedbackWork;
			deps.scheduler.stop();
			deps.containers.shutdown();
			deps.mergeQueue.shutdown();

			deps.repos.shutdown();
			deps.chats.shutdown();
			deps.retention.stop();
			digest.stop();
			deps.layoutMoves.stop();
			deps.runMoves.stop();
			deps.metaMirror.stop();
			deps.status.stop();

			deps.hosting.stop();
			await deps.remoteRuns.shutdown();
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
