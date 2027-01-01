/** The real `DesktopDeps`: this computer, the CLI's key store, the API, and the `yard` executable itself. */
import { spawn } from "node:child_process";
import { appendFileSync, chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cpus, hostname, totalmem } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { compareVersions, VERSION_RE } from "@yard/shared";
import { loadAssignments, loadSavedAccounts, loadSharedFolders } from "../windows/account.ts";
import { createApiClient } from "@yard/shared/client";
import type { CheckResult, ServerKind } from "@yard/shared/desktop";
import type { RequestedBy } from "@yard/shared/protocol";
import { apiUrl, unwrap } from "../cli/api.ts";
import { readKey, useApi } from "../cli/credentials.ts";
import { controlRequest } from "../control/socket.ts";
import { type Probe, runChecks } from "../deps/check.ts";
import { autoUpdateOn, loadHistory, setAutoUpdate } from "../desktop-update.ts";
import { startDockerDesktop } from "../docker-install.ts";
import { hostExec } from "../exec.ts";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { installedServices, recentLogs } from "../service.ts";
import { reportedVersion } from "../update.ts";
import type { SetupEvent } from "../setup-steps.ts";
import { defaultServerDataDir } from "../cli/server.ts";
import { loadConnections } from "../cli/connect.ts";
import { DEFAULT_API_URL } from "../cli/util.ts";
import type { Account, DesktopDeps, ExistingRunner } from "./backend.ts";

/** The web app's address for an API address when the API does not say (`/v1/health`): `api.useyard.app` → `useyard.app`. */
export const webOrigin = (api: string) => api.replace(/\/\/api\./, "//").replace(/\/$/, "");

/** The server on this computer (`yard server`, started by the desktop app): loopback only, fixed ports. */
export const LOCAL_API_URL = "http://127.0.0.1:8787";
export const LOCAL_WEB_URL = "http://127.0.0.1:8080";

export const serverKind = (apiUrl: string): ServerKind => (apiUrl === DEFAULT_API_URL ? "official" : apiUrl === LOCAL_API_URL ? "local" : "custom");

/** `/v1/health` of a Yard API: its web app's address, or null when it does not answer as one. */
async function health(apiUrl: string, timeoutMs = 3_000): Promise<{ webUrl: string | null } | null> {
	try {
		const res = await fetch(`${apiUrl}/v1/health`, { signal: AbortSignal.timeout(timeoutMs) });
		if (!res.ok) return null;
		const body = (await res.json()) as { ok?: boolean; version?: string; webUrl?: string };
		if (body.ok !== true || typeof body.version !== "string") return null;
		return { webUrl: typeof body.webUrl === "string" ? body.webUrl.replace(/\/$/, "") : null };
	} catch {
		return null;
	}
}

/** An API address as people type it: `yard.example.com` → `https://yard.example.com`, no trailing slash, http(s) only. */
export function normalizeApiUrl(input: string): string {
	const raw = input.trim();
	const withScheme = /^[a-z]+:\/\//i.test(raw) ? raw : `https://${raw}`;
	if (!URL.canParse(withScheme)) throw new Error("that is not a web address");
	const url = new URL(withScheme);
	if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("the address must start with https:// (or http:// on your own network)");
	return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

function openUrl(url: string): Promise<void> {
	const argv = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
	return hostExec(argv, { timeoutMs: 5_000 }).then(() => {});
}

async function account(url: string, key: string): Promise<Account | null> {
	const client = createApiClient({ baseUrl: url, headers: { authorization: `Bearer ${key}` } });
	const me = await unwrap(client.GET("/v1/auth/me"));
	return { apiUrl: url, user: { id: me.user.id, name: me.user.name, email: me.user.email }, orgs: me.orgs.map((o) => ({ id: o.id, slug: o.slug, name: o.name })) };
}

/**
 * Starts `yard server` on this computer in the background (its own process, so closing the window or quitting the app
 * leaves it running, like the runner), logging to `server.log` in its data folder, and waits up to a minute for it.
 */
let starting: Promise<void> | null = null;
function startLocalServer(serverArgv: string[]): Promise<void> {
	// One start at a time: the window's poll and a press of "Use" may ask together.
	starting ??= launchLocalServer(serverArgv).finally(() => (starting = null));
	return starting;
}

async function launchLocalServer(serverArgv: string[]): Promise<void> {
	if (await health(LOCAL_API_URL, 1_000)) return;
	const dataDir = defaultServerDataDir();
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const log = openSync(join(dataDir, "server.log"), "a", 0o600);
	const child = spawn(serverArgv[0]!, [...serverArgv.slice(1), "--data-dir", dataDir, "--host", "127.0.0.1", "--port", "8080", "--api-port", "8787", "--public-url", LOCAL_WEB_URL, "--api-url", LOCAL_API_URL], { detached: true, stdio: ["ignore", log, log], windowsHide: true });
	child.unref();
	closeSync(log);
	for (let i = 0; i < 60; i++) {
		if (await health(LOCAL_API_URL, 1_000)) return;
		if (child.exitCode !== null) throw new Error(`the server on this computer stopped (exit ${child.exitCode}); see ${join(dataDir, "server.log")}`);
		await Bun.sleep(1_000);
	}
	throw new Error(`the server on this computer did not answer within a minute; see ${join(dataDir, "server.log")}`);
}

export function hostDesktopDeps(input: { version: string; compiled: boolean; defaultDataDir: string; yardArgv: string[]; serverArgv: string[]; probe: () => Probe; boxImage: () => string }): DesktopDeps {
	const yardCopy = (dataDir: string) => join(dataDir, "bin", process.platform === "win32" ? "yard.exe" : "yard");
	const sameDir = (a: string, b: string) => (process.platform === "win32" ? resolve(a).toLowerCase() === resolve(b).toLowerCase() : resolve(a) === resolve(b));
	/**
	 * The `yard` the runner of `dataDir` starts: its service's program when that is a `yard` build (a terminal install's
	 * `~/.yard/bin/yard`, `/usr/local/bin/yard`), else the desktop copy in the data folder; null when there is neither.
	 */
	const runnerExe = (dataDir: string): string | null => {
		const program = installedServices().find((s) => sameDir(s.instance.dataDir, dataDir))?.program ?? null;
		if (program && /^yard(\.exe)?$/i.test(basename(program)) && existsSync(program)) return program;
		return existsSync(yardCopy(dataDir)) ? yardCopy(dataDir) : null;
	};
	/** What `<bin> version` says (every build knows it), or null when it does not run or says something else. */
	const versionOf = async (bin: string): Promise<string | null> => {
		const res = await hostExec([bin, "version"], { timeoutMs: 15_000 }).catch(() => null);
		let v = res?.code === 0 ? reportedVersion(res.stdout) : null;
		// A build or wrapper that answers as JSON (`{"version":"…"}`).
		if (v?.startsWith("{")) {
			try {
				v = (JSON.parse(v) as { version?: string }).version ?? null;
			} catch {
				v = null;
			}
		}
		return v && VERSION_RE.test(v) ? v : null;
	};
	const url = () => apiUrl();
	/** Where "Open Yard" and new workspaces go: what the API says, else the guess from its address. */
	const webUrlOf = async (api: string) => (await health(api))?.webUrl ?? (api === LOCAL_API_URL ? LOCAL_WEB_URL : webOrigin(api));
	const authed = async () => {
		const key = await readKey(hostExec, url());
		if (!key) throw new Error("not signed in");
		return createApiClient({ baseUrl: url(), headers: { authorization: `Bearer ${key}` } });
	};
	return {
		version: input.version,
		platform: process.platform,
		hostname: () => hostname().split(".")[0] || "This computer",
		spec: () => ({ cpus: cpus().length, memBytes: totalmem() }),
		defaultDataDir: input.defaultDataDir,
		// `yard connect` is a command of `yard` itself: the argv of `yard runner` without its last word.
		yardCli: input.yardArgv.at(-1) === "runner" ? input.yardArgv.slice(0, -1) : input.yardArgv,
		installYard(dataDir) {
			// A checkout (tests, development) runs as it is.
			if (!input.compiled) return null;
			const bin = yardCopy(dataDir);
			mkdirSync(dirname(bin), { recursive: true });
			copyFileSync(process.execPath, bin);
			if (process.platform !== "win32") chmodSync(bin, 0o755);
			return [bin, "runner"];
		},
		installedYard: (dataDir) => (input.compiled && existsSync(yardCopy(dataDir)) ? [yardCopy(dataDir), "runner"] : null),
		isolation(dataDir) {
			if (process.platform !== "win32") return null;
			const saved = loadSavedAccounts(dataDir);
			const names = new Set(saved?.accounts.map((a) => a.name) ?? []);
			return { on: !!saved, accounts: names.size, inUse: Object.values(loadAssignments(dataDir)).filter((n) => names.has(n)).length, shared: loadSharedFolders(dataDir) };
		},
		runsApi: {
			async orgApps(org) {
				return (await unwrap((await authed()).GET("/v1/orgs/{org}/apps", { params: { path: { org } } }))).apps;
			},
			async projectApps(project) {
				return (await unwrap((await authed()).GET("/v1/projects/{project}/apps", { params: { path: { project } } }))).apps;
			},
			move: async (id, runnerId) => unwrap((await authed()).POST("/v1/apps/{id}/move", { params: { path: { id } }, body: { runnerId } })),
			wake: async (id) => unwrap((await authed()).POST("/v1/apps/{id}/wake", { params: { path: { id } } })),
			stop: async (id) => unwrap((await authed()).POST("/v1/apps/{id}/stop", { params: { path: { id } } })),
		},
		async workspaceNames(ids) {
			const client = await authed();
			const out: Record<string, string | { name: string; slug: string }> = {};
			await Promise.all(
				ids.map(async (ws) => {
					const got = await client.GET("/v1/workspaces/{ws}", { params: { path: { ws } } }).catch(() => null);
					const w = got?.data as { name?: string; slug?: string } | undefined;
					if (w?.name) out[ws] = w.slug ? { name: w.name, slug: w.slug } : w.name;
				}),
			);
			return out;
		},
		// Windows paths compare without case.
		serviceInstalled: (dataDir) => {
			const key = (p: string) => (process.platform === "win32" ? resolve(p).toLowerCase() : resolve(p));
			return installedServices().some((s) => key(s.instance.dataDir) === key(dataDir));
		},
		appendTrace(dataDir, line) {
			const file = join(dataDir, "logs", "desktop.log");
			mkdirSync(dirname(file), { recursive: true });
			// Kept small: started again once it passes 1 MB.
			if (existsSync(file) && statSync(file).size > 1_000_000) writeFileSync(file, "");
			appendFileSync(file, `${line}\n`);
		},
		async runnerYard(dataDir) {
			const bin = runnerExe(dataDir);
			return bin ? { path: bin, version: await versionOf(bin) } : null;
		},
		async refreshYard(dataDir) {
			if (!input.compiled) return false;
			// The file the service starts: the desktop copy, or the `yard` a terminal install put in its bin folder.
			const bin = runnerExe(dataDir);
			if (!bin) return false;
			// Its own version; one that cannot say (broken) is replaced too.
			const theirs = await versionOf(bin);
			// Never downgrade: the runner updates its copy itself, and that build may be newer than this app's.
			if (theirs && compareVersions(input.version, theirs) <= 0) return false;
			// A running executable cannot be overwritten on Windows, but it can be renamed: the runner on it keeps running
			// until the service restarts it from the new copy.
			const old = `${bin}.old`;
			try {
				rmSync(old, { force: true });
				renameSync(bin, old);
			} catch (err) {
				// `/usr/local/bin/yard` from an install as root, say: this account may not replace it.
				throw new Error(`cannot replace ${bin} (${err instanceof Error ? err.message : String(err)}); update it with: yard update, or run the install script again`);
			}
			try {
				copyFileSync(process.execPath, bin);
			} catch (err) {
				renameSync(old, bin);
				throw err;
			}
			if (process.platform !== "win32") chmodSync(bin, 0o755);
			return true;
		},
		async yard(args, onEvent, stdin, argv) {
			const proc = Bun.spawn([...(argv ?? input.yardArgv), ...args, "--json"], { stdin: stdin === undefined ? "ignore" : "pipe", stdout: "pipe", stderr: "pipe" });
			// Commands without JSON events (`config set`) say why they stopped on stderr: kept as the task's last lines.
			const stderr = new Response(proc.stderr as ReadableStream<Uint8Array>).text().catch(() => "");
			if (stdin !== undefined && proc.stdin) {
				proc.stdin.write(stdin);
				await proc.stdin.end();
			}
			let buffered = "";
			for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
				buffered += new TextDecoder().decode(chunk);
				let nl = buffered.indexOf("\n");
				while (nl >= 0) {
					const line = buffered.slice(0, nl).trim();
					buffered = buffered.slice(nl + 1);
					if (line.startsWith("{")) {
						try {
							onEvent(JSON.parse(line) as SetupEvent);
						} catch {
							// Not an event.
						}
					}
					nl = buffered.indexOf("\n");
				}
			}
			const code = await proc.exited;
			if (code !== 0) for (const line of (await stderr).split("\n").map((l) => l.trim()).filter(Boolean).slice(-5)) onEvent({ type: "detail", text: line });
			return code;
		},
		checks: (dataDir, mode): Promise<CheckResult[]> => runChecks(input.probe(), { dataDir, mode, boxImage: input.boxImage() }),
		savedMode(dataDir) {
			// RUNNER_MODE wins over the saved choice, as it does for the runner itself (config.ts).
			const env = process.env.RUNNER_MODE;
			if (env === "docker" || env === "direct") return env;
			return loadPersistedConfig(dataDir)?.mode ?? null;
		},
		async account() {
			const key = await readKey(hostExec, url());
			return key ? account(url(), key) : null;
		},
		openUrl,
		async startDocker() {
			const argv = startDockerDesktop(process.platform);
			if (argv) await hostExec(argv, { timeoutMs: 15_000 });
		},

		async createWorkspace(org, name, runnerId) {
			const made = await unwrap((await authed()).POST("/v1/orgs/{org}/workspaces", { params: { path: { org } }, body: { name, runnerId } }));
			return { url: `${await webUrlOf(url())}/${org}/w/${made.slug}` };
		},
		control: (dataDir, req) => controlRequest(dataDir, req),
		prepareDataDir(dataDir: string, given: RequestedBy | null) {
			mkdirSync(dataDir, { recursive: true, mode: 0o700 });
			const saved = loadPersistedConfig(dataDir)?.control;
			// Before the first connection nobody is known yet: one saved earlier stays.
			const owner = given ?? saved?.owner;
			// The desktop app's default is "Workspaces I approved"; a runner it adopts keeps the level it has.
			updatePersistedConfig(dataDir, { desktop: true, control: { level: saved?.level ?? "approved", paused: saved?.paused ?? false, approvedWorkspaces: saved?.approvedWorkspaces ?? [], blockedWorkspaces: saved?.blockedWorkspaces ?? [], ...(owner ? { owner } : {}) } });
		},
		existingRunners(): ExistingRunner[] {
			const dirs = new Set<string>();
			for (const s of installedServices()) dirs.add(s.instance.dataDir);
			if (existsSync(join(input.defaultDataDir, "config.json"))) dirs.add(input.defaultDataDir);
			return [...dirs].map((dataDir) => {
				const saved = loadPersistedConfig(dataDir);
				return { dataDir, desktop: saved?.desktop === true, enrolled: !!saved?.token };
			});
		},
		recentLogs: (dataDir, lines = 50) => recentLogs(hostExec, dataDir, undefined, lines),
		connections: (dataDir) => loadConnections(dataDir),
		updates(dataDir) {
			const h = loadHistory(dataDir);
			const auto = autoUpdateOn(dataDir, serverKind(url()) === "local");
			return { notice: h.notice ?? null, entries: h.entries.slice(-20), auto, available: auto ? null : (h.available?.version ?? null) };
		},
		setAutoUpdate: (dataDir, on) => setAutoUpdate(dataDir, on, serverKind(url()) === "local"),
		async server() {
			const api = url();
			const answer = await health(api);
			return { kind: serverKind(api), apiUrl: api, webUrl: answer?.webUrl ?? (answer ? webOrigin(api) : null), reachable: !!answer };
		},
		async useServer(kind, given) {
			if (kind === "official") return useApi(DEFAULT_API_URL);
			if (kind === "local") {
				await startLocalServer(input.serverArgv);
				return useApi(LOCAL_API_URL);
			}
			const api = normalizeApiUrl(given ?? "");
			if (!(await health(api))) throw new Error(`${api} does not answer as a Yard API (${api}/v1/health). Check the address: it is the API's, not the web app's.`);
			useApi(api);
		},
		async ensureLocalServer() {
			if (serverKind(url()) === "local") await startLocalServer(input.serverArgv);
		},
	};
}
