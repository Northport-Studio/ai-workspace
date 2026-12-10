/** `yard update` and `yard server update-guard`: installing the newest build, and putting the previous one back. */
import { chmodSync, rmSync } from "node:fs";
import { dirname } from "node:path";
import { checkoutRoot, compiled } from "../compiled.ts";
import { loadConfig, type RunnerConfig } from "../config.ts";
import { guardPlanPath, readGuardPlan, runGuard } from "../desktop-update.ts";
import { hostExec } from "../exec.ts";
import { readRuntimeStatus } from "../instance-lock.ts";
import { log } from "../log.ts";
import { controlService, currentTarget, findInstance, restartAllServices, serviceName } from "../service.ts";
import { type AvailableUpdate, checkForUpdate, checkoutUpdateCommands, installUpdate, pathNotice, shadowingYard, updateNotice } from "../update.ts";
import { RUNNER_VERSION } from "../version.ts";
import { actionBlock } from "../windows/setup.ts";
import { dataDirFlag, fail, say } from "./runner-shared.ts";
import { DEFAULT_API_URL, has } from "./util.ts";

/**
 * A `yard` the shell does not find: the line that puts its folder on `PATH`, on stderr so that what a command
 * prints for scripts (`yard version`) stays what it was. Only an installed build has a folder of its own.
 */
export function sayPathNotice(): void {
	const notice = compiled ? pathNotice(dirname(process.execPath), { exe: process.execPath }) : null;
	// Framed: a plain line here was lost among the setup's step lines.
	if (notice) fail(actionBlock("add yard to your PATH", notice.split("\n")));
}

/** The path and version of another `yard` that the shell finds before this one, or null. */
export async function shadowedBy(): Promise<{ path: string; version: string | null } | null> {
	if (!compiled) return null;
	const path = shadowingYard(process.execPath);
	if (!path) return null;
	const res = await hostExec([path, "version"], { timeoutMs: 5_000 });
	const version = res.code === 0 ? (res.stdout.trim().split("\n")[0] ?? "").replace(/^yard\s+/, "") || null : null;
	return { path, version };
}

/** `yard update`: swap the executable for the newest build and restart the service. `--force` installs the newest build again. */
export async function update(config: RunnerConfig): Promise<number> {
	// Builds are public: a machine that was never enrolled asks the hosted Yard.
	const api = config.apiUrl ?? DEFAULT_API_URL;
	const force = has("force");
	let available: AvailableUpdate | null;
	try {
		available = await checkForUpdate(api, { force });
	} catch (err) {
		fail(`could not ask ${api} for the newest build: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	if (!available) {
		say(force ? `${api} serves no builds, so there is nothing to install` : `yard ${RUNNER_VERSION} is up to date`);
		sayPathNotice();
		return force ? 1 : 0;
	}
	const same = available.latest === available.current;
	if (has("check")) {
		// `--check --force` only reports: nothing is downloaded.
		say(same ? `yard ${RUNNER_VERSION} is up to date (yard update --force installs it again)` : updateNotice(available, checkoutRoot));
		return 0;
	}
	if (!compiled) return updateCheckout(available, same);
	say(same ? `reinstalling ${available.latest}…` : `updating ${available.current} → ${available.latest}…`);
	try {
		await installUpdate(available, process.execPath, hostExec);
	} catch (err) {
		fail(`update failed: ${err instanceof Error ? err.message : err}`);
		return 1;
	}
	say(`installed ${available.latest} at ${process.execPath}`);
	// Every runner service on this machine runs this same executable.
	const t = currentTarget();
	const restarted = await restartAllServices(hostExec, t);
	for (const r of restarted) say(r.restarted ? `service ${serviceName(r.instance, t)} restarted (${r.instance.dataDir}) ✓` : `could not restart ${serviceName(r.instance, t)} (${r.instance.dataDir}): yard server service status${dataDirFlag(r.instance.dataDir)}`);
	if (!restarted.length) say("restart Yard to use it (stop the running one, then: yard server start)");
	sayPathNotice();
	return 0;
}

/**
 * `yard update` on a checkout: it runs as `bun`, so there is no executable to swap. Without `--pull` it prints the
 * commands that update it, with the checkout's folder; with `--pull` it runs them (a clean tree, a fast-forward only)
 * and restarts the services as `yard update` does for a build.
 */
async function updateCheckout(available: AvailableUpdate, same: boolean): Promise<number> {
	const root = checkoutRoot ?? process.cwd();
	const commands = checkoutUpdateCommands(root);
	if (!has("pull")) {
		say(`${same ? `${available.latest} cannot be reinstalled` : `${available.latest} is available`}, but Yard here runs from a checkout (${root}), so yard update cannot swap it.`);
		say("Update the checkout with:");
		for (const line of commands) say(`  ${line}`);
		say("then restart Yard. Or run: yard update --pull (does the same and restarts the service)");
		return 1;
	}
	const git = (args: string[]) => hostExec(["git", "-C", root, ...args], { timeoutMs: 5 * 60_000 });
	const status = await git(["status", "--porcelain", "--untracked-files=no"]);
	if (status.code !== 0) {
		fail(`could not read the checkout at ${root}: ${status.stderr.trim() || "git status failed"}`);
		return 1;
	}
	if (status.stdout.trim()) {
		fail(`the checkout at ${root} has changes; commit or stash them first, nothing was pulled:\n${status.stdout.trimEnd()}`);
		return 1;
	}
	say(`pulling ${root}…`);
	const pull = await git(["pull", "--ff-only"]);
	if (pull.code !== 0) {
		fail(`git pull --ff-only failed (is the branch ahead of or diverged from its upstream?): ${pull.stderr.trim()}`);
		return 1;
	}
	say("bun install…");
	const install = await hostExec([process.execPath, "install"], { cwd: root, timeoutMs: 10 * 60_000 });
	if (install.code !== 0) {
		fail(`bun install failed: ${install.stderr.trim()}`);
		return 1;
	}
	const t = currentTarget();
	const restarted = await restartAllServices(hostExec, t);
	for (const r of restarted) say(r.restarted ? `service ${serviceName(r.instance, t)} restarted (${r.instance.dataDir}) ✓` : `could not restart ${serviceName(r.instance, t)} (${r.instance.dataDir}): yard server service status${dataDirFlag(r.instance.dataDir)}`);
	if (!restarted.length) say("updated; restart Yard to use it (stop the running one, then start it again)");
	return 0;
}

/** `yard server update-guard`: started by `startUpdateGuard` from the previous build; waits, then keeps or puts back. */
export async function updateGuardCommand(): Promise<number> {
	const config = loadConfig();
	const plan = readGuardPlan(config.dataDir);
	if (!plan) return 0;
	const t = currentTarget();
	const inst = findInstance(config.dataDir, t);
	const outcome = await runGuard(plan, {
		readStatus: () => readRuntimeStatus(plan.dataDir),
		restore: async () => {
			await controlService("stop", hostExec, t, inst).catch(() => {});
			await Bun.write(plan.target, Bun.file(plan.previous));
			chmodSync(plan.target, 0o755);
		},
		restart: () => controlService("start", hostExec, t, inst),
	});
	rmSync(guardPlanPath(plan.dataDir), { force: true });
	log.info("update_guard_done", { from: plan.from, to: plan.to, outcome, ...(outcome === "rolled_back" ? { code: "YRD-UPDATE-001" } : {}) });
	return 0;
}
