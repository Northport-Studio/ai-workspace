/**
 * `yard connect` (also `yard login`, `yard runner connect`, and Yard for desktop's "Connect this computer"): the
 * machine's side of the connect flow (apps/api/src/v1/runner-connect.ts). It asks the API for a code and a link, waits
 * while the person confirms in the browser and chooses what the machine may do, and gets the CLI's API key and one
 * setup token per runner it now is. Nothing is copied by hand. `cli.ts` keeps the key (as `yard login --with-key`
 * does), enrols the first runner (`up`) and adds the others as organizations (`addOrg`).
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { cpus, hostname, totalmem } from "node:os";
import { join } from "node:path";
import { createApiClient, unwrap } from "@yard/shared/client";
import type { RunnerConnectRegistration } from "@yard/shared/contract";
import type { Connection } from "@yard/shared/desktop";
import { writeFileAtomic } from "../persist.ts";
import { RUNNER_VERSION } from "../version.ts";

export type Registration = RunnerConnectRegistration;

const CONNECTIONS_FILE = "connections.json";

export function loadConnections(dataDir: string): Connection[] {
	const file = join(dataDir, CONNECTIONS_FILE);
	if (!existsSync(file)) return [];
	try {
		const parsed = JSON.parse(readFileSync(file, "utf8")) as Connection[];
		return Array.isArray(parsed) ? parsed : [];
	} catch {
		return [];
	}
}

/** Adds (or replaces, by runner id) what was connected; tokens never go into this file. */
export function saveConnections(dataDir: string, added: Connection[]): void {
	const kept = loadConnections(dataDir).filter((c) => !added.some((a) => a.runnerId === c.runnerId));
	writeFileAtomic(join(dataDir, CONNECTIONS_FILE), `${JSON.stringify([...kept, ...added], null, 2)}\n`, 0o600);
}

export function forgetConnection(dataDir: string, local: string): void {
	const left = loadConnections(dataDir).filter((c) => c.local !== local);
	writeFileAtomic(join(dataDir, CONNECTIONS_FILE), `${JSON.stringify(left, null, 2)}\n`, 0o600);
}

/** The namespace an organization's runner gets on this machine: its org id, which `add-org` accepts. */
export const localIdFor = (r: Pick<Registration, "orgId" | "runnerId">) => r.orgId ?? r.runnerId;

export function thisMachine(mode: "docker" | "direct") {
	return {
		hostname: (hostname() || "this computer").slice(0, 120),
		os: process.platform === "darwin" || process.platform === "win32" ? process.platform : ("linux" as const),
		arch: process.arch,
		mode,
		cpus: cpus().length,
		memBytes: totalmem(),
		version: RUNNER_VERSION,
	};
}

export interface ConnectHooks {
	/** The code and the link, as soon as there are: shown, and opened in a browser when there is one. */
	onCode(code: string, verifyUrl: string, expiresAt: string): void;
	/**
	 * Approved in the browser: whether to go on. Yard for desktop's web app approves the code in its own page, so the
	 * computer waits for the person's yes in the app's own screen first (`--confirm-file`). No: nothing is kept.
	 */
	confirm?(registrations: Registration[]): Promise<boolean>;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
}

/** `key`: the CLI's API key, only for purpose `connect`. `registrations` may be empty then (the terminal only). */
export type ConnectResult = { ok: true; registrations: Registration[]; key?: string; keyId?: string } | { ok: false; reason: string };

/**
 * Starts a connection and waits for the browser: until it is confirmed, refused, or expires. `connect`: the CLI key
 * and, when the person chose it, runners; `setup` / `add`: runners only (what `yard runner connect` asked for before).
 */
/**
 * `--confirm-file`: waits for Yard for desktop to write `yes` or `no` into `file` (the person's answer in its own
 * screen), at most `ms`. The file is removed once read, so an answer never carries over to the next connection.
 */
export async function waitForConfirm(file: string, ms = 5 * 60_000, sleep: (ms: number) => Promise<void> = (t) => Bun.sleep(t), now: () => number = Date.now): Promise<boolean> {
	const until = now() + ms;
	while (now() < until) {
		if (existsSync(file)) {
			const answer = readFileSync(file, "utf8").trim();
			rmSync(file, { force: true });
			return answer === "yes";
		}
		await sleep(250);
	}
	return false;
}

export async function connectRunner(apiUrl: string, mode: "docker" | "direct", purpose: "connect" | "setup" | "add", hooks: ConnectHooks): Promise<ConnectResult> {
	const client = createApiClient({ baseUrl: apiUrl });
	const sleep = hooks.sleep ?? ((ms: number) => Bun.sleep(ms));
	const now = hooks.now ?? Date.now;
	const body = { machine: thisMachine(mode), purpose };
	const started = await unwrap(purpose === "connect" ? client.POST("/v1/connect/start", { body }) : client.POST("/v1/runners/connect/start", { body }));
	hooks.onCode(started.code, started.verifyUrl, started.expiresAt);
	const until = Date.parse(started.expiresAt);
	const poll = { body: { deviceToken: started.deviceToken } };
	while (now() < until) {
		await sleep(Math.max(1, started.interval) * 1000);
		const answer = await unwrap(purpose === "connect" ? client.POST("/v1/connect/poll", poll) : client.POST("/v1/runners/connect/poll", poll)).catch(() => null);
		if (!answer || answer.status === "pending") continue;
		if (answer.status === "approved" && hooks.confirm && !(await hooks.confirm(answer.registrations ?? []))) return { ok: false, reason: "it was not confirmed on this computer" };
		if (answer.status === "approved" && purpose === "connect" && (answer.key || answer.registrations?.length))
			return { ok: true, registrations: answer.registrations ?? [], ...(answer.key ? { key: answer.key, keyId: answer.keyId } : {}) };
		if (answer.status === "approved" && answer.registrations?.length) return { ok: true, registrations: answer.registrations };
		if (answer.status === "denied") return { ok: false, reason: "the connection was refused in the browser" };
		return { ok: false, reason: "the connection expired before it was confirmed" };
	}
	return { ok: false, reason: "the connection expired before it was confirmed (15 minutes)" };
}
