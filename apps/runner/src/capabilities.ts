import { cpus, hostname, totalmem } from "node:os";
import type { RunnerCapabilities } from "@yard/shared/protocol";
import { hasSysbox } from "./box/docker-sidecar.ts";
import type { RunnerConfig } from "./config.ts";
import { checkoutRoot, compiled } from "./compiled.ts";
import { dataDirProblem } from "./data-dir-mount.ts";
import { DECLARED_AUTO } from "./declared.ts";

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

/** Adapters that are not a GPU programs can render with: the fallback driver, remote and virtual displays. */
const NOT_A_GPU = /microsoft basic|remote display|hyper-v|virtual|parsec|mirage|displaylink|indirect display|vnc|citrix/i;

const lines = (out: string) => out.split("\n").map((l) => l.trim()).filter(Boolean);

/**
 * The GPUs a direct-mode runner's commands can use, on the machine itself: `nvidia-smi` first (any OS; on Windows it
 * comes with the driver), else the video controllers Windows lists, else the chipsets macOS lists for its displays.
 */
export async function detectHostGpu(platform: NodeJS.Platform, run: typeof capture = capture): Promise<string[]> {
	const smi = await run(["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"]);
	if (smi.code === 0 && smi.stdout) return lines(smi.stdout);
	if (platform === "win32") {
		const cim = await run(["powershell", "-NoProfile", "-NonInteractive", "-Command", "Get-CimInstance Win32_VideoController | ForEach-Object { $_.Name }"], 15_000);
		return cim.code === 0 ? [...new Set(lines(cim.stdout).filter((name) => !NOT_A_GPU.test(name)))] : [];
	}
	if (platform === "darwin") {
		const sp = await run(["system_profiler", "SPDisplaysDataType"], 15_000);
		return sp.code === 0 ? [...new Set(lines(sp.stdout).flatMap((l) => (l.startsWith("Chipset Model:") ? [l.slice("Chipset Model:".length).trim()] : [])).filter(Boolean))] : [];
	}
	return [];
}

/**
 * The Windows session a process runs in, from `tasklist` (the fourth field of its CSV row); null when it cannot be
 * read. Session 0 is the services' session, which has no desktop; a signed-in person's session is 1 or more.
 */
export async function windowsSession(pid: number, run: typeof capture = capture): Promise<number | null> {
	const res = await run(["tasklist", "/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]);
	if (res.code !== 0) return null;
	const row = lines(res.stdout).find((l) => l.startsWith('"'));
	const fields = row?.match(/"([^"]*)"/g)?.map((f) => f.slice(1, -1));
	if (!fields || fields[1] !== String(pid) || !/^\d+$/.test(fields[3] ?? "")) return null;
	return Number(fields[3]);
}

export interface Host {
	platform: NodeJS.Platform;
	env: Record<string, string | undefined>;
	pid: number;
}

const thisHost = (): Host => ({ platform: process.platform, env: process.env, pid: process.pid });

/**
 * Whether commands can open windows on a screen. Windows: this process runs in a signed-in session, not session 0. The
 * logon task that starts the runner does not pass SESSIONNAME on, so SESSIONNAME is only the fallback when `tasklist`
 * cannot be read. Elsewhere: DISPLAY or WAYLAND_DISPLAY.
 */
export async function detectDisplay(host: Host, run: typeof capture = capture): Promise<boolean> {
	if (host.platform !== "win32") return !!(host.env.DISPLAY || host.env.WAYLAND_DISPLAY);
	const session = await windowsSession(host.pid, run);
	return session === null ? !!host.env.SESSIONNAME : session > 0;
}

/**
 * What this machine can offer. In Docker mode `gpu` lists GPU names only when both the driver tool and Docker's nvidia
 * runtime are present, because a GPU the containers cannot reach is of no use; in direct mode commands run on the
 * machine itself, so its own GPUs count (`detectHostGpu`). `sandboxedDocker` when Docker lists the Sysbox runtime,
 * which the workspaces' Docker sidecars run under. `kvm` when Docker can hand boxes `/dev/kvm` (`detectKvm`).
 *
 * What the owner declared (`config.declared`, `declared.ts`) wins over detection and is named in `declared`. A GPU
 * named by hand counts only in direct mode: in Docker mode boxes reach a GPU through the nvidia runtime or not at all.
 */
export async function detectCapabilities(
	config: Pick<RunnerConfig, "driver" | "posixMode" | "composeFile"> & Partial<Pick<RunnerConfig, "boxImage" | "windowsTools" | "declared">>,
	run: typeof capture = capture,
	host: Host = thisHost(),
): Promise<RunnerCapabilities> {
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
	const declared = config.declared ?? DECLARED_AUTO;
	const byHand: ("gpu" | "display")[] = [];
	if (declared.gpu === "off") {
		gpu = [];
		byHand.push("gpu");
	} else if (config.driver === "process") {
		if (declared.gpu !== "auto") {
			gpu = [declared.gpu];
			byHand.push("gpu");
		} else gpu = await detectHostGpu(host.platform, run);
	}
	let display: boolean;
	if (declared.display !== "auto") {
		display = declared.display === "on";
		byHand.push("display");
	} else display = await detectDisplay(host, run);
	return {
		os: host.platform,
		arch: process.arch,
		hostname: hostname(),
		cpus: cpus().length,
		memBytes: totalmem(),
		docker: docker.code === 0 && docker.stdout ? docker.stdout : null,
		gpu,
		display,
		...(byHand.length ? { declared: byHand } : {}),
		driver: config.driver,
		posixMode: config.posixMode,
		sandboxedDocker,
		kvm,
		dataDirProblem: dataDirProblem(),
		composeFile: config.composeFile ?? null,
		install: compiled ? "build" : "checkout",
		checkoutRoot,
		// Direct mode runs on the machine's own tools; in Docker mode the box image brings them.
		...(config.driver === "process" ? { tools: await detectTools(run, undefined, host.platform !== "win32" || !!config.windowsTools) } : {}),
	};
}
