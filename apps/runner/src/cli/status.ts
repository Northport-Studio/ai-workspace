/** `yard status`, `yard runner status` and `yard runner doctor`: what this machine is, and what it can do. */
import { existsSync } from "node:fs";
import { detectCapabilities } from "../capabilities.ts";
import { checkoutRoot, compiled } from "../compiled.ts";
import { isRoot, loadConfig, orgRoot, type RunnerConfig } from "../config.ts";
import { hostExec } from "../exec.ts";
import { readRuntimeStatus, type RuntimeStatus, runningInstance } from "../instance-lock.ts";
import { orgNamespace } from "../orgs.ts";
import { configPath, loadPersistedConfig } from "../persist.ts";
import { currentTarget, findInstance, logFile, serviceFile } from "../service.ts";
import { checkForUpdate, updateNotice } from "../update.ts";
import { encryptionKeyFingerprint } from "../vault/keys.ts";
import { RUNNER_VERSION } from "../version.ts";
import { apiUrl as cliServer, connectHint, explain, NotSignedIn, session, unwrap } from "./api.ts";
import { hostingClash } from "./hosting.ts";
import { dataDirFlag, say, when } from "./runner-shared.ts";
import { toolsStep } from "./setup.ts";
import { DEFAULT_API_URL, has, serverLabel } from "./util.ts";

/** The orgs added with `add-org` as `yard runner status` lists them: saved, and what the running service says of each. */
function orgsStatus(orgs: NonNullable<ReturnType<typeof loadPersistedConfig>>["orgs"] & {}, runtime: RuntimeStatus | null) {
	return orgs.map((o) => {
		const live = runtime?.orgs?.find((l) => l.id === o.id);
		const state = live ? (live.connected ? "connected" : "connecting") : o.failed ? "failed" : runtime ? "not open" : "Yard not running";
		return { id: o.id, state, runnerId: live?.runnerId ?? null, since: live?.changedAt ?? o.failed?.at ?? null, ...(o.failed && !live ? { reason: o.failed.reason, fix: `yard runner add-org ${o.id} <token>   (a new token from Yard → Computers; it replaces the old one)` } : {}) };
	});
}

/** What `yard runner status` prints: the saved configuration, the running runner, its organizations. */
async function runnerStatus(config: RunnerConfig) {
	const available = await checkForUpdate(config.apiUrl ?? DEFAULT_API_URL, { timeoutMs: 4_000 }).catch(() => null);
	const runtime = readRuntimeStatus(config.dataDir);
	const saved = loadPersistedConfig(config.dataDir);
	const file = serviceFile(currentTarget(), findInstance(config.dataDir));
	const status = {
		version: RUNNER_VERSION,
		dataDir: config.dataDir,
		configFile: configPath(config.dataDir),
		apiUrl: config.apiUrl,
		enrolled: !!config.token,
		token: !config.token ? "none" : config.tokenFromEnv ? "from the environment" : saved?.enrolledAt ? `saved, confirmed ${saved.enrolledAt}` : "token saved, not confirmed yet",
		mode: config.mode,
		boxImage: config.mode === "docker" ? config.boxImage : null,
		logFile: logFile(config.dataDir),
		runningPid: runningInstance(config.dataDir),
		running: runtime ? { pid: runtime.pid, startedAt: runtime.startedAt, by: runtime.service ?? "terminal", connected: runtime.connected, runnerId: runtime.runnerId, since: runtime.changedAt } : null,
		// Each added org has a key of its own, in its directory: what its admin compares.
		orgs: await Promise.all(orgsStatus(saved?.orgs ?? [], runtime).map(async (o) => ({ ...o, encryptionKey: await encryptionKeyFingerprint(orgNamespace(config.dataDir, o.id).dir) }))),
		service: existsSync(file) ? file : null,
		latest: available?.latest ?? RUNNER_VERSION,
		// What an admin compares before approving this runner's vault access (decision 22).
		encryptionKey: await encryptionKeyFingerprint(orgRoot(config)),
	};
	return { status, available };
}

/** `yard status`: which Yard, who the terminal acts as, and this machine's runner. `--json` for scripts. */
async function overviewCommand(config: RunnerConfig): Promise<number> {
	const server = cliServer();
	const official = server === DEFAULT_API_URL;
	let user: { name: string; email: string } | null = null;
	let signedOut: string | null = null;
	try {
		const s = await session();
		const me = await unwrap(s.client.GET("/v1/auth/me"));
		user = { name: me.user.name, email: me.user.email };
	} catch (err) {
		signedOut = err instanceof NotSignedIn ? `not signed in: ${connectHint(server)}` : explain(err);
	}
	const { status: runner } = await runnerStatus(config);
	if (has("json")) {
		say(JSON.stringify({ server, official, user, runner }, null, 2));
		return 0;
	}
	const running = runner.running && runner.runningPid === runner.running.pid ? runner.running : null;
	const runnerLine = !runner.enrolled
		? `not set up on this machine (${connectHint(server)}, and choose to run workspaces on it)`
		: running
			? `${running.connected ? `connected as ${running.runnerId}` : "running, not connected"} since ${when(running.since)} · ${running.by}${runner.apiUrl && runner.apiUrl !== server ? ` · to ${serverLabel(runner.apiUrl)}` : ""}`
			: `set up, not running (yard runner service start${dataDirFlag(config.dataDir)})`;
	say(`${"Server".padEnd(9)}${serverLabel(server)} (${official ? "official" : "self-hosted"})`);
	say(`${"You".padEnd(9)}${user ? `${user.name} <${user.email}>` : signedOut}`);
	say(`${"Computer".padEnd(9)}${runnerLine}`);
	for (const o of runner.orgs) say(`${"".padEnd(9)}+ org ${o.id}: ${o.state}${"reason" in o && o.reason ? ` (${o.reason})` : ""}`);
	// Only a refused token needs a new one: a new computer in place of one that works leaves the org's workspaces and vault key on it.
	if (runner.orgs.some((o) => "reason" in o)) say(`${"".padEnd(9)}An org whose token was rejected gets a new token with yard connect (choose that organization); its data under orgs/<id> stays. Any other failure: update and restart Yard.`);
	return 0;
}

/** `yard status` (the overview, `overview`) and `yard runner status` (the runner's JSON). */
export async function statusCommand(overview: boolean): Promise<number> {
	const config = loadConfig();
	if (overview) return overviewCommand(config);
	const { status, available } = await runnerStatus(config);
	say(JSON.stringify(status, null, 2));
	if (available) say(updateNotice(available, checkoutRoot));
	return 0;
}

/** `yard runner doctor [--fix]`: what this machine reports, or (`--fix`) the setup's tools check. */
export async function doctorCommand(): Promise<number> {
	const config = loadConfig();
	// `--fix`: the tools check of the setup, with its offers to install what is missing, on a runner set up already.
	if (has("fix")) {
		if (config.mode !== "direct") {
			say("Docker mode: the box image brings git, git-lfs and the agent CLIs. Rebuild it with: yard runner up --rebuild");
			return 0;
		}
		const ok = await toolsStep(`restart Yard so it uses them: yard runner service restart${dataDirFlag(config.dataDir)}`);
		return ok ? 0 : 1;
	}
	const image = config.driver === "docker" ? await hostExec(["docker", "image", "inspect", "--format", "{{.Id}}", config.boxImage]) : null;
	say(
		JSON.stringify(
			{
				version: RUNNER_VERSION,
				compiled,
				root: isRoot(),
				dataDir: config.dataDir,
				homeRoot: config.homeRoot,
				mode: config.mode,
				containerized: config.driver === "docker",
				driver: config.driver,
				posixMode: config.posixMode,
				boxImage: config.boxImage,
				boxImagePresent: image ? image.code === 0 : null,
				enrolled: !!(config.apiUrl && config.token),
				service: serviceFile(currentTarget(), findInstance(config.dataDir)),
				direct: config.directListen ? { listen: config.directListen, tls: !!(config.directCert && config.directKey) ? "certificate files" : "none here (a proxy or tunnel in front must terminate https)" } : null,
				hosting: { listen: config.hosting.listen, clash: hostingClash(config), doctor: "yard runner hosting doctor" },
				capabilities: await detectCapabilities(config),
			},
			null,
			2,
		),
	);
	return 0;
}
