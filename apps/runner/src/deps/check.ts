/**
 * `yard runner check [--json]`: what this computer has and lacks for a runner, as the desktop app's *Get this
 * computer ready* list shows it. Each check says ready, missing (with what `yard runner install` can put there),
 * a warning, or failed, with a catalog error (`packages/shared/src/runner-errors.ts`) when it is not ready.
 *
 * Everything the machine is asked goes through `Probe`, so every platform's answers are tested here on one.
 */
import { agentsThatFit, BASE, dockerErrorCode, MINIMUM, memoryText, type RunnerErrorCode, type RunnerErrorReport, runnerError } from "@yard/shared";
import { dockerProblem } from "../docker-install.ts";
import type { HostResult } from "../exec.ts";

export type CheckId = "resources" | "disk" | "git" | "python" | "engine" | "wsl" | "virtualization" | "image";
export type CheckState = "ready" | "missing" | "warn" | "failed" | "skipped";
/** What `yard runner install <dep>` can install. */
export type Dep = "docker" | "git" | "python" | "wsl";

export interface CheckResult {
	id: CheckId;
	title: string;
	state: CheckState;
	detail: string;
	error: RunnerErrorReport | null;
	/** Installable with `yard runner install <dep>` on this platform. */
	install: Dep | null;
}

export interface Probe {
	platform: NodeJS.Platform;
	cpus: number;
	memBytes: number;
	/** Free bytes on the disk that holds `dir`, null when it cannot be told. */
	diskFree(dir: string): number | null;
	run(argv: string[], timeoutMs?: number): Promise<HostResult>;
	which(tool: string): string | null;
}

export interface CheckOptions {
	dataDir: string;
	mode: "docker" | "direct";
	boxImage: string;
}

const GB = 1e9;

function result(id: CheckId, title: string, state: CheckState, detail: string, code: RunnerErrorCode | null = null, install: Dep | null = null, said: string | null = null): CheckResult {
	return { id, title, state, detail, error: code ? runnerError(code, said) : null, install };
}

/** The container engine `docker` talks to, by its context's name (Docker Desktop, OrbStack, Colima, Rancher Desktop). */
export function engineName(context: string): string {
	const c = context.trim().toLowerCase();
	if (c.includes("orbstack")) return "OrbStack";
	if (c.includes("colima")) return "Colima";
	if (c.includes("rancher")) return "Rancher Desktop";
	if (c.startsWith("desktop-")) return "Docker Desktop";
	return "Docker";
}

/** Windows: whether WSL 2 is installed and new enough (`wsl --status` answers 0), and whether the firmware has virtualization on. */
async function windowsChecks(probe: Probe): Promise<CheckResult[]> {
	const out: CheckResult[] = [];
	const wsl = await probe.run(["wsl", "--status"], 15_000);
	// `wsl --status` prints UTF-16 on older builds: compare without the NULs.
	const said = `${wsl.stdout}${wsl.stderr}`.replace(/\0/g, "");
	if (wsl.code === 0 && !/update|not installed|install/i.test(said)) out.push(result("wsl", "Windows Subsystem for Linux", "ready", "WSL 2 is installed"));
	else out.push(result("wsl", "Windows Subsystem for Linux", "missing", "WSL 2 is missing or needs an update", "YRD-WSL-001", "wsl", said.trim().split("\n")[0] || null));
	const virt = await probe.run(["powershell", "-NoProfile", "-Command", "$c=Get-CimInstance Win32_ComputerSystem; $p=Get-CimInstance Win32_Processor | Select-Object -First 1; \"$($c.HypervisorPresent) $($p.VirtualizationFirmwareEnabled)\""], 20_000);
	const [hypervisor, firmware] = virt.stdout.trim().split(/\s+/);
	// A running hypervisor (WSL, Hyper-V) hides the firmware flag: it is on then.
	if (virt.code !== 0) out.push(result("virtualization", "Virtualization", "skipped", "could not be checked"));
	else if (hypervisor === "True" || firmware === "True") out.push(result("virtualization", "Virtualization", "ready", "turned on"));
	else out.push(result("virtualization", "Virtualization", "failed", "turned off in this computer's firmware settings", "YRD-VIRT-001"));
	return out;
}

async function pythonCheck(probe: Probe): Promise<CheckResult> {
	const launchers = probe.platform === "win32" ? [["py", "-3"], ["python"], ["python3"]] : [["python3"]];
	for (const launcher of launchers) {
		const res = await probe.run([...launcher, "--version"], 10_000).catch(() => null);
		const said = `${res?.stdout ?? ""}${res?.stderr ?? ""}`.trim();
		if (res?.code === 0 && /^Python 3\./.test(said)) return result("python", "Python 3", "ready", said);
	}
	return result("python", "Python 3", "missing", "not installed", "YRD-PY-001", probe.platform === "linux" ? null : "python");
}

export async function runChecks(probe: Probe, options: CheckOptions): Promise<CheckResult[]> {
	const out: CheckResult[] = [];

	// Room to work: what `packages/shared/src/sizing.ts` says one agent at a time needs.
	const fit = agentsThatFit(probe.memBytes);
	const room = `${probe.cpus} CPUs, ${memoryText(probe.memBytes)} of memory`;
	if (fit < 1 || probe.cpus < MINIMUM.cpus) out.push(result("resources", "Enough room to work", "warn", `${room}: below the minimum (${MINIMUM.cpus} CPUs, ${MINIMUM.memoryGb} GB). Agents will be slow.`, "YRD-MEM-001"));
	else out.push(result("resources", "Enough room to work", "ready", `${room}. Enough for ${fit} agent${fit === 1 ? "" : "s"} at once.`));

	const free = probe.diskFree(options.dataDir);
	const need = (options.mode === "docker" ? BASE.diskGb : 1) + 4;
	if (free === null) out.push(result("disk", "Free disk space", "skipped", "could not be checked"));
	else if (free < need * GB) out.push(result("disk", "Free disk space", "failed", `${Math.floor(free / GB)} GB free; at least ${need} GB needed`, "YRD-DISK-001"));
	else out.push(result("disk", "Free disk space", "ready", `${Math.floor(free / GB)} GB free`));

	// Git: the box image brings its own in Docker mode, so a missing one on the machine only matters without containers.
	const git = await probe.run(["git", "--version"], 10_000);
	const gitVersion = git.code === 0 ? git.stdout.trim().replace(/^git version\s*/, "") : null;
	if (gitVersion) out.push(result("git", "Git", "ready", `Git ${gitVersion}${probe.which("git") ? ` in ${probe.which("git")}` : ""}`));
	else if (options.mode === "docker") out.push(result("git", "Git", "skipped", "not needed: workspaces bring their own"));
	else out.push(result("git", "Git", "missing", "not installed", "YRD-GIT-001", probe.platform === "linux" ? null : "git"));

	if (options.mode === "direct") {
		// Without containers the machine brings what the box image would: Python 3 runs the git sign-in helper and
		// terminals. On Windows `python` is often the Microsoft Store stub, which fails `--version` until installed.
		out.push(await pythonCheck(probe));
		out.push(result("engine", "Container engine", "skipped", "not used: workspaces run without containers"));
		return out;
	}

	const version = await probe.run(["docker", "version", "--format", "{{.Server.Version}}"], 20_000);
	const problem = dockerProblem(version);
	const code = dockerErrorCode(problem);
	if (!code) {
		const context = await probe.run(["docker", "context", "show"], 10_000);
		out.push(result("engine", "Container engine", "ready", `${engineName(context.code === 0 ? context.stdout : "")} ${version.stdout.trim()}`));
	} else {
		const said = version.stderr.trim().split("\n")[0] || null;
		const installable = probe.platform === "win32" || probe.platform === "darwin" || probe.platform === "linux" ? "docker" : null;
		out.push(result("engine", "Container engine", problem === "cli-missing" ? "missing" : "failed", problem === "cli-missing" ? "not installed" : problem === "daemon-down" ? "installed, not running" : "not usable", code, problem === "cli-missing" ? installable : null, said));
	}
	if (probe.platform === "win32" && code) out.push(...(await windowsChecks(probe)));

	if (!code) {
		const image = await probe.run(["docker", "image", "inspect", "--format", "{{.Id}}", options.boxImage], 15_000);
		out.push(image.code === 0 ? result("image", "Workspace image", "ready", `${options.boxImage} present`) : result("image", "Workspace image", "missing", `${options.boxImage} is made by yard runner setup (about 5 GB)`));
	} else out.push(result("image", "Workspace image", "skipped", "made once the container engine runs"));
	return out;
}

/** Whether the computer can host workspaces now: nothing failed or missing that is needed. */
export const checksReady = (checks: CheckResult[]) => checks.every((c) => c.state === "ready" || c.state === "warn" || c.state === "skipped" || c.id === "image");

/** `  ✓ Container engine   Docker Desktop 29.8.1` for a person; `--json` prints the objects. */
export function checkLine(c: CheckResult): string {
	const mark = { ready: "✓", missing: "✗", warn: "!", failed: "✗", skipped: "-" }[c.state];
	const tail = c.error ? `  (${c.error.code} · ${c.error.guide})` : "";
	const fix = c.install ? `  → yard runner install ${c.install}` : "";
	return `  ${mark} ${c.title.padEnd(32)}${c.detail}${fix}${tail}`;
}
