/** Checking a computer token with the API, and `yard server enroll`. */
import { detectCapabilities } from "../capabilities.ts";
import { loadConfig, type RunnerConfig } from "../config.ts";
import type { TokenCheck } from "../config-command.ts";
import { loadDevice } from "../device.ts";
import { hostExec } from "../exec.ts";
import { otherInstance, readRuntimeStatus } from "../instance-lock.ts";
import { readOwner } from "../data-dir-owner.ts";
import { Link } from "../link.ts";
import { muteLog, redact } from "../log.ts";
import { currentToken, loadPersistedConfig, updatePersistedConfig } from "../persist.ts";
import { RpcRegistry } from "../rpc.ts";
import { dataDirFlag, fail, say, waitFor } from "./runner-shared.ts";
import { arg, has, serverFor } from "./util.ts";

/** An API URL a token may be sent to: HTTPS, or local, or allowed with --insecure. */
export function apiUrlProblem(apiUrl: string): string | null {
	let parsed: URL;
	try {
		parsed = new URL(apiUrl);
	} catch {
		return `not a URL: ${apiUrl}`;
	}
	const local = ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname);
	if (parsed.protocol !== "https:" && !local && !has("insecure")) return "refusing a non-HTTPS API URL (the computer's token would travel in the clear). Pass --insecure to allow it.";
	return null;
}

/**
 * The handshake alone: does the API accept this token. Saves nothing. Refused fails in seconds; an API that cannot be
 * reached is not a refusal. `device: false` asks without this data directory's device key, so a runner that is not
 * pinned yet is not pinned to it (see `chooseDataDir`).
 */
export async function checkToken(config: RunnerConfig, apiUrl: string, token: string, options: { device?: boolean; ownerDir?: string } = {}): Promise<TokenCheck> {
	const problem = apiUrlProblem(apiUrl);
	if (problem) return { ok: false, refused: true, reason: problem };
	redact(token);
	// Only the handshake: nothing is served until `start`, which sends its capabilities again with every hello.
	// The device goes with the first hello, so the runner is pinned to this machine from the start.
	const link = new Link({ apiUrl, token, registry: new RpcRegistry(), capabilities: () => detectCapabilities(config), ...(options.device === false ? {} : { device: () => loadDevice(config.dataDir, hostExec) }) });
	muteLog(true);
	link.start();
	try {
		await waitFor(() => link.runnerId !== null || link.refusal !== null || link.duplicate, 15_000);
		if (link.runnerId) return { ok: true, runnerId: link.runnerId, org: link.org };
		if (link.refusal) return { ok: false, refused: true, reason: link.refusal };
		// The API knows the token, but this runner is connected already (its service, still on the old settings).
		if (link.duplicate) return { ok: true, runnerId: readOwner(options.ownerDir ?? config.dataDir)?.runnerId ?? (options.ownerDir ? null : readRuntimeStatus(config.dataDir)?.runnerId) ?? "connected elsewhere" };
		if (link.pendingApproval) return { ok: false, refused: false, reason: "an admin has to approve this machine on the Computers page first" };
		return { ok: false, refused: false, reason: `could not reach ${apiUrl}` };
	} finally {
		link.stop();
		muteLog(false);
	}
}

/** A token checked for `add-org`: without the device key first, so asking pins nothing (see `chooseDataDir`). */
export async function checkOrgToken(apiUrl: string, token: string, ownerDir: string): Promise<TokenCheck> {
	let check = await checkToken(loadConfig(), apiUrl, token, { device: false, ownerDir });
	if (!check.ok && check.refused && /refused this machine/.test(check.reason)) check = await checkToken(loadConfig(), apiUrl, token, { ownerDir });
	return check;
}

type Enrolled = { ok: true; runnerId: string; confirmed: true } | { ok: true; confirmed: false; reason: string } | { ok: false; reason: string };

/**
 * Checks the token, then saves it. Called before anything that can fail (Docker, the box image), so a token once
 * given is never lost. An API that cannot be reached right now is no reason to stop: the token is saved unconfirmed,
 * and the first start confirms it.
 */
export async function enroll(config: RunnerConfig, apiUrl: string, token: string): Promise<Enrolled> {
	const result = await checkToken(config, apiUrl, token);
	if (!result.ok && result.refused) return { ok: false, reason: result.reason };
	if (result.ok) {
		const owner = readOwner(config.dataDir);
		if (owner?.runnerId && owner.runnerId !== result.runnerId)
			return {
				ok: false,
				reason: `${config.dataDir} belongs to computer ${owner.runnerId}, not to this token's computer ${result.runnerId}. Give this computer its own data directory (--data-dir <path>), or, when ${owner.runnerId} is gone for good: yard server adopt-data-dir --yes${dataDirFlag(config.dataDir)}`,
			};
	}
	updatePersistedConfig(config.dataDir, { apiUrl, token, enrolledAt: result.ok ? new Date().toISOString() : undefined });
	return result.ok ? { ok: true, runnerId: result.runnerId, confirmed: true } : { ok: true, confirmed: false, reason: result.reason };
}

/** `yard server enroll --token <token> [--server <url>]`. */
export async function enrollCommand(): Promise<number> {
	const given = arg("token");
	const token = given ? currentToken(loadConfig().dataDir, given) : undefined;
	const apiUrl = serverFor(loadPersistedConfig(loadConfig().dataDir)?.apiUrl);
	if (!token) {
		fail("usage: yard server enroll --token <token> [--server <url>]");
		return 1;
	}
	const current = loadConfig();
	const running = otherInstance(current.dataDir);
	if (running !== null) {
		// Its handshake would be refused while the running one holds the link on this token, and a new token would not reach it.
		if (token === current.token && apiUrl === current.apiUrl) say(`already enrolled with this token, and running (pid ${running}).`);
		else fail(`Yard is running on this data directory (pid ${running}). Stop it first, or move the service to the new token with: yard server up --token <token> [--server <url>] --service`);
		return token === current.token && apiUrl === current.apiUrl ? 0 : 1;
	}
	const enrolled = await enroll(current, apiUrl, token);
	if (!enrolled.ok) {
		fail(`enrolment failed: ${enrolled.reason}`);
		return 1;
	}
	say(enrolled.confirmed ? `enrolled as ${enrolled.runnerId}` : `token saved, not confirmed yet (${enrolled.reason}); the first start confirms it`);
	say(`start it with: yard server start${dataDirFlag(current.dataDir)}`);
	return 0;
}
