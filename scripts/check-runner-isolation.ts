/**
 * Checks on a real Docker host what the unit tests can only check as arguments: that boxes of two workspaces cannot
 * reach each other or the cloud metadata address, that hosted apps still start under their isolation flags, and that
 * two members of one workspace cannot read each other's turn environment, credentials or box session inside one box.
 * Run it on a Linux runner as root (the member check makes member uids and chowns their directories; the metadata
 * rule reads iptables):
 *
 *   sudo bun run scripts/check-runner-isolation.ts
 *
 * It creates two box networks and one workspace network for Docker inside (its Sysbox sidecar's, `box/docker-sidecar.ts`)
 * exactly as the runner does (`box/docker.ts`), one throwaway container on each and one
 * Postgres and one service container with `appIsolationArgs` (`hosting/apps.ts`), and one box made with
 * `buildRunArgs` for a workspace with two members (`posix/accounts.ts`), and removes them all at the end.
 * Pulls `busybox`, `debian:bookworm-slim` and `postgres:16-alpine` when missing. Prints one line per check and exits
 * 1 when one fails.
 *
 * With `YARD_TEST_BOX_IMAGE` set to a built box image (`docker/box`), the members' box runs it instead of Debian, and
 * dependencies are checked too: one member's `bun install` leaves `node_modules` the other can install into, directly
 * (the `bun` wrapper) and after the deps cache parks and restores it (the runner's repair, `deps-cache.ts`).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TurnCredentials } from "../apps/runner/src/agent/creds.ts";
import { boxBridge, boxNetwork, boxPasswd, buildExecArgs, buildRunArgs, containerName, DockerDriver } from "../apps/runner/src/box/docker.ts";
import { workspaceBridge, workspaceNetwork } from "../apps/runner/src/box/docker-sidecar.ts";
import { asMember, boxCliEnv, type BoxMember, type BoxSpec } from "../apps/runner/src/box/driver.ts";
import { parkNodeModules, restoreNodeModules, shareNodeModules } from "../apps/runner/src/container/deps-cache.ts";
import { safeMkdir, safeWrite } from "../apps/runner/src/fs/safe.ts";
import { membersDirOf, PosixAccounts } from "../apps/runner/src/posix/accounts.ts";
import { initialPosixState, PosixAllocator } from "../apps/runner/src/posix/alloc.ts";
import { stateFile } from "../apps/runner/src/state.ts";
import { metadataRules } from "../apps/runner/src/box/metadata-block.ts";
import { appIsolationArgs } from "../apps/runner/src/hosting/apps.ts";

const tag = `isocheck${Date.now().toString(36)}`;
const workspaces = [`${tag}a`, `${tag}b`];
const containers: string[] = [];
const networks: string[] = [];
let failed = 0;
const scratch: string[] = [];

function sh(cmd: string[]) {
	const r = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" });
	return { code: r.exitCode, out: r.stdout.toString().trim(), err: r.stderr.toString().trim() };
}

function docker(...args: string[]) {
	const r = sh(["docker", ...args]);
	if (r.code !== 0) throw new Error(`docker ${args.slice(0, 3).join(" ")}: ${r.err}`);
	return r.out;
}

function report(ok: boolean, what: string, detail = "") {
	if (!ok) failed++;
	console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? ` (${detail})` : ""}`);
}

/** A detached container that stays up; `isolation` replaces the box flags for hosted apps. */
function run(name: string, network: string, image: string, cmd: string[], isolation = ["--cap-drop", "ALL", "--security-opt", "no-new-privileges"], env: string[] = []) {
	docker("run", "-d", "--name", name, "--network", network, ...isolation, ...env.flatMap((e) => ["-e", e]), image, ...cmd);
	containers.push(name);
}

/** Whether `from` gets an HTTP answer from `url` within three seconds. */
const reaches = (from: string, url: string) => sh(["docker", "exec", from, "wget", "-q", "-T", "3", "-O", "/dev/null", url]).code === 0;

const ip = (name: string, network: string) => docker("inspect", "-f", `{{(index .NetworkSettings.Networks "${network}").IPAddress}}`, name);

async function waitFor(check: () => boolean, seconds: number) {
	for (let i = 0; i < seconds; i++) {
		if (check()) return true;
		await Bun.sleep(1000);
	}
	return false;
}

/**
 * Members inside one box: a workspace with two members made by `PosixAccounts` (numeric uids, as a Docker runner
 * without host accounts), a box made with `buildRunArgs`, and member A's turn set up as the runner sets one up (their
 * credentials unpacked by `TurnCredentials`, the box session in the process's environment, a `yard` request in their
 * own directory). Then, as member B, each must be refused with EACCES; as A, each must work (the control).
 */
async function checkMembers(): Promise<void> {
	if (process.getuid?.() !== 0) {
		report(false, "members: the member check needs root (it makes member uids and chowns their directories)");
		return;
	}
	const root = mkdtempSync(join(tmpdir(), "yard-isocheck-"));
	scratch.push(root);
	const ws = `${tag}m`;
	const accounts = new PosixAccounts({ posixMode: "numeric", homeRoot: join(root, "home") }, new PosixAllocator(stateFile(join(root, "state"), "posix", initialPosixState())), async () => ({ code: 0, stdout: "", stderr: "" }));
	const account = await accounts.ensureWorkspace({ workspaceId: ws, orgId: "org_isocheck" });
	const a = await accounts.ensureMember(ws, "usr_isocheck_a");
	const b = await accounts.ensureMember(ws, "usr_isocheck_b");
	const spec: BoxSpec = {
		id: `ws-${ws}`,
		kind: "workspace",
		workspaceId: ws,
		container: null,
		user: account.user,
		group: account.group,
		uid: account.uid,
		gid: account.gid,
		home: account.home,
		workdir: account.home,
		runDir: join(root, "run", `ws-${ws}`),
		membersDir: membersDirOf(account.home),
		peers: [a, b],
		gpu: false,
		env: {},
		limits: {},
	};
	// What `DockerDriver.ensure` prepares, without its image and tool checks.
	safeMkdir(root, `run/ws-${ws}/etc`);
	safeWrite(spec.runDir, "etc/passwd", boxPasswd(spec), 0o644);
	safeWrite(spec.runDir, "etc/group", `root:x:0:\n${spec.group}:x:${spec.gid}:\n`, 0o644);
	docker("network", "create", "--driver", "bridge", "-o", `com.docker.network.bridge.name=${boxBridge(ws)}`, boxNetwork(ws));
	networks.push(boxNetwork(ws));
	const boxImage = process.env.YARD_TEST_BOX_IMAGE;
	docker(...buildRunArgs(spec, boxImage ?? "debian:bookworm-slim"));
	containers.push(containerName(spec.id));

	const as = (member: BoxMember, script: string, ...args: string[]) => sh(["docker", ...buildExecArgs(asMember(spec, member), ["sh", "-c", script, "sh", ...args])]);
	const driver = new DockerDriver("debian:bookworm-slim", async (argv) => {
		const r = sh(argv);
		return { code: r.code, stdout: r.out, stderr: r.err };
	});

	// Member A's turn: credentials as `TurnCredentials` places them, and a CLI with the box session in its environment.
	const bundleDir = mkdtempSync(join(tmpdir(), "yard-isocheck-bundle-"));
	scratch.push(bundleDir);
	await Bun.write(join(bundleDir, ".credentials.json"), '{"token":"isocheck-secret-a"}');
	const bundle = sh(["sh", "-c", `tar -czf - -C "${bundleDir}" . | base64 -w0`]).out;
	const creds = new TurnCredentials(driver, asMember(spec, a), "turn_isocheck", () => {});
	await creds.materialize(bundle);
	const session = "yard_bs_isocheck_secret_a";
	const cliDir = boxCliEnv(driver, asMember(spec, a)).YARD_CLI_DIR!;
	const turn = Bun.spawn(["docker", ...buildExecArgs(asMember(spec, a), ["sh", "-c", 'mkdir -p "$1" && printf \'{"session":"%s"}\' "$2" > "$1/1-isocheck.json" && exec sleep 3001', "sh", cliDir, session], { env: { YARD_BOX_SESSION: session, YARD_TURN: "turn_isocheck" } })], { stdout: "ignore", stderr: "ignore" });
	try {
		await Bun.sleep(1500);
		const pid = as(a, 'for p in /proc/[0-9]*; do tr "\\0" " " < "$p/cmdline" 2>/dev/null | grep -q "^sleep 3001" && { echo "${p#/proc/}"; exit 0; }; done; exit 1').out;
		report(/^\d+$/.test(pid), "members: member A's turn process runs in the box", pid || "not found");
		const credsFile = `${creds.boxDir}/.credentials.json`;
		const cliFile = `${cliDir}/1-isocheck.json`;
		const reads: [string, string, string][] = [
			["turn environment", `/proc/${pid}/environ`, session],
			["credential directory", credsFile, "isocheck-secret-a"],
			["box session in a `yard` request", cliFile, session],
		];
		for (const [what, path, secret] of reads) {
			const own = as(a, 'tr "\\0" "\\n" < "$1"', path);
			report(own.code === 0 && own.out.includes(secret), `members: member A reads their own ${what} (control)`, own.code === 0 ? "" : own.err);
			const other = as(b, 'tr "\\0" "\\n" < "$1"', path);
			report(other.code !== 0 && /Permission denied/.test(other.err) && !other.out.includes(secret), `members: member B cannot read member A's ${what} (EACCES)`, other.err || other.out.slice(0, 80));
		}
		const list = as(b, 'ls "$1"', creds.boxDir);
		report(list.code !== 0 && /Permission denied/.test(list.err), "members: member B cannot list member A's credential directory", list.err);
		// Looked for as the workspace user, who can read the whole shared run directory.
		const stray = sh(["docker", ...buildExecArgs(spec, ["sh", "-c", "grep -rl isocheck-secret-a /run/yard 2>/dev/null; exit 0"])]);
		report(stray.code === 0 && stray.out === "", "members: nothing of member A's credentials is in the shared run directory", stray.out.slice(0, 120));

		// Shared files: what one member makes, the other can change, and it stays group-writable.
		const made = as(a, 'cd "$1" && printf a > shared.txt && mkdir -p dir && stat -c "%a %G" shared.txt dir', `/home/${spec.user}/workspace`);
		const edit = as(b, 'cd "$1" && printf b >> shared.txt && printf b > dir/fromb.txt && cat shared.txt', `/home/${spec.user}/workspace`);
		report(made.code === 0 && /^664 /.test(made.out) && /\n2775 /.test(made.out), "members: files and directories a member makes are group-writable (setgid directories)", made.out.replace(/\n/g, ", ") || made.err);
		report(edit.code === 0 && edit.out === "ab", "members: another member edits a shared file and writes in a shared directory", edit.err || edit.out);
		const home = as(b, 'printf x > "$1/home/.bashrc"', `/home/members/${a.user}`);
		report(home.code !== 0 && /Permission denied/.test(home.err), "members: member B cannot write member A's home", home.err);

		if (boxImage) await checkDependencies(spec, account, driver, a, b, as);
		else console.log("skip members: node_modules between members (set YARD_TEST_BOX_IMAGE to a built box image)");
	} finally {
		turn.kill();
		creds.dispose();
	}
}

/**
 * `node_modules` between members: bun makes its directories 0755, so without the box's `bun` wrapper and the runner's
 * repair, member B cannot install where member A did (EACCES). Local `file:` packages only: no network needed.
 */
async function checkDependencies(spec: BoxSpec, account: { home: string; uid: number; gid: number }, driver: DockerDriver, a: BoxMember, b: BoxMember, as: (member: BoxMember, script: string, ...args: string[]) => { code: number; out: string; err: string }): Promise<void> {
	const box = `/home/${spec.user}/workspace`;
	// A project with a workspace package that depends on a local package; `add` makes the lockfile change.
	const project = `mkdir -p "$1/vendor/left-pad" "$1/vendor/right-pad" "$1/pkgs/a" && cd "$1" &&
		echo '{"name":"root","private":true,"workspaces":["pkgs/*"]}' > package.json &&
		echo '{"name":"left-pad","version":"1.0.0"}' > vendor/left-pad/package.json &&
		echo '{"name":"right-pad","version":"1.0.0"}' > vendor/right-pad/package.json &&
		echo '{"name":"a","dependencies":{"left-pad":"file:../../vendor/left-pad"}}' > pkgs/a/package.json`;
	const add = 'cd "$1/pkgs/a" && bun add right-pad@file:../../vendor/right-pad 2>&1';
	const modes = 'cd "$1" && stat -c %A node_modules node_modules/.bun pkgs/a/node_modules 2>&1 | tr "\\n" " "';

	const made = as(a, `${project} && bun install 2>&1`, `${box}/deps1`);
	report(made.code === 0, "deps: member A runs bun install", made.out.slice(-200));
	const shared = as(a, modes, `${box}/deps1`);
	report(/^(drwxrwx\S* ){3}$/.test(shared.out), "deps: after bun install, node_modules, .bun and a package's node_modules are group-writable", shared.out);
	const second = as(b, add, `${box}/deps1`);
	report(second.code === 0 && !/EACCES/.test(second.out), "deps: member B installs after a lockfile change where member A installed", second.out.slice(-200));

	// Bun itself (not the wrapper) leaves them 0755; the deps cache then moves them to another checkout.
	const raw = as(a, `${project} && /opt/bun/bin/bun install 2>&1 && stat -c %A node_modules`, `${box}/deps2`);
	report(raw.code === 0 && raw.out.trim().endsWith("drwxr-xr-x"), "deps: bun without the wrapper leaves node_modules 0755 (control)", raw.out.slice(-120));
	const workspaceSpec = { ...spec };
	await parkNodeModules({ driver }, workspaceSpec, account, "deps", `${account.home}/workspace/deps2`);
	as(a, project, `${box}/deps3`);
	as(a, 'cp "$1/bun.lock" "$2/bun.lock"', `${box}/deps2`, `${box}/deps3`);
	const how = await restoreNodeModules({ driver }, workspaceSpec, account, "deps", `${account.home}/workspace/deps3`, []);
	report(how === "moved", "deps: the parked node_modules are restored into another checkout", String(how));
	const closed = as(b, add, `${box}/deps3`);
	report(closed.code !== 0 && /EACCES|Permission denied/.test(closed.out), "deps: before the runner's repair, member B cannot install there (control)", closed.out.slice(-160));
	await shareNodeModules("deps", `${account.home}/workspace/deps3`, { uid: account.uid, gid: account.gid, chown: true });
	const repaired = as(b, add, `${box}/deps3`);
	report(repaired.code === 0 && !/EACCES/.test(repaired.out), "deps: after the runner's repair, member B installs after a lockfile change", repaired.out.slice(-200));
}

try {
	if (sh(["docker", "info"]).code !== 0) throw new Error("no Docker daemon reachable from here");

	// Box networks, created as `DockerBoxDriver` creates them.
	for (const ws of workspaces) {
		docker("network", "create", "--driver", "bridge", "-o", `com.docker.network.bridge.name=${boxBridge(ws)}`, "--label", `yard.workspace=${ws}`, boxNetwork(ws));
		networks.push(boxNetwork(ws));
	}
	const [netA, netB] = networks as [string, string];
	run(`${tag}-a`, netA, "busybox", ["sleep", "600"]);
	run(`${tag}-b`, netB, "busybox", ["httpd", "-f", "-p", "8080", "-h", "/etc"]);
	run(`${tag}-b2`, netB, "busybox", ["sleep", "600"]);
	const target = `http://${ip(`${tag}-b`, netB)}:8080/hostname`;

	// The control proves the target answers, so a refusal from the other workspace means the networks are apart.
	const control = await waitFor(() => reaches(`${tag}-b2`, target), 10);
	report(control, "a box reaches a box of its own workspace", target);
	report(control && !reaches(`${tag}-a`, target), "a box cannot reach another workspace's box", target);

	report(!reaches(`${tag}-a`, "http://169.254.169.254/"), "a box cannot reach 169.254.169.254");
	// A box with Docker inside is on its sidecar's network instead: the same rule must hold there.
	const dockerWs = `${tag}d`;
	docker("network", "create", "--driver", "bridge", "-o", `com.docker.network.bridge.name=${workspaceBridge(dockerWs)}`, "--label", `yard.workspace=${dockerWs}`, workspaceNetwork(dockerWs));
	networks.push(workspaceNetwork(dockerWs));
	run(`${tag}-d`, workspaceNetwork(dockerWs), "busybox", ["sleep", "600"]);
	report(!reaches(`${tag}-d`, "http://169.254.169.254/"), "a box with Docker inside (its sidecar's network) cannot reach 169.254.169.254");
	for (const { tool, rule } of metadataRules()) {
		const r = sh([tool, "-w", "5", "-C", ...rule]);
		report(r.code === 0, `${tool} DOCKER-USER rule for the metadata address is in place`, r.code === 0 ? "" : r.err || `exit ${r.code}`);
	}

	// Hosted apps under their isolation flags.
	const pg = `${tag}-pg`;
	run(pg, netA, "postgres:16-alpine", [], appIsolationArgs({ kind: "database", ports: [{ port: 5432 } as never] }), ["POSTGRES_PASSWORD=isocheck"]);
	const pgUp = await waitFor(() => sh(["docker", "exec", pg, "pg_isready", "-U", "postgres", "-h", "127.0.0.1"]).code === 0, 60);
	report(pgUp, "a Postgres app starts with --cap-drop ALL and the database capabilities", pgUp ? "" : sh(["docker", "logs", "--tail", "5", pg]).err);

	const svc = `${tag}-svc`;
	run(svc, netA, "busybox", ["httpd", "-f", "-p", "8080", "-h", "/etc"], appIsolationArgs({ kind: "service", ports: [{ port: 8080 } as never] }));
	report(await waitFor(() => reaches(`${tag}-a`, `http://${ip(svc, netA)}:8080/hostname`), 10), "a service app starts and answers with no capabilities");

	const limits = docker("inspect", "-f", "{{.HostConfig.CapDrop}} {{.HostConfig.PidsLimit}} {{.HostConfig.Memory}} {{.HostConfig.NanoCpus}}", svc);
	report(/ALL/.test(limits) && !/ 0 | 0$/.test(limits), "the service app has its capability, pid, memory and CPU limits", limits);

	await checkMembers();
} catch (e) {
	report(false, "setup", (e as Error).message);
} finally {
	for (const c of containers) sh(["docker", "rm", "-f", c]);
	for (const n of networks) sh(["docker", "network", "rm", n]);
	for (const d of scratch) rmSync(d, { recursive: true, force: true });
}

process.exit(failed ? 1 : 0);
