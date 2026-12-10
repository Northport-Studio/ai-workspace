import { existsSync, rmSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfig } from "../config.ts";
import { hostExec } from "../exec.ts";
import { writeFileAtomic } from "../persist.ts";
import { currentTarget, findInstance, serviceFile, serviceState } from "../service.ts";
import { accountFile, accountNames, ASSIGN_FILE, assignAccount, elevatedArgv, grantArgv, loadAssignments, loadSavedAccounts, loadSharedFolders, POOL_SIZE, removeScript, revokeArgv, SHARED_FILE, setupScript, updateSharedFolders } from "../windows/account.ts";
import { dataDirFlag, fail, say } from "./runner-shared.ts";
import { serviceControlCommand } from "./service-cmd.ts";
import { arg, has } from "./util.ts";

/**
 * `yard server isolate on|more|off|status`, `allow <folder> --workspace <id> [--write]`, `deny <folder> --workspace <id>`:
 * direct mode on Windows, each workspace runs as a hidden account of its own, without access to your files or other
 * workspaces' (`windows/account.ts`). `on`, `more` and `off` ask Windows for administrator rights once (UAC) and restart
 * the background service; `allow` and `deny` change which folders outside it one workspace may use, at once.
 */
export async function isolateCommand(): Promise<number> {
	const config = loadConfig();
	const d = dataDirFlag(config.dataDir);
	const sub = process.argv[3] ?? "status";
	const file = accountFile(config.dataDir);
	const saved = loadSavedAccounts(config.dataDir);
	const names = saved?.accounts.map((a) => a.name) ?? [];
	const shared = loadSharedFolders(config.dataDir);
	const assignments = loadAssignments(config.dataDir);
	if (sub === "status") {
		const status = { on: !!saved, accounts: names.length, assigned: assignments, mode: config.mode, shared };
		if (has("json")) console.log(JSON.stringify(status));
		else {
			say(saved ? `Each workspace runs as a hidden account of its own (${names.length} made, ${Object.keys(assignments).length} in use), without access to your files.` : "Workspaces run as you: they can read and change your files.");
			for (const f of shared) say(`  ${f.workspace ?? "every workspace"}: ${f.write ? "read and write" : "read only"} ${f.path}`);
		}
		return 0;
	}
	if (process.platform !== "win32") {
		fail("separate workspace accounts are for direct mode on Windows; elsewhere workspaces run in containers, or as their own Unix users");
		return 1;
	}
	const restart = async () => {
		const t = currentTarget();
		const inst = findInstance(config.dataDir, t);
		if (existsSync(serviceFile(t, inst)) && (await serviceState(hostExec, t, inst)).running) return serviceControlCommand(config, "restart");
		say("It applies when Yard next starts.");
		return 0;
	};
	if (sub === "on" || sub === "more") {
		if (config.mode !== "direct") {
			fail(`this computer runs workspaces in containers already; workspace accounts are for direct mode. Switch with: yard server config set mode direct${d}`);
			return 1;
		}
		if (sub === "on" && saved) {
			say(`Workspaces run as their own accounts already (${names.length}). More with: yard server isolate more${d}`);
			return 0;
		}
		const add = Math.max(1, Math.min(32, Number.parseInt(arg("accounts") ?? String(POOL_SIZE), 10) || POOL_SIZE));
		const all = [...names, ...accountNames(config.dataDir, add, names.length)];
		say(`Windows asks for administrator rights once, to make ${sub === "on" ? `${add} workspace accounts` : `${add} more workspace accounts`}.`);
		const r = Bun.spawnSync(elevatedArgv(setupScript(all, file)), { stdout: "inherit", stderr: "inherit", stdin: "ignore" });
		if (r.exitCode !== 0 || (loadSavedAccounts(config.dataDir)?.accounts.length ?? 0) !== all.length) {
			fail(r.exitCode === 1223 ? "not set up: the administrator prompt was declined." : `not set up: the setup ended with code ${r.exitCode}.`);
			return 1;
		}
		say(`Each workspace now runs as a hidden account of its own (${all.length}), without access to your files or other workspaces'.`);
		return restart();
	}
	if (sub === "off") {
		if (!saved) {
			say("Workspaces run as you already.");
			return 0;
		}
		say("Windows asks for administrator rights once, to remove the workspace accounts.");
		const r = Bun.spawnSync(elevatedArgv(removeScript(names, file)), { stdout: "inherit", stderr: "inherit", stdin: "ignore" });
		if (existsSync(file)) {
			fail(r.exitCode === 1223 ? "not changed: the administrator prompt was declined." : `not changed: the removal ended with code ${r.exitCode}.`);
			return 1;
		}
		rmSync(join(config.dataDir, ASSIGN_FILE), { force: true });
		say("Workspaces run as you again: they can read and change your files.");
		return restart();
	}
	if (sub === "allow" || sub === "deny") {
		const folder = process.argv[4];
		const workspace = arg("workspace");
		if (!folder || folder.startsWith("--") || !workspace) {
			fail(`usage: yard server isolate ${sub} <folder> --workspace <id>${sub === "allow" ? " [--write]" : ""}${d}`);
			return 1;
		}
		const target = { path: resolve(folder), write: has("write"), workspace };
		if (sub === "allow" && !existsSync(target.path)) {
			fail(`${target.path} does not exist`);
			return 1;
		}
		const next = updateSharedFolders(shared, target, sub === "deny");
		writeFileAtomic(join(config.dataDir, SHARED_FILE), `${JSON.stringify(next, null, 2)}\n`, 0o600);
		// At once, for a workspace already running: its account's access to that folder, given or taken back.
		const account = assignments[workspace] ?? (saved && sub === "allow" ? assignAccount(assignments, names, workspace, null)?.name : undefined);
		if (account) {
			if (!assignments[workspace]) writeFileAtomic(join(config.dataDir, ASSIGN_FILE), `${JSON.stringify({ ...assignments, [workspace]: account }, null, 2)}\n`, 0o600);
			const argv = sub === "allow" ? grantArgv(target.path, account, target.write ? "M" : "RX", statSync(target.path).isDirectory()) : revokeArgv(target.path, account);
			const r = Bun.spawnSync(argv, { stdout: "ignore", stderr: "pipe", stdin: "ignore" });
			if (r.exitCode !== 0 && sub === "allow") {
				fail(`could not give ${workspace} ${target.path}: ${r.stderr.toString().trim()}`);
				return 1;
			}
		}
		say(sub === "allow" ? `${workspace} may ${target.write ? "read and change" : "read"} ${target.path}.` : `${workspace} may no longer use ${target.path}.`);
		return 0;
	}
	fail(`usage: yard server isolate on|more|off|status|allow <folder> --workspace <id> [--write]|deny <folder> --workspace <id>${d}`);
	return 1;
}
