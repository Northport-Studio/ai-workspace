/**
 * Checks on a real Docker host what the unit tests can only check as arguments: that boxes of two workspaces cannot
 * reach each other or the cloud metadata address, and that hosted apps still start under their isolation flags.
 * Run it on a Linux runner as a user that may use Docker (and, for the metadata rule, read iptables):
 *
 *   bun run scripts/check-runner-isolation.ts
 *
 * It creates two box networks and one workspace network for Docker inside (its Sysbox sidecar's, `box/docker-sidecar.ts`)
 * exactly as the runner does (`box/docker.ts`), one throwaway container on each and one
 * Postgres and one service container with `appIsolationArgs` (`hosting/apps.ts`), and removes them all at the end.
 * Pulls `busybox` and `postgres:16-alpine` when missing. Prints one line per check and exits 1 when one fails.
 */
import { boxBridge, boxNetwork } from "../apps/runner/src/box/docker.ts";
import { workspaceBridge, workspaceNetwork } from "../apps/runner/src/box/docker-sidecar.ts";
import { metadataRules } from "../apps/runner/src/box/metadata-block.ts";
import { appIsolationArgs } from "../apps/runner/src/hosting/apps.ts";

const tag = `isocheck${Date.now().toString(36)}`;
const workspaces = [`${tag}a`, `${tag}b`];
const containers: string[] = [];
const networks: string[] = [];
let failed = 0;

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
} catch (e) {
	report(false, "setup", (e as Error).message);
} finally {
	for (const c of containers) sh(["docker", "rm", "-f", c]);
	for (const n of networks) sh(["docker", "network", "rm", n]);
}

process.exit(failed ? 1 : 0);
