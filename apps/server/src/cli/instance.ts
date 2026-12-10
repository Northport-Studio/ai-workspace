/**
 * `yard server instance`: a whole Yard instance from this one executable (docs/self-hosting.md). It serves the API, with its
 * database in-process (PGlite in the data folder) unless DATABASE_URL names a Postgres server, and the web app; with
 * `--runner` it also runs a runner on this machine, registered with the instance as an official runner, so every
 * organization on it can put workspaces there.
 *
 *   yard server instance                          http://localhost:8080, data in ~/.yard-server
 *   yard server instance --runner                 and a runner on this machine (Docker, or --runner-mode direct)
 *   yard server instance --host 0.0.0.0 --public-url https://yard.example.com --api-url https://api.yard.example.com
 *
 * A compiled `yard` carries the web app and the database migrations inside itself (`yard-server-assets`, packed by
 * scripts/release/runner.ts); a checkout serves apps/web/build and apps/api/drizzle.
 */
import { chmodSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, normalize, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { isRoot } from "../config.ts";
import { loadPersistedConfig } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";
import { arg, fail, has, say } from "./util.ts";

export const INSTANCE_USAGE = `yard server instance: run a whole Yard (API, web app and database) on this machine

  yard server instance [--data-dir <dir>] [--port 8080] [--api-port 8787] [--host 127.0.0.1]
              [--public-url <web address>] [--api-url <api address>]
              [--runner] [--runner-mode docker|direct]

  --data-dir     where the database, the master key and the runner's files are kept (default ~/.yard-server)
  --port         the web app's port (default 8080); --api-port the API's (default 8787)
  --host         the address both listen on (default 127.0.0.1: this machine only; 0.0.0.0 for every interface)
  --public-url   the web app's address as people's browsers reach it (default http://localhost:<port>)
  --api-url      the API's address as browsers and runners reach it (default http://localhost:<api-port>)
  --runner       also run a runner here, shared with every organization on this instance (needs Docker,
                 or --runner-mode direct to run agents as this user without containers)

Environment variables of the API (DATABASE_URL, EMAIL_TRANSPORT, GITHUB_APP_*, S3_*, …) are passed through;
docs/self-hosting.md lists them. Point the desktop app or the CLI at it with: yard server connect --server <api-url>`;

/** Web app files and migrations, from the executable or from the checkout. */
interface ServerAssets {
	web: (path: string) => Blob | null;
	migrationsDir: string;
	/** Yard's own mods (the API's catalog reads YARD_MODS_DIR). */
	modsDir: string;
	compiled: boolean;
}

const BUNDLE_PREFIX = "yard-server-assets";

/** The bundle a compiled `yard` carries: `{ web, drizzle, mods }`, each `{ path: base64 }`, gzipped JSON. */
async function embeddedBundle(): Promise<{ web: Record<string, string>; drizzle: Record<string, string>; mods?: Record<string, string> } | null> {
	const blob = Bun.embeddedFiles.find((f) => (f as Blob & { name?: string }).name?.startsWith(BUNDLE_PREFIX));
	if (!blob) return null;
	return JSON.parse(gunzipSync(new Uint8Array(await blob.arrayBuffer())).toString("utf8"));
}

/** A path inside the web app: no `..`, no leading slash. */
const clean = (path: string) => normalize(decodeURIComponent(path)).replace(/^([/\\])+/, "").replace(/\\/g, "/");

async function loadAssets(dataDir: string): Promise<ServerAssets | string> {
	const bundle = await embeddedBundle();
	if (bundle) {
		// Migrations and Yard's own mods are read from folders: unpacked fresh at every start, so an update brings its own.
		const unpack = (dir: string, files: Record<string, string>) => {
			rmSync(dir, { recursive: true, force: true });
			mkdirSync(dir, { recursive: true });
			for (const [path, b64] of Object.entries(files)) {
				const target = join(dir, clean(path));
				mkdirSync(dirname(target), { recursive: true });
				writeFileSync(target, Buffer.from(b64, "base64"));
			}
		};
		const migrationsDir = join(dataDir, "migrations");
		const modsDir = join(dataDir, "mods");
		unpack(migrationsDir, bundle.drizzle);
		unpack(modsDir, bundle.mods ?? {});
		const files = new Map(Object.entries(bundle.web).map(([path, b64]) => [clean(path), new Blob([Buffer.from(b64, "base64")], { type: Bun.file(path).type })]));
		return { web: (path) => files.get(path) ?? null, migrationsDir, modsDir, compiled: true };
	}
	const repo = resolve(import.meta.dir, "..", "..", "..", "..");
	const build = join(repo, "apps", "web", "build");
	if (!existsSync(join(build, "200.html"))) return `no web build in ${build}: run \`bun run build:web\` first, or use a compiled yard (bun run build:runner).`;
	return {
		web: (path) => {
			const file = join(build, path);
			return file.startsWith(build) && path && existsSync(file) && !path.endsWith("/") ? Bun.file(file) : null;
		},
		migrationsDir: join(repo, "apps", "api", "drizzle"),
		modsDir: join(repo, "mods"),
		compiled: false,
	};
}

/** The web app: its files, `/config.js` pointing it at the API, and `200.html` for every other path (a static SPA). */
function serveWeb(assets: ServerAssets, options: { hostname: string; port: number; apiUrl: string }) {
	const config = `window.__YARD_CONFIG__ = ${JSON.stringify({ apiUrl: options.apiUrl })};\n`;
	return Bun.serve({
		hostname: options.hostname,
		port: options.port,
		fetch(req) {
			const path = clean(new URL(req.url).pathname);
			if (path === "config.js") return new Response(config, { headers: { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" } });
			if (path.split("/").includes("..")) return new Response("bad path", { status: 400 });
			for (const candidate of [path, `${path}.html`, path ? `${path}/index.html` : "index.html"]) {
				const file = assets.web(candidate);
				if (file) return new Response(file, { headers: { "cache-control": candidate.startsWith("_app/immutable/") ? "public, max-age=31536000, immutable" : "no-cache" } });
			}
			const app = assets.web("200.html");
			return app ? new Response(app, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" } }) : new Response("not found", { status: 404 });
		},
	});
}

/** The master key that seals stored secrets: made once, 0600, and kept with the data. */
function ensureMasterKey(path: string): void {
	if (existsSync(path)) return;
	mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
	writeFileSync(path, randomBytes(32), { mode: 0o600 });
	chmodSync(path, 0o600);
}

export const defaultServerDataDir = () => (process.platform === "linux" && isRoot() ? "/var/lib/yard-server" : join(homedir(), ".yard-server"));

const LOCAL_RUNNER_FILE = "local-runner.json";

export async function instanceCommand(selfArgv: () => string[]): Promise<number> {
	if (has("help") || process.argv[3] === "help") {
		say(INSTANCE_USAGE);
		return 0;
	}
	const dataDir = resolve(arg("data-dir") ?? process.env.YARD_SERVER_DATA_DIR ?? defaultServerDataDir());
	const hostname = arg("host") ?? "127.0.0.1";
	const port = Number(arg("port") ?? 8080);
	const apiPort = Number(arg("api-port") ?? 8787);
	if (!Number.isInteger(port) || !Number.isInteger(apiPort) || port === apiPort) {
		fail("--port and --api-port must be two different port numbers.");
		return 1;
	}
	const webUrl = (arg("public-url") ?? `http://localhost:${port}`).replace(/\/+$/, "");
	const apiUrl = (arg("api-url") ?? `http://localhost:${apiPort}`).replace(/\/+$/, "");
	const runnerMode = arg("runner-mode") ?? "docker";
	if (runnerMode !== "docker" && runnerMode !== "direct") {
		fail("--runner-mode is docker or direct.");
		return 1;
	}
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });

	const assets = await loadAssets(dataDir);
	if (typeof assets === "string") {
		fail(assets);
		return 1;
	}
	const masterKeyPath = join(dataDir, "master.key");
	if (!process.env.MASTER_KEY) ensureMasterKey(masterKeyPath);

	// What the operator set wins; these are a single machine's defaults.
	const env: Record<string, string | undefined> = {
		NODE_ENV: "production",
		DATABASE_URL: `pglite://${join(dataDir, "db")}`,
		MASTER_KEY_PATH: masterKeyPath,
		PUBLIC_WEB_URL: webUrl,
		PUBLIC_API_URL: apiUrl,
		WEB_ORIGINS: webUrl,
		// The first person to sign in may make themselves the admin at /admin: only on a localhost address (lib/admin.ts).
		IGNORE_INITIAL_ADMIN: "1",
		// No email is sent unless a transport is set up: accounts are verified without a code then.
		EMAIL_VERIFICATION: process.env.EMAIL_TRANSPORT && process.env.EMAIL_TRANSPORT !== "console" ? "1" : "0",
		LOG_REQUESTS: "0",
		...process.env,
		PORT: String(apiPort),
	};
	// The mod catalog reads this when its module loads, so it is set before the imports below.
	process.env.YARD_MODS_DIR ??= assets.modsDir;
	// On its own and first: the polyfill must run before the API's modules (polyfills.ts).
	await import("../../../api/src/polyfills.ts");
	const { loadEnv } = await import("../../../api/src/env.ts");
	const { createDb } = await import("../../../api/src/db/client.ts");
	const { embeddedPgliteOptions } = await import("../../../api/src/db/pglite-embedded.ts");
	const { bootApi } = await import("../../../api/src/index.ts");
	const { registerLocalRunner } = await import("../../../api/src/lib/local-runner.ts");

	const apiEnv = loadEnv(env);
	const databaseUrl = apiEnv.DATABASE_URL!;
	const dbHandle = await createDb(databaseUrl, { migrationsDir: assets.migrationsDir, ...(databaseUrl.startsWith("pglite://") && assets.compiled ? { pglite: await embeddedPgliteOptions() } : {}) });
	const api = await bootApi({ env: apiEnv, dbHandle, port: apiPort, hostname });
	const web = serveWeb(assets, { hostname, port, apiUrl });

	let runner: ReturnType<typeof Bun.spawn> | null = null;
	if (has("runner")) {
		const runnerDir = join(dataDir, "runner");
		const base = [...selfArgv(), "--data-dir", runnerDir];
		if (loadPersistedConfig(runnerDir)?.token) {
			runner = Bun.spawn([...base, "start"], { stdio: ["ignore", "inherit", "inherit"] });
		} else {
			const made = await registerLocalRunner(api.deps, "This machine");
			writeFileSync(join(dataDir, LOCAL_RUNNER_FILE), `${JSON.stringify({ runnerId: made.runnerId })}\n`, { mode: 0o600 });
			runner = Bun.spawn([...base, "up", "--server", apiUrl, "--token-stdin", "--no-service", "--no-install-docker", "--mode", runnerMode, ...(runnerMode === "direct" ? ["--yes"] : [])], { stdin: "pipe", stdout: "inherit", stderr: "inherit" });
			const stdin = runner.stdin as import("bun").FileSink;
			stdin.write(made.setupToken);
			await stdin.end();
		}
	}

	say(`
Yard ${RUNNER_VERSION} (beta) is running.

  Open      ${webUrl}
  API       ${apiUrl}
  Data      ${dataDir}${existsSync(join(dataDir, LOCAL_RUNNER_FILE)) && runner ? `\n  Computer  this machine (${runnerMode})` : ""}

Create an account at ${webUrl}; the first person can make themselves the instance admin at ${webUrl}/admin.
${runner ? "" : "Add a computer in Admin → Computers, or start this again with --runner to run workspaces on this machine.\n"}Press Ctrl+C to stop.`);

	await new Promise<void>((done) => {
		process.on("SIGINT", done);
		process.on("SIGTERM", done);
	});
	if (runner) {
		runner.kill("SIGTERM");
		await Promise.race([runner.exited, Bun.sleep(15_000)]);
	}
	web.stop(true);
	await api.stop();
	await dbHandle.close();
	return 0;
}
