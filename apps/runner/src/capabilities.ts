import { cpus, hostname, totalmem } from "node:os";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { hasSysbox } from "./box/docker-sidecar.ts";
import type { RunnerConfig } from "./config.ts";
import { checkoutRoot, compiled } from "./compiled.ts";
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

/** The agent CLIs a runner can start. */
export const AGENT_CLIS = ["claude", "codex", "cursor-agent", "grok", "gemini"] as const;

export type RunnerTools = NonNullable<RunnerCapabilities["tools"]>;

/**
 * The tools a direct-mode runner needs from its machine: git and git-lfs (a version line each, null when missing) and
 * the agent CLIs on PATH. `which` is `Bun.which`, which also finds `.exe`/`.cmd` on Windows.
 */
export async function detectTools(run: typeof capture = capture, which: (tool: string) => string | null = (tool) => Bun.which(tool, { PATH: process.env.PATH ?? process.env.Path ?? "" }), terminals = true): Promise<RunnerTools> {
	const git = await run(["git", "--version"]);
	const lfs = git.code === 0 ? await run(["git", "lfs", "version"]) : { code: 1, stdout: "" };
	const line = (res: { code: number; stdout: string }) => (res.code === 0 && res.stdout ? (res.stdout.split("\n")[0] ?? "").slice(0, 200) : null);
	return { git: line(git), gitLfs: line(lfs), agents: AGENT_CLIS.filter((tool) => which(tool)), terminals };
}

/**
 * Whether boxes can be handed `/dev/kvm`, and the group that owns it there. Asked through Docker with the box image
 * (no network, every capability dropped), because a runner deployed with Docker Compose runs in a container of its
 * own: its `/dev` is not the machine's. Null when Docker refuses the device or the image is not there yet.
 */
export async function detectKvm(image: string | undefined, run: typeof capture = capture): Promise<{ gid: number } | null> {
	if (!image) return null;
	const res = await run(["docker", "run", "--rm", "--network", "none", "--cap-drop", "ALL", "--device", "/dev/kvm", "--entrypoint", "stat", image, "-c", "%g", "/dev/kvm"], 30_000);
	const gid = Number.parseInt(res.stdout, 10);
	return res.code === 0 && /^\d+$/.test(res.stdout) && Number.isSafeInteger(gid) ? { gid } : null;
}

/**
 * What this machine can offer. `gpu` lists GPU names only when both the
 * driver tool and Docker's nvidia runtime are present, because a GPU the
 * containers cannot reach is of no use. `sandboxedDocker` when Docker lists
 * the Sysbox runtime, which the workspaces' Docker sidecars run under. `kvm`
 * when Docker can hand boxes `/dev/kvm` (`detectKvm`).
 */
export async function detectCapabilities(config: Pick<RunnerConfig, "driver" | "posixMode" | "composeFile"> & Partial<Pick<RunnerConfig, "boxImage" | "windowsTools">>, run: typeof capture = capture): Promise<RunnerCapabilities> {
	const docker = config.driver === "docker" ? await run(["docker", "version", "--format", "{{.Server.Version}}"]) : { code: 1, stdout: "" };
	let gpu: string[] = [];
	let sandboxedDocker = false;
	let kvm: { gid: number } | null = null;
	if (docker.code === 0) {
		const runtimes = await run(["docker", "info", "--format", "{{json .Runtimes}}"]);
		sandboxedDocker = runtimes.code === 0 && hasSysbox(runtimes.stdout);
		const smi = await run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"]);
		if (smi.code === 0 && smi.stdout && runtimes.stdout.includes("nvidia")) {
			gpu = smi.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
		}
		kvm = await detectKvm(config.boxImage, run);
	}
	return {
		os: process.platform,
		arch: process.arch,
		hostname: hostname(),
		cpus: cpus().length,
		memBytes: totalmem(),
		docker: docker.code === 0 && docker.stdout ? docker.stdout : null,
		gpu,
		// Windows: a signed-in desktop session has a SESSIONNAME (`Console`, `RDP-Tcp#…`); a service in session 0 has none.
		display: process.platform === "win32" ? !!process.env.SESSIONNAME : !!(process.env.DISPLAY || process.env.WAYLAND_DISPLAY),
		driver: config.driver,
		posixMode: config.posixMode,
		sandboxedDocker,
		kvm,
		dataDirProblem: dataDirProblem(),
		composeFile: config.composeFile ?? null,
		install: compiled ? "build" : "checkout",
		checkoutRoot,
		// Direct mode runs on the machine's own tools; in Docker mode the box image brings them.
		...(config.driver === "process" ? { tools: await detectTools(run, undefined, process.platform !== "win32" || !!config.windowsTools) } : {}),
	};
}
