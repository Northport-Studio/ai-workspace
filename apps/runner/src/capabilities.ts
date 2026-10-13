import { cpus, hostname, totalmem } from "node:os";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { hasSysbox } from "./box/docker-sidecar.ts";
import type { RunnerConfig } from "./config.ts";
import { dataDirProblem } from "./data-dir-mount.ts";

async function capture(argv: string[], timeoutMs = 5_000): Promise<{ code: number; stdout: string }> {
	try {
		const proc = Bun.spawn(argv, { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
		const timer = setTimeout(() => proc.kill(), timeoutMs);
		const stdout = await new Response(proc.stdout).text();
		const code = await proc.exited;
		clearTimeout(timer);
		return { code, stdout: stdout.trim() };
	} catch {
		return { code: 127, stdout: "" };
	}
}

/**
 * What this machine can offer. `gpu` lists GPU names only when both the
 * driver tool and Docker's nvidia runtime are present, because a GPU the
 * containers cannot reach is of no use. `sandboxedDocker` when Docker lists
 * the Sysbox runtime, which the workspaces' Docker sidecars run under.
 */
export async function detectCapabilities(config: Pick<RunnerConfig, "driver" | "posixMode" | "composeFile">, run: typeof capture = capture): Promise<RunnerCapabilities> {
	const docker = config.driver === "docker" ? await run(["docker", "version", "--format", "{{.Server.Version}}"]) : { code: 1, stdout: "" };
	let gpu: string[] = [];
	let sandboxedDocker = false;
	if (docker.code === 0) {
		const runtimes = await run(["docker", "info", "--format", "{{json .Runtimes}}"]);
		sandboxedDocker = runtimes.code === 0 && hasSysbox(runtimes.stdout);
		const smi = await run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"]);
		if (smi.code === 0 && smi.stdout && runtimes.stdout.includes("nvidia")) {
			gpu = smi.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
		}
	}
	return {
		os: process.platform,
		arch: process.arch,
		hostname: hostname(),
		cpus: cpus().length,
		memBytes: totalmem(),
		docker: docker.code === 0 && docker.stdout ? docker.stdout : null,
		gpu,
		display: !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY),
		driver: config.driver,
		posixMode: config.posixMode,
		sandboxedDocker,
		dataDirProblem: dataDirProblem(),
		composeFile: config.composeFile ?? null,
	};
}
