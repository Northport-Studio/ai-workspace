/**
 * `yard desktop`: serves Yard for desktop's window on 127.0.0.1 — its built pages (`apps/desktop/dist`) and a small
 * JSON API over `DesktopBackend`. The Tauri shell starts it, reads the address from `--port-file`, and opens its
 * window there. Every API call carries the session key the shell got with the address (in the URL fragment, which no
 * request sends), so another program or a web page on this computer cannot drive it.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { RemoteRunChoice } from "@yard/shared";
import { ControlLevel } from "@yard/shared/protocol";
import { z } from "zod";
import { writeFileAtomic } from "../persist.ts";
import type { DesktopBackend } from "./backend.ts";

const Body = {
	install: z.object({ dep: z.enum(["docker", "git", "python", "wsl"]) }),
	fix: z.object({ fix: z.string().max(40) }),
	setup: z.object({ mode: z.enum(["docker", "direct"]).optional() }),
	adopt: z.object({ dataDir: z.string().max(1000) }),
	check: z.object({ mode: z.enum(["docker", "direct"]).optional() }),
	mode: z.object({ mode: z.enum(["docker", "direct"]) }),
	removeOrg: z.object({ local: z.string().min(1).max(64) }),
	service: z.object({ action: z.enum(["start", "stop"]) }),
	isolation: z.object({ on: z.boolean() }),
	shared: z.object({ workspace: z.string().min(1).max(200), path: z.string().min(1).max(1000), allow: z.boolean(), write: z.boolean().optional() }),
	logs: z.object({ lines: z.number().int().min(10).max(2000).optional() }),
	workspace: z.object({ org: z.string().max(80), name: z.string().trim().min(1).max(60) }),
	/** `choice`: the answer to a remote run's prompt. */
	answer: z.object({ approvalId: z.string().max(64), approve: z.boolean(), remember: z.boolean().optional(), choice: RemoteRunChoice.optional() }),
	level: z.object({ level: ControlLevel }),
	workspaceId: z.object({ workspaceId: z.string().min(1).max(64) }),
	activity: z.object({ limit: z.number().int().min(1).max(2000).optional(), method: z.string().max(64).optional() }),
	autoUpdate: z.object({ on: z.boolean() }),
	server: z.object({ kind: z.enum(["official", "custom", "local"]), apiUrl: z.string().max(500).optional() }),
	runStart: z.object({ workspace: z.string().min(1).max(64), kind: z.enum(["run", "playtest"]).optional() }),
	runStop: z.object({ id: z.string().min(1).max(64) }),
};

export interface DesktopServer {
	url: string;
	key: string;
	stop(): void;
}

function same(a: string, b: string): boolean {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}

const CONTENT_TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".json": "application/json" };

export function serveDesktop(backend: DesktopBackend, options: { ui: string | null; port?: number; portFile?: string; key?: string }): DesktopServer {
	const key = options.key ?? randomBytes(24).toString("base64url");
	const ui = options.ui ? resolve(options.ui) : null;
	const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
	const fail = (err: unknown, status = 400) => json({ error: err instanceof Error ? err.message : String(err) }, status);

	const api = async (path: string, req: Request): Promise<Response> => {
		const body = req.method === "POST" ? await req.json().catch(() => ({})) : {};
		const parse = <T>(schema: z.ZodType<T>) => schema.parse(body);
		switch (`${req.method} ${path}`) {
			case "GET /api/state":
				return json(await backend.state());
			case "GET /api/trace": {
				// Never waits on anything: it answers while /api/state hangs, so the window can say where.
				const after = Number(new URL(req.url).searchParams.get("after") ?? 0) || 0;
				return json({ lines: backend.trace.filter((l) => l.n > after) });
			}
			case "POST /api/account":
				await backend.refreshAccount();
				return json({ account: backend.account });
			case "POST /api/server": {
				const s = parse(Body.server);
				await backend.useServer(s.kind, s.apiUrl);
				return json({ server: backend.server, account: backend.account });
			}
			case "POST /api/connect":
				// Answered at once: the window shows the code in /api/state while the browser is waited for.
				void backend.connect().catch(() => {});
				return json({ started: true });
			case "POST /api/check":
				return json({ checks: await backend.check(parse(Body.check).mode) });
			case "POST /api/mode":
				// Answered at once; the window follows the switch in /api/state.
				void backend.setMode(parse(Body.mode).mode).catch(() => {});
				return json({ started: true });
			case "POST /api/install":
				// Answered at once; the window follows the task in /api/state.
				void backend.install(parse(Body.install).dep);
				return json({ started: true });
			case "POST /api/fix":
				void backend.fix(parse(Body.fix).fix);
				return json({ started: true });
			case "POST /api/setup":
				void backend.finishSetup(parse(Body.setup)).catch(() => {});
				return json({ started: true });
			case "POST /api/orgs/add":
				// Answered at once: the window shows the code in /api/state while the browser is waited for.
				void backend.addOrganizations().catch(() => {});
				return json({ started: true });
			case "POST /api/orgs/remove":
				return json({ ok: await backend.removeOrganization(parse(Body.removeOrg).local) });
			case "POST /api/runner/service":
				// Started, not awaited: starting can take a minute and a half (it waits for the runner to come online), longer
				// than a request lives. The window's poll shows the task, and its failure, as it goes.
				void backend.service(parse(Body.service).action).catch(() => {});
				return json({ started: true });
			case "POST /api/isolation":
				// Waits on an administrator prompt: started, not awaited; the poll shows the task.
				void backend.setIsolation(parse(Body.isolation).on).catch(() => {});
				return json({ started: true });
			case "POST /api/isolation/folder": {
				const f = parse(Body.shared);
				return json({ ok: await backend.shareFolder(f.workspace, f.path, f.allow, f.write ?? false) });
			}
			case "POST /api/isolation/more":
				void backend.moreAccounts().catch(() => {});
				return json({ started: true });
			case "POST /api/runner/test":
				return json(await backend.testConnection());
			case "POST /api/logs":
				return json({ lines: await backend.logs(parse(Body.logs).lines) });
			case "POST /api/adopt":
				backend.adopt(parse(Body.adopt).dataDir);
				return json({ ok: true });
			case "POST /api/workspace": {
				const w = parse(Body.workspace);
				return json(await backend.createWorkspace(w.org, w.name));
			}
			case "POST /api/control/answer":
				return json(await backend.control({ op: "answer", ...parse(Body.answer) }));
			case "POST /api/control/level":
				return json(await backend.control({ op: "level", level: parse(Body.level).level }));
			case "POST /api/control/pause":
				return json(await backend.control({ op: "pause" }));
			case "POST /api/control/resume":
				return json(await backend.control({ op: "resume" }));
			case "POST /api/control/allow":
				return json(await backend.control({ op: "allow", workspaceId: parse(Body.workspaceId).workspaceId }));
			case "POST /api/control/block":
				return json(await backend.control({ op: "block", workspaceId: parse(Body.workspaceId).workspaceId }));
			case "POST /api/activity":
				return json(await backend.control({ op: "activity", ...parse(Body.activity) }));
			case "POST /api/updates/auto":
				backend.setAutoUpdate(parse(Body.autoUpdate).on);
				return json({ ok: true });
			case "POST /api/updates/now":
				return json(await backend.updateNow());
			case "POST /api/runs/start": {
				const r = parse(Body.runStart);
				return json(await backend.startRun(r.workspace, r.kind));
			}
			case "POST /api/runs/stop":
				return json(await backend.stopRun(parse(Body.runStop).id));
			case "GET /api/support":
				return json({ text: await backend.supportDetails() });
			default:
				return json({ error: "not found" }, 404);
		}
	};

	const server = Bun.serve({
		hostname: "127.0.0.1",
		port: options.port ?? 0,
		// Bun drops a request idle for 10 seconds; a state answer that waits on a slow runner may take longer.
		idleTimeout: 120,
		async fetch(req) {
			const url = new URL(req.url);
			// Only this window's own pages: no other origin, and only the 127.0.0.1 host it was opened on (DNS rebinding).
			if (url.hostname !== "127.0.0.1") return new Response("forbidden", { status: 403 });
			if (url.pathname.startsWith("/api/")) {
				const origin = req.headers.get("origin");
				if (origin && origin !== url.origin) return new Response("forbidden", { status: 403 });
				if (!same(req.headers.get("x-yard-desktop-key") ?? "", key)) return new Response("forbidden", { status: 403 });
				try {
					return await api(url.pathname, req);
				} catch (err) {
					return fail(err, err instanceof z.ZodError ? 400 : 500);
				}
			}
			if (!ui) return new Response("no window pages here", { status: 404 });
			// The pages: files under the UI folder only, the app's index for anything else.
			const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, "");
			const file = join(ui, rel);
			const target = file.startsWith(ui) && rel && existsSync(file) && !rel.endsWith("/") ? file : join(ui, "index.html");
			const ext = target.slice(target.lastIndexOf("."));
			return new Response(Bun.file(target), { headers: { "content-type": CONTENT_TYPES[ext] ?? "application/octet-stream", "cache-control": "no-store", "content-security-policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'" } });
		},
	});
	const address = `http://127.0.0.1:${server.port}`;
	if (options.portFile) writeFileAtomic(options.portFile, `${JSON.stringify({ url: address, key })}\n`, 0o600);
	return { url: address, key, stop: () => server.stop(true) };
}
