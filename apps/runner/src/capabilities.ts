import { cpus, hostname, totalmem } from "node:os";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import type { RunnerConfig } from "./config.ts";
import type { HostMachine } from "./box/slice.ts";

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
 * containers cannot reach is of no use.
 */
export async function detectCapabilities(config: Pick<RunnerConfig, "driver" | "posixMode">, host: Pick<HostMachine, "cpus" | "memBytes"> | null = null): Promise<RunnerCapabilities> {
	const docker = config.driver === "docker" ? await capture(["docker", "version", "--format", "{{.Server.Version}}"]) : { code: 1, stdout: "" };
	let gpu: string[] = [];
	if (docker.code === 0) {
		const smi = await capture(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"]);
		const runtimes = await capture(["docker", "info", "--format", "{{json .Runtimes}}"]);
		if (smi.code === 0 && smi.stdout && runtimes.stdout.includes("nvidia")) {
			gpu = smi.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
		}
	}
	return {
		os: process.platform,
		arch: process.arch,
		hostname: hostname(),
		// The host's, as its Docker daemon counts them: inside a container this process may see less.
		cpus: host?.cpus ?? cpus().length,
		memBytes: host?.memBytes ?? totalmem(),
		docker: docker.code === 0 && docker.stdout ? docker.stdout : null,
		gpu,
		display: !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY),
		driver: config.driver,
		posixMode: config.posixMode,
	};
}
