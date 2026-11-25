/** The real `DesktopDeps`: this computer, the CLI's key store, the API, and the `yard` executable itself. */
import { chmodSync, copyFileSync, existsSync, mkdirSync } from "node:fs";
import { hostname } from "node:os";
import { dirname, join } from "node:path";
import { createApiClient } from "@yard/shared/client";
import type { RequestedBy } from "@yard/shared/protocol";
import { apiUrl, unwrap } from "../cli/api.ts";
import { readKey, saveLogin } from "../cli/credentials.ts";
import { controlRequest } from "../control/socket.ts";
import { type CheckResult, type Probe, runChecks } from "../deps/check.ts";
import { autoUpdateOn, loadHistory, setAutoUpdate } from "../desktop-update.ts";
import { startDockerDesktop } from "../docker-install.ts";
import { hostExec } from "../exec.ts";
import { loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { installedServices, recentLogs } from "../service.ts";
import type { SetupEvent } from "../setup-steps.ts";
import type { Account, DesktopDeps, ExistingRunner } from "./backend.ts";

/** The web app's address for an API address: `api.useyard.app` → `useyard.app`. */
export const webOrigin = (api: string) => api.replace(/\/\/api\./, "//").replace(/\/$/, "");

function openUrl(url: string): Promise<void> {
	const argv = process.platform === "darwin" ? ["open", url] : process.platform === "win32" ? ["cmd", "/c", "start", "", url] : ["xdg-open", url];
	return hostExec(argv, { timeoutMs: 5_000 }).then(() => {});
}

async function account(url: string, key: string): Promise<Account | null> {
	const client = createApiClient({ baseUrl: url, headers: { authorization: `Bearer ${key}` } });
	const me = await unwrap(client.GET("/v1/auth/me"));
	return { apiUrl: url, user: { id: me.user.id, name: me.user.name, email: me.user.email }, orgs: me.orgs.map((o) => ({ id: o.id, slug: o.slug, name: o.name })) };
}

export function hostDesktopDeps(input: { version: string; compiled: boolean; defaultDataDir: string; yardArgv: string[]; probe: () => Probe; boxImage: () => string }): DesktopDeps {
	const yardCopy = (dataDir: string) => join(dataDir, "bin", process.platform === "win32" ? "yard.exe" : "yard");
	const url = () => apiUrl();
	const authed = async () => {
		const key = await readKey(hostExec, url());
		if (!key) throw new Error("not signed in");
		return createApiClient({ baseUrl: url(), headers: { authorization: `Bearer ${key}` } });
	};
	return {
		version: input.version,
		platform: process.platform,
		defaultDataDir: input.defaultDataDir,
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
		async startSignIn() {
			const client = createApiClient({ baseUrl: url() });
			const started = await unwrap(client.POST("/v1/cli/login/start", { body: { hostname: hostname().slice(0, 120) || "this computer", scopes: ["read", "write", "runners"] } }));
			const wait = (async (): Promise<Account | null> => {
				const until = Date.parse(started.expiresAt);
				while (Date.now() < until) {
					await Bun.sleep(Math.max(1, started.interval) * 1000);
					const answer = await unwrap(client.POST("/v1/cli/login/poll", { body: { deviceToken: started.deviceToken } })).catch(() => null);
					if (!answer) continue;
					if (answer.status === "approved" && answer.key) {
						const who = await account(url(), answer.key);
						await saveLogin(hostExec, url(), answer.key, { keyId: answer.keyId ?? null, email: who?.user.email ?? "", name: who?.user.name ?? "" });
						return who;
					}
					if (answer.status === "denied" || answer.status === "expired") return null;
				}
				return null;
			})();
			return { code: started.code, verifyUrl: started.verifyUrl, wait };
		},
		openUrl,
		async startDocker() {
			const argv = startDockerDesktop(process.platform);
			if (argv) await hostExec(argv, { timeoutMs: 15_000 });
		},
		async createRunner(name) {
			const made = await unwrap((await authed()).POST("/v1/me/runners", { body: { name } }));
			return { runnerId: made.runner.id, token: made.token };
		},
		async createWorkspace(org, name, runnerId) {
			const made = await unwrap((await authed()).POST("/v1/orgs/{org}/workspaces", { params: { path: { org } }, body: { name, runnerId } }));
			return { url: `${webOrigin(url())}/${org}/w/${made.slug}` };
		},
		control: (dataDir, req) => controlRequest(dataDir, req),
		prepareDataDir(dataDir: string, owner: RequestedBy) {
			mkdirSync(dataDir, { recursive: true, mode: 0o700 });
			const saved = loadPersistedConfig(dataDir)?.control;
			// The desktop app's default is "Workspaces I approved"; a runner it adopts keeps the level it has.
			updatePersistedConfig(dataDir, { desktop: true, control: { level: saved?.level ?? "approved", paused: saved?.paused ?? false, approvedWorkspaces: saved?.approvedWorkspaces ?? [], blockedWorkspaces: saved?.blockedWorkspaces ?? [], owner } });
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
		recentLogs: (dataDir) => recentLogs(hostExec, dataDir, undefined, 50),
		updates(dataDir) {
			const h = loadHistory(dataDir);
			const auto = autoUpdateOn(dataDir);
			return { notice: h.notice ?? null, entries: h.entries.slice(-20), auto, available: auto ? null : (h.available?.version ?? null) };
		},
		setAutoUpdate,
	};
}
