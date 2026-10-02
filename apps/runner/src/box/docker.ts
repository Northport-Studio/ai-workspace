import { chownSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HostExec } from "../exec.ts";
import type { BoxDriver, BoxSpec, ExecHandle, ExecOptions } from "./driver.ts";

export const containerName = (id: string) => `horus-${id}`;

/**
 * `docker run` arguments for a box. The box runs as the workspace uid with
 * every capability dropped, cannot gain privileges, and sees only the
 * workspace home (at the same path as on the host, so git worktree pointers
 * stay valid) and its run directory. The Docker socket is never mounted.
 */
export function buildRunArgs(spec: BoxSpec, image: string): string[] {
	const args = [
		"run",
		"-d",
		"--name",
		containerName(spec.id),
		"--init",
		"--user",
		`${spec.uid}:${spec.gid}`,
		"--cap-drop",
		"ALL",
		"--security-opt",
		"no-new-privileges",
		"--pids-limit",
		String(spec.limits.pids ?? 2048),
		"--label",
		`horus.box=${spec.id}`,
		"--label",
		`horus.workspace=${spec.workspaceId}`,
		"--label",
		`horus.kind=${spec.kind}`,
		"-e",
		`HOME=${spec.home}`,
		"-e",
		`USER=${spec.user}`,
		"-w",
		spec.workdir,
		"-v",
		`${spec.home}:${spec.home}`,
		"-v",
		`${spec.runDir}:/run/horus`,
		// The workspace account exists inside the box too, so `whoami`, ssh and `~` behave.
		"-v",
		`${join(spec.runDir, "etc", "passwd")}:/etc/passwd:ro`,
		"-v",
		`${join(spec.runDir, "etc", "group")}:/etc/group:ro`,
		"--tmpfs",
		"/tmp:exec,mode=1777",
	];
	if (spec.limits.memory) args.push("--memory", spec.limits.memory);
	if (spec.limits.cpus) args.push("--cpus", spec.limits.cpus);
	if (spec.gpu) args.push("--gpus", "all", "-e", "NVIDIA_DRIVER_CAPABILITIES=all");
	// Opt-in on desktop runners: windows opened in the box appear on the machine's own screen.
	if (spec.hostDisplay) args.push("-v", "/tmp/.X11-unix:/tmp/.X11-unix", "-e", `DISPLAY=${spec.hostDisplay}`);
	for (const [key, value] of Object.entries(spec.env)) args.push("-e", `${key}=${value}`);
	args.push(image, "sleep", "infinity");
	return args;
}

export function buildExecArgs(spec: BoxSpec, argv: string[], options: ExecOptions = {}): string[] {
	const args = ["exec"];
	if (options.interactive || options.stdin !== undefined) args.push("-i");
	args.push("-w", options.cwd ?? spec.workdir);
	for (const [key, value] of Object.entries(options.env ?? {})) args.push("-e", `${key}=${value}`);
	args.push(containerName(spec.id), ...argv);
	return args;
}

export class DockerDriver implements BoxDriver {
	readonly name = "docker" as const;
	readonly toolsDir = "/opt/horus";

	constructor(
		private readonly image: string,
		private readonly exec0: HostExec,
	) {}

	runPath(): string {
		return "/run/horus";
	}

	async running(id: string): Promise<boolean> {
		const res = await this.exec0(["docker", "inspect", "-f", "{{.State.Running}}", containerName(id)]);
		return res.code === 0 && res.stdout.trim() === "true";
	}

	/** The run directory belongs to the box user (FIFOs, bundles); the account files in it are root-owned and mounted read-only. */
	private prepareRunDir(spec: BoxSpec): void {
		mkdirSync(join(spec.runDir, "etc"), { recursive: true });
		try {
			chownSync(spec.runDir, spec.uid, spec.gid);
		} catch {
			// Not root (development): the box user may not be able to write here.
		}
		writeFileSync(join(spec.runDir, "etc", "passwd"), `root:x:0:0:root:/root:/bin/sh\n${spec.user}:x:${spec.uid}:${spec.gid}:Horus workspace:${spec.home}:/bin/bash\n`, { mode: 0o644 });
		writeFileSync(join(spec.runDir, "etc", "group"), `root:x:0:\n${spec.group}:x:${spec.gid}:\n`, { mode: 0o644 });
	}

	async ensure(spec: BoxSpec): Promise<void> {
		this.prepareRunDir(spec);
		const state = await this.exec0(["docker", "inspect", "-f", "{{.State.Running}}", containerName(spec.id)]);
		if (state.code === 0 && state.stdout.trim() === "true") return;
		if (state.code === 0) {
			const started = await this.exec0(["docker", "start", containerName(spec.id)]);
			if (started.code === 0) return;
			await this.exec0(["docker", "rm", "-f", containerName(spec.id)]);
		}
		const run = await this.exec0(["docker", ...buildRunArgs(spec, this.image)]);
		if (run.code !== 0) throw new Error(`could not start box ${spec.id}: ${run.stderr.trim()}`);
	}

	exec(spec: BoxSpec, argv: string[], options: ExecOptions = {}): ExecHandle {
		const interactive = !!options.interactive;
		const proc = Bun.spawn(["docker", ...buildExecArgs(spec, argv, options)], {
			stdout: "pipe",
			stderr: "pipe",
			stdin: interactive || options.stdin !== undefined ? "pipe" : "ignore",
		});
		if (options.stdin !== undefined && proc.stdin) {
			proc.stdin.write(options.stdin);
			if (!interactive) void proc.stdin.end();
		}
		return {
			stdout: proc.stdout as ReadableStream<Uint8Array>,
			stderr: proc.stderr as ReadableStream<Uint8Array>,
			write: interactive ? (data) => void proc.stdin?.write(data) : undefined,
			closeStdin: interactive ? () => void proc.stdin?.end() : undefined,
			exited: proc.exited,
			kill: (signal) => proc.kill(signal),
		};
	}

	async stop(id: string): Promise<void> {
		await this.exec0(["docker", "stop", "-t", "5", containerName(id)]);
	}

	async remove(id: string): Promise<void> {
		await this.exec0(["docker", "rm", "-f", containerName(id)]);
	}

	async list(): Promise<string[]> {
		const res = await this.exec0(["docker", "ps", "-a", "--filter", "label=horus.box", "--format", '{{.Label "horus.box"}}']);
		return res.code === 0 ? res.stdout.split("\n").map((l) => l.trim()).filter(Boolean) : [];
	}
}
