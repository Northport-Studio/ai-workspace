/**
 * Which processes on a Windows runner (direct mode) belong to which workspace and agent turn, and which ports they
 * listen on. On Linux this is read from each process's environment (`YARD_TURN`, `YARD_BOX` in `/proc/<pid>/environ`);
 * Windows offers no way to read another process's environment, so the runner keeps the tags itself:
 *
 * - every process the process driver starts is registered with its box and, for an agent turn, its turn (`register`);
 * - one PowerShell listing (`Get-CimInstance Win32_Process` + `Get-NetTCPConnection -State Listen`) gives every
 *   process with its parent, start time and command line, and every listening port with its owner;
 * - a process belongs to what its parent belongs to. Once seen, it keeps its tags while it lives (by pid and start time,
 *   so a reused pid is not mistaken for it), even after its parent is gone: `nohup`-like work outlives its shell.
 *
 * The documented limit: a process started and orphaned between two listings (its parent gone before it was ever seen)
 * cannot be tied to a workspace.
 */
import type { BoxPort } from "@yard/shared/contract";
import type { TaggedProcess } from "../agent/background.ts";

export interface WindowsProcess {
	pid: number;
	ppid: number;
	/** Creation time, milliseconds since the epoch. */
	startedAt: number;
	args: string;
}

export interface WindowsListen {
	port: number;
	address: string;
	pid: number;
}

export interface WindowsListing {
	processes: WindowsProcess[];
	ports: WindowsListen[];
}

interface Tags {
	box: string;
	/** Empty for a process that is not an agent turn's (a terminal, the runner's own git). */
	turn: string;
}

/** The PowerShell that lists processes and listening ports as one line of JSON. */
export const LISTING_SCRIPT = [
	"$ErrorActionPreference = 'SilentlyContinue'",
	"$p = @(Get-CimInstance Win32_Process | ForEach-Object { @{ pid = [int]$_.ProcessId; ppid = [int]$_.ParentProcessId; start = $(if ($_.CreationDate) { ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds() } else { 0 }); args = [string]$_.CommandLine } })",
	"$l = @(Get-NetTCPConnection -State Listen | ForEach-Object { @{ port = [int]$_.LocalPort; address = [string]$_.LocalAddress; pid = [int]$_.OwningProcess } })",
	"@{ procs = $p; ports = $l } | ConvertTo-Json -Compress -Depth 3",
].join("\n");

/** The listing's JSON; anything malformed is left out. */
export function parseWindowsListing(text: string): WindowsListing {
	let raw: { procs?: unknown; ports?: unknown };
	try {
		raw = JSON.parse(text.trim().split(/\r?\n/).at(-1) ?? "{}");
	} catch {
		return { processes: [], ports: [] };
	}
	// PowerShell 5 writes a one-element array as the element itself.
	const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []) as Record<string, unknown>[];
	const processes = list(raw.procs)
		.filter((p) => Number.isInteger(p.pid) && (p.pid as number) > 0)
		.map((p) => ({ pid: p.pid as number, ppid: Number(p.ppid) || 0, startedAt: Number(p.start) || 0, args: String(p.args ?? "") }));
	const ports = list(raw.ports)
		.filter((p) => Number.isInteger(p.port) && (p.port as number) > 0 && (p.port as number) < 65536)
		.map((p) => ({ port: p.port as number, address: String(p.address ?? "").slice(0, 64), pid: Number(p.pid) || 0 }));
	return { processes, ports };
}

const key = (p: Pick<WindowsProcess, "pid" | "startedAt">) => `${p.pid}:${p.startedAt}`;

export class WindowsProcessTracker {
	/** Processes the driver started, by pid, until a listing has seen them (and fixed their start time). */
	private readonly roots = new Map<number, Tags & { at: number }>();
	/** Every process seen as belonging to a box, by pid and start time. */
	private readonly known = new Map<string, Tags>();
	private last: { at: number; listing: Promise<WindowsListing> } | null = null;

	constructor(
		private readonly list: () => Promise<WindowsListing>,
		/** How long one listing serves every box asking (a listing costs PowerShell about a second of CPU). */
		private readonly maxAgeMs = 1500,
		private readonly now: () => number = Date.now,
	) {}

	/** A process the driver just started: what it, and everything it starts, belongs to. */
	register(pid: number, tags: Tags): void {
		if (pid > 0) this.roots.set(pid, { ...tags, at: this.now() });
	}

	/** One listing, shared by callers within `maxAgeMs`, with every process's tags worked out. */
	async snapshot(): Promise<{ listing: WindowsListing; tags: Map<number, Tags> }> {
		if (!this.last || this.now() - this.last.at > this.maxAgeMs) this.last = { at: this.now(), listing: this.list().catch(() => ({ processes: [], ports: [] })) };
		const listing = await this.last.listing;
		return { listing, tags: this.attribute(listing.processes) };
	}

	/** Each live process's tags: its own when it is a root or known, else its parent's. Parents are worked out first. */
	attribute(processes: WindowsProcess[]): Map<number, Tags> {
		const byPid = new Map(processes.map((p) => [p.pid, p]));
		const out = new Map<number, Tags>();
		const live = new Set<string>();
		const resolve = (p: WindowsProcess, depth: number): Tags | null => {
			if (out.has(p.pid)) return out.get(p.pid)!;
			const root = this.roots.get(p.pid);
			// A root registered after this process started is a reused pid, not ours (a second of slack for clocks).
			let tags: Tags | null = root && p.startedAt <= root.at + 1000 && p.startedAt >= root.at - 60_000 ? { box: root.box, turn: root.turn } : (this.known.get(key(p)) ?? null);
			if (!tags && depth < 64) {
				const parent = byPid.get(p.ppid);
				// A parent started after its child is a reused pid: the real parent is gone.
				if (parent && parent.pid !== p.pid && parent.startedAt <= p.startedAt) tags = resolve(parent, depth + 1);
			}
			if (tags) {
				out.set(p.pid, tags);
				this.known.set(key(p), tags);
				live.add(key(p));
			}
			return tags;
		};
		for (const p of processes) resolve(p, 0);
		// Forget what is gone: dead processes, and roots a listing has now seen (they are known by start time from here on).
		for (const k of [...this.known.keys()]) if (!live.has(k)) this.known.delete(k);
		for (const [pid, root] of [...this.roots]) if (byPid.has(pid) || this.now() - root.at > 60_000) this.roots.delete(pid);
		return out;
	}

	/** The processes of agent turns in one box, as `yard-procs.sh` would list them. */
	async tagged(box: string): Promise<TaggedProcess[]> {
		const { listing, tags } = await this.snapshot();
		return listing.processes
			.filter((p) => tags.get(p.pid)?.box === box && !!tags.get(p.pid)?.turn && p.args)
			.map((p) => ({ pid: p.pid, ppid: p.ppid, pgid: 0, turn: tags.get(p.pid)!.turn, box, startedAt: p.startedAt || this.now(), cwd: "", args: p.args.slice(0, 500) }));
	}

	/** The ports that processes of one box listen on, with each owner's parents (nearest first) and command. */
	async ports(box: string): Promise<BoxPort[]> {
		const { listing, tags } = await this.snapshot();
		const byPid = new Map(listing.processes.map((p) => [p.pid, p]));
		const seen = new Set<string>();
		const out: BoxPort[] = [];
		for (const l of listing.ports) {
			if (tags.get(l.pid)?.box !== box || seen.has(`${l.port}`)) continue;
			seen.add(`${l.port}`);
			const ancestors: number[] = [];
			for (let p = byPid.get(byPid.get(l.pid)?.ppid ?? 0); p && ancestors.length < 64 && tags.get(p.pid)?.box === box; p = byPid.get(p.ppid)) {
				if (ancestors.includes(p.pid)) break;
				ancestors.push(p.pid);
			}
			out.push({ port: l.port, address: l.address, pid: l.pid, ancestors, command: (byPid.get(l.pid)?.args ?? "").slice(0, 300) });
		}
		return out.sort((a, b) => a.port - b.port);
	}
}

/** Runs the listing with PowerShell. */
export async function listWindowsProcesses(): Promise<WindowsListing> {
	const encoded = Buffer.from(LISTING_SCRIPT, "utf16le").toString("base64");
	const proc = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { stdout: "pipe", stderr: "ignore", windowsHide: true });
	const timer = setTimeout(() => proc.kill(), 20_000);
	const text = await new Response(proc.stdout).text();
	clearTimeout(timer);
	await proc.exited;
	return parseWindowsListing(text);
}

/** The runner's one tracker (direct mode on Windows). */
export const windowsProcesses = new WindowsProcessTracker(listWindowsProcesses);

/**
 * Ends processes on Windows: `TERM` asks (`taskkill /PID`, which closes a program's windows, as clicking X does), `KILL`
 * ends each with everything below it (`/T /F`). Targets may be process groups (`-<pid>`) as on Linux: their leader's tree.
 */
export function windowsSignalArgv(sig: "TERM" | "KILL", targets: string[]): string[][] {
	const pids = [...new Set(targets.map((t) => Number(t.replace(/^-/, ""))).filter((n) => Number.isInteger(n) && n > 0))];
	return pids.map((pid) => (sig === "KILL" ? ["taskkill", "/T", "/F", "/PID", String(pid)] : ["taskkill", "/PID", String(pid)]));
}
