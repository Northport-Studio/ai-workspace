/** What `yard desktop` answers on `GET /api/state` (apps/runner/src/desktop/backend.ts), as the window reads it. */
import type { RunnerErrorReport } from "@yard/shared";

export type ControlLevel = "ask" | "approved" | "org";

export interface CheckResult {
	id: "resources" | "disk" | "git" | "python" | "engine" | "wsl" | "virtualization" | "image";
	title: string;
	state: "ready" | "missing" | "warn" | "failed" | "skipped";
	detail: string;
	error: RunnerErrorReport | null;
	install: "docker" | "git" | "python" | "wsl" | null;
}

export type SetupEvent =
	| { type: "step"; step: string; n: number; mark: "done" | "failed" | "skipped" | "waiting"; detail: string }
	| { type: "detail"; text: string }
	| { type: "progress"; step: string; done: number; total: number | null; unit: string }
	| { type: "next"; text: string; error: RunnerErrorReport | null }
	| { type: "done"; ok: boolean; exitCode: number }
	| { type: "check"; result: CheckResult }
	| { type: "install"; dep: string; label: string; state: "running" | "done" | "failed"; error: RunnerErrorReport | null }
	| { type: "connect"; code: string; verifyUrl: string; expiresAt: string }
	| { type: "connected"; runners: { name: string; scope: "personal" | "org"; orgName: string | null }[] };

/** One runner this computer is (`connections.json`): its own, or an organization's it serves. */
export interface Connection {
	runnerId: string;
	name: string;
	scope: "personal" | "org";
	orgId: string | null;
	orgSlug: string | null;
	orgName: string | null;
	/** `default` for the main runner; an extra organization's namespace otherwise (what Remove names). */
	local: string;
	at: string;
}

/** How workspaces run on this computer: a container each, or as programs on the computer itself. */
export type RunMode = "docker" | "direct";

export interface Task {
	kind: "connect" | "install" | "setup" | "fix" | "workspace" | "mode" | "orgs" | "service" | "isolation";
	label: string;
	running: boolean;
	ok: boolean | null;
	events: SetupEvent[];
	error: RunnerErrorReport | null;
}

export interface Approval {
	id: string;
	kind: "workspace" | "terminal" | "agent-login" | "turn" | "tests";
	method: string;
	workspaceId: string | null;
	requestedBy: { userId: string; name: string } | null;
	at: string;
	expiresAt: string;
}

export interface MachineStatus {
	version: string;
	connected: boolean;
	runnerId: string | null;
	since: string;
	updatePending: boolean;
	agents: { working: number; queued: number; limit: number };
	machine: { cpus: number; cpuPercent: number | null; memUsedBytes: number | null; memTotalBytes: number | null; diskUsedBytes: number | null; diskTotalBytes: number | null };
	workspaces: { id: string; org: string; busy: string[] }[];
	control: { level: ControlLevel; paused: boolean };
	pending: number;
	/** What this computer has, as it last told Yard (absent from runners before 0.65.0, null before it connected). */
	capabilities?: {
		os: string;
		arch: string;
		hostname: string;
		docker: string | null;
		gpu: string[];
		display: boolean;
		kvm: boolean;
		sandboxedDocker: boolean;
		git: string | null;
		agents: string[];
	} | null;
	/** Agent sessions other projects' agents ran here (the `sessions/<id>` folders), newest first. */
	sessions?: { id: string; org: string; repos: string[]; usedAt: string; running: boolean }[];
}

export interface ControlDetails {
	level: ControlLevel;
	paused: boolean;
	owner: { userId: string; name: string } | null;
	approvedWorkspaces: string[];
	blockedWorkspaces: string[];
	pending: Approval[];
}

export interface ActivityEntry {
	at: string;
	method: string;
	workspaceId: string | null;
	requestedBy: { userId: string; name: string } | null;
	outcome: "ok" | "refused" | "approved" | "denied" | "error";
}

/** Which Yard this computer works with: the hosted one, another server, or one on this computer (`yard server`). */
export type ServerKind = "official" | "custom" | "local";

export interface ServerChoice {
	kind: ServerKind;
	apiUrl: string;
	webUrl: string | null;
	reachable: boolean;
}

/** Workspaces run as a hidden account without access to the owner's files (direct mode on Windows). */
export interface Isolation {
	on: boolean;
	/** Workspace accounts made, and how many workspaces have one. */
	accounts: number;
	inUse: number;
	/** Folders outside their workspaces, each for one workspace (none: every workspace, from before). */
	shared: { path: string; write: boolean; workspace?: string }[];
}

export interface DesktopState {
	version: string;
	platform: string;
	account: { apiUrl: string; user: { id: string; name: string; email: string }; orgs: { id: string; slug: string; name: string }[] } | null;
	server: ServerChoice | null;
	/** This computer's name and size (the Overview's header). */
	hostname: string | null;
	spec: { cpus: number; memBytes: number } | null;
	/** The browser gave this computer runners, but their setup stopped: the setup screen leads until it is finished. */
	finishing: boolean;
	dataDir: string;
	mode: RunMode;
	runner: MachineStatus | null;
	connections: Connection[];
	/** A connection waiting for the browser: its code and page. */
	connecting: { code: string; verifyUrl: string } | null;
	control: ControlDetails | null;
	checks: CheckResult[] | null;
	task: Task | null;
	problem: RunnerErrorReport | null;
	existing: { dataDir: string; desktop: boolean; enrolled: boolean }[];
	setUp: boolean;
	/** False when no background service is installed yet: Start installs one. */
	serviceInstalled: boolean;
	/** Direct mode on Windows: workspaces kept out of the owner's files, and the folders they may use; null elsewhere. */
	isolation: Isolation | null;
	/** Workspace id → name, as far as the API told yet. */
	workspaceNames?: Record<string, string>;
	/** Workspace id → its slug in Yard's addresses (for links to its Mods and Computers pages). */
	workspaceSlugs?: Record<string, string>;
	updates: {
		notice: { to: string; at: string } | null;
		entries: { from: string; to: string; at: string; outcome: string; reason?: string }[];
		/** False when the person turned automatic updates off. */
		auto: boolean;
		/** With automatic updates off: the newer version waiting for "Update now". */
		available: string | null;
	};
}
