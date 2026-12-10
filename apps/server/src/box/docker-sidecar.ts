import { createHash } from "node:crypto";
import { chownSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";
import { createNetwork } from "../net-pool.ts";
import { RpcError } from "../rpc.ts";

/**
 * "Docker inside containers": one Docker sidecar per workspace, run under the Sysbox runtime. Sysbox gives the
 * sidecar a user namespace (its root is an unprivileged host uid), so dockerd runs in it without `--privileged`, any
 * added capability or the host's `docker.sock`. The workspace's boxes stay as they are (`buildRunArgs`): they only get
 * the sidecar's socket directory, its network and `DOCKER_HOST`. Whatever they start runs inside the sidecar, never
 * on the host's Docker. See docs/runner.md → "Docker inside containers".
 */

/** The runtime that makes the sidecar possible; `docker info` lists it when Sysbox is installed. */
export const SYSBOX_RUNTIME = "sysbox-runc";
/** The sidecar's image, built from `docker/box/Dockerfile.docker` by `yard server setup`. */
export const DOCKER_SIDECAR_IMAGE = "yard-docker:latest";
/** Where the socket directory is mounted, in the sidecar and in every box of the workspace. */
export const DOCKER_SOCKET_DIR = "/run/yard/docker";
export const DOCKER_HOST = `unix://${DOCKER_SOCKET_DIR}/docker.sock`;

export const sidecarName = (workspaceId: string) => `yard-docker-${workspaceId}`;
/** The network a workspace's boxes and its sidecar share; the sidecar is `docker` on it. */
export const workspaceNetwork = (workspaceId: string) => `yard-ws-${workspaceId}`;
/**
 * The host bridge of that network: named `yardb…` like a box network's (`BOX_BRIDGE_PREFIX` in `docker.ts`), so the
 * `DOCKER-USER` rule that drops what boxes send to the cloud metadata address (`metadata-block.ts`, `-i yardb+`)
 * covers boxes with Docker inside too. Derived apart from `boxBridge`, so the two never clash; 15 characters, the most
 * an interface name may have.
 */
export const workspaceBridge = (workspaceId: string) => `yardb${createHash("sha256").update(`docker:${workspaceId}`).digest("hex").slice(0, 10)}`;

/** Where a workspace's sidecar keeps things on the host: the socket directory it shares with the boxes, and `/var/lib/docker`. */
export function sidecarPaths(dataDir: string, workspaceId: string): { socketDir: string; libDir: string } {
	return { socketDir: join(dataDir, "run", workspaceId, "docker"), libDir: join(dataDir, "docker", workspaceId) };
}

/** Whether `docker info --format {{json .Runtimes}}` lists Sysbox. */
export function hasSysbox(runtimesJson: string): boolean {
	try {
		const runtimes = JSON.parse(runtimesJson) as unknown;
		return !!runtimes && typeof runtimes === "object" && SYSBOX_RUNTIME in runtimes;
	} catch {
		return false;
	}
}

export interface SidecarSpec {
	workspaceId: string;
	/** The workspace's group: the socket is given to it (mode 0660), so the workspace's own user reaches it. */
	gid: number;
	/** The workspace's CPU and memory ceilings, as `docker run` takes them. */
	limits: { cpus?: string; memory?: string };
	socketDir: string;
	libDir: string;
}

/**
 * `docker run` for a workspace's sidecar. Sysbox's runtime and nothing else: no `--privileged`, no `--cap-add`, no
 * host socket. Only the socket directory and the sidecar's own `/var/lib/docker` are mounted.
 */
export function buildSidecarArgs(spec: SidecarSpec, image = DOCKER_SIDECAR_IMAGE, owner?: string): string[] {
	const args = [
		"run",
		"-d",
		"--name",
		sidecarName(spec.workspaceId),
		"--runtime",
		SYSBOX_RUNTIME,
		"--hostname",
		"docker",
		"--network",
		workspaceNetwork(spec.workspaceId),
		"--network-alias",
		"docker",
		"--label",
		"yard.kind=docker",
		"--label",
		`yard.workspace=${spec.workspaceId}`,
		...(owner ? ["--label", `yard.runner=${owner}`] : []),
		"-v",
		`${spec.libDir}:/var/lib/docker`,
		"-v",
		`${spec.socketDir}:${DOCKER_SOCKET_DIR}`,
		"-e",
		`YARD_SOCKET_GID=${spec.gid}`,
	];
	// The workspace's ceilings hold for what its boxes start, too: those containers run inside the sidecar.
	if (spec.limits.memory) args.push("--memory", spec.limits.memory, "--memory-swap", spec.limits.memory);
	if (spec.limits.cpus) args.push("--cpus", spec.limits.cpus);
	args.push(image);
	return args;
}

/** How long a new sidecar's dockerd gets to answer before a box that needs it is started anyway. */
const READY_MS = 30_000;

/** Starts, stops and removes the sidecars of this runner's workspaces. */
export class DockerSidecars {
	private readonly starting = new Map<string, Promise<void>>();

	constructor(
		private readonly exec: HostExec,
		private readonly dataDir: string,
		private readonly image = DOCKER_SIDECAR_IMAGE,
		private readonly owner?: string,
		/** For tests: how long to wait for dockerd. */
		private readonly readyMs = READY_MS,
	) {}

	paths(workspaceId: string) {
		return sidecarPaths(this.dataDir, workspaceId);
	}

	/** The network, then the sidecar, then a dockerd that answers: what a box of the workspace needs before it starts. */
	ensure(spec: Omit<SidecarSpec, "socketDir" | "libDir">): Promise<void> {
		let pending = this.starting.get(spec.workspaceId);
		if (!pending) {
			pending = this.start(spec).finally(() => this.starting.delete(spec.workspaceId));
			this.starting.set(spec.workspaceId, pending);
		}
		return pending;
	}

	private async start(input: Omit<SidecarSpec, "socketDir" | "libDir">): Promise<void> {
		const { workspaceId } = input;
		const spec: SidecarSpec = { ...input, ...this.paths(workspaceId) };
		const network = workspaceNetwork(workspaceId);
		// Made before its bridge had a `yardb…` name, the metadata rule misses it: made again while nothing is on it.
		const bridge = await this.exec(["docker", "network", "inspect", "-f", '{{index .Options "com.docker.network.bridge.name"}}|{{len .Containers}}', network]);
		if (bridge.code === 0) {
			const [name, attached] = bridge.stdout.trim().split("|");
			if (name !== workspaceBridge(workspaceId)) {
				if (attached === "0") await this.exec(["docker", "network", "rm", network]);
				else log.warn("metadata_block_network_uncovered", { workspaceId, network, note: "made before its bridge was named yardb…; the metadata rule covers it once it is made again (stop the workspace's boxes)" });
			}
		}
		if ((await this.exec(["docker", "network", "inspect", network])).code !== 0) {
			let made: { code: number; stderr: string };
			try {
				made = await createNetwork((args) => this.exec(["docker", ...args]), network, ["--driver", "bridge", "-o", `com.docker.network.bridge.name=${workspaceBridge(workspaceId)}`, "--label", `yard.workspace=${workspaceId}`, ...(this.owner ? ["--label", `yard.runner=${this.owner}`] : [])]);
			} catch (err) {
				throw new RpcError("docker_network_failed", `could not create the workspace's network: ${err instanceof Error ? err.message : String(err)}`);
			}
			if (made.code !== 0 && !/already exists/i.test(made.stderr)) throw new RpcError("docker_network_failed", `could not create the workspace's network: ${made.stderr.trim()}`);
		}
		const name = sidecarName(workspaceId);
		const state = await this.exec(["docker", "inspect", "-f", "{{.State.Running}}", name]);
		if (state.code === 0 && state.stdout.trim() === "true") return;
		mkdirSync(spec.libDir, { recursive: true, mode: 0o700 });
		mkdirSync(spec.socketDir, { recursive: true, mode: 0o750 });
		try {
			// dockerd (root in the sidecar, root here through Sysbox's mapping) hands the socket to the workspace's group.
			chownSync(spec.socketDir, 0, spec.gid);
		} catch {
			// Not root (development).
		}
		const started = state.code === 0 ? await this.exec(["docker", "start", name]) : await this.exec(["docker", ...buildSidecarArgs(spec, this.image, this.owner)]);
		if (started.code !== 0) {
			const why = started.stderr.trim();
			throw new RpcError("docker_sidecar_failed", /unknown or invalid runtime name|sysbox/i.test(why) ? "This computer has no Sysbox runtime, so Docker inside containers cannot run here. See docs/runner.md → Docker inside containers." : `could not start the workspace's Docker: ${why}`);
		}
		const until = Date.now() + this.readyMs;
		while (Date.now() < until) {
			if ((await this.exec(["docker", "exec", name, "docker", "--host", DOCKER_HOST, "version", "--format", "{{.Server.Version}}"], { timeoutMs: 5_000 })).code === 0) return;
			await Bun.sleep(500);
		}
		log.warn("docker_sidecar_slow", { workspaceId });
	}

	async running(workspaceId: string): Promise<boolean> {
		const res = await this.exec(["docker", "inspect", "-f", "{{.State.Running}}", sidecarName(workspaceId)]);
		return res.code === 0 && res.stdout.trim() === "true";
	}

	/** Stops the sidecar; its images, containers and volumes stay for its next start. */
	async stop(workspaceId: string): Promise<void> {
		if (!(await this.running(workspaceId))) return;
		await this.exec(["docker", "stop", "-t", "10", sidecarName(workspaceId)]);
	}

	/** A workspace reset or deleted: its sidecar, network and data go. */
	async remove(workspaceId: string): Promise<void> {
		await this.exec(["docker", "rm", "-f", sidecarName(workspaceId)]);
		await this.exec(["docker", "network", "rm", workspaceNetwork(workspaceId)]);
		const { socketDir, libDir } = this.paths(workspaceId);
		for (const dir of [libDir, socketDir]) {
			try {
				rmSync(dir, { recursive: true, force: true });
			} catch (err) {
				// Files the sidecar's root wrote can need the runner's root to delete; logged rather than failing the removal.
				log.warn("docker_sidecar_data_left", { workspaceId, dir, error: String(err) });
			}
		}
	}
}
