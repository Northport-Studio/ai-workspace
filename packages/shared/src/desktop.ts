/**
 * Yard for desktop, as the runner serves it (`yard desktop`, apps/runner/src/desktop/backend.ts) and the window reads
 * it (apps/desktop): `GET /api/state` and what it is made of. Types only; the runner fills them.
 */
import type { ControlLevel, RequestedBy, RunnerControlState } from "./protocol/control.ts";
import type { RunnerErrorReport } from "./runner-errors.ts";

/** `yard runner check`: what this computer has and lacks for a runner. */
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

export type StepMark = "done" | "failed" | "skipped" | "waiting";

/**
 * `--json`: the setup as one JSON object per line on stdout, for the desktop app. The same lines a person reads are
 * made from these events, so the two never say different things; every question becomes a flag and is never asked.
 * `Step` is the runner's own list of setup steps; the window takes any name.
 */
export type SetupEvent<Step extends string = string> =
	| { type: "step"; step: Step; n: number; mark: StepMark; detail: string }
	| { type: "detail"; text: string }
	| { type: "progress"; step: Step; done: number; total: number | null; unit: string }
	| { type: "next"; text: string; error: RunnerErrorReport | null }
	| { type: "done"; ok: boolean; exitCode: number }
	/** `yard runner check`: one per check. */
	| { type: "check"; result: CheckResult }
	/** `yard runner connect`: the code and link to confirm in the browser, then who the machine now runs for. */
	| { type: "connect"; code: string; verifyUrl: string; expiresAt: string }
	| { type: "connected"; runners: { name: string; scope: "personal" | "org"; orgName: string | null }[] }
	/** `yard connect --confirm-file`: approved in the browser, waiting for the person's yes on this computer. `orgs`: who it would run for ("you" for a personal runner); empty for the terminal only. */
	| { type: "confirm"; orgs: string[] }
	/** `yard runner install`: each step of the plan as it starts and ends. */
	| { type: "install"; dep: string; label: string; state: "running" | "done" | "failed"; error: RunnerErrorReport | null };

/** What a connected machine shows about each runner it is (`connections.json`, Organizations): never the tokens. */
export interface Connection {
	runnerId: string;
	name: string;
	scope: "personal" | "org";
	orgId: string | null;
	orgSlug: string | null;
	orgName: string | null;
	/** Where the runner keeps it: `default` for the main runner, else the namespace `add-org` gave it (what Remove names). */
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
	/** The last events of the command, newest last. */
	events: SetupEvent[];
	error: RunnerErrorReport | null;
}

/** Workspaces kept out of the owner's files (direct mode on Windows): each runs as a hidden account of its own. */
export interface Isolation {
	on: boolean;
	/** How many workspace accounts there are, and how many workspaces have one. */
	accounts: number;
	inUse: number;
	/** Folders outside their workspaces the owner approved, each for one workspace (none: every workspace, from before). */
	shared: { path: string; write: boolean; workspace?: string }[];
}

/**
 * Which Yard this computer works with (the window's Help & logs → Server): the hosted Yard (the default), another
 * Yard server someone runs, or a Yard server on this computer itself (`yard server`, started by the desktop app).
 */
export type ServerKind = "official" | "custom" | "local";

export interface ServerChoice {
	kind: ServerKind;
	apiUrl: string;
	/** The web app of that server (its `/v1/health`), where "Open Yard" goes; null while it does not answer. */
	webUrl: string | null;
	/** The server answers `/v1/health`. */
	reachable: boolean;
}

/** What the control socket's `status` answers: the *This computer* page. */
export interface MachineStatus {
	version: string;
	connected: boolean;
	runnerId: string | null;
	/** When `connected` last changed. */
	since: string;
	updatePending: boolean;
	agents: { working: number; queued: number; limit: number };
	machine: { cpus: number; cpuPercent: number | null; memUsedBytes: number | null; memTotalBytes: number | null; diskUsedBytes: number | null; diskTotalBytes: number | null };
	workspaces: { id: string; org: string; busy: string[] }[];
	/** What this computer has, as it last told Yard (absent before it first connected, and from runners before 0.65.0). */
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
	/** Agent sessions other projects' agents ran here (`sessions/<id>`), newest first. */
	sessions?: { id: string; org: string; repos: string[]; usedAt: string; running: boolean }[];
	/** The port of this runner's loopback direct server (desktop runners only); null when none listens. */
	localDirectPort?: number | null;
}

/** What a call waits on the owner for. */
export type AskKind = "workspace" | "terminal" | "agent-login" | "turn" | "tests";

export interface PendingApproval {
	id: string;
	kind: AskKind;
	method: string;
	workspaceId: string | null;
	requestedBy: RequestedBy | null;
	at: string;
	expiresAt: string;
}

/** The control socket's `control` answer: local control as the owner sees it. */
export interface ControlDetails {
	level: ControlLevel;
	paused: boolean;
	owner: RequestedBy | null;
	approvedWorkspaces: string[];
	blockedWorkspaces: string[];
	pending: PendingApproval[];
}

export type ActivityOutcome = "ok" | "refused" | "approved" | "denied" | "error";

/** One call the API made on this machine (`logs/activity.jsonl`): never params or file contents. */
export interface ActivityEntry {
	at: string;
	method: string;
	workspaceId: string | null;
	requestedBy: RequestedBy | null;
	outcome: ActivityOutcome;
}

export interface DesktopState {
	version: string;
	/** The version of the runner here: what it says while it runs, else what its `yard` executable says; null when unknown. */
	runnerVersion?: string | null;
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
	runner: (MachineStatus & { control: RunnerControlState; pending: number }) | null;
	connections: Connection[];
	/** A connection waiting for the browser: its code, page and end. */
	connecting: { code: string; verifyUrl: string; expiresAt?: string } | null;
	/** A connection the web app in the window started, approved there and waiting for the person's yes in this window. */
	confirming?: { orgs: string[] } | null;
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
	/** The runner's local direct listener (`http://127.0.0.1:<port>`), while it runs one: the web app in the window reaches it there. */
	localDirect?: string | null;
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
