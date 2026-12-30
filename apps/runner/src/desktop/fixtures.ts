/**
 * `yard desktop --fixture <name>`: the real backend and server over stand-in machines, for screenshots and the
 * window's browser test. Never used outside them: nothing here touches the computer, the API or a runner.
 */
import { runnerError } from "@yard/shared";
import type { ActivityEntry, CheckResult } from "@yard/shared/desktop";
import type { SetupEvent } from "../setup-steps.ts";
import type { DesktopDeps } from "./backend.ts";
import type { LocalRunsApi, RunApp } from "./local-runs.ts";

/**
 * The org's hosted apps (O53): the asset library's runs on the office box until it is run here. Moving, waking and
 * stopping change them as the API would.
 */
function fakeApps(): LocalRunsApi {
	const at = "2026-11-25T10:20:00.000Z";
	let apps: RunApp[] = [
		{ id: "app_assets", projectId: "ws_asset_library", title: "Asset library", url: "https://assets.northport.run", status: "live", runsOn: { id: "rnr_office_box" }, updatedAt: at },
		{ id: "app_site", projectId: "ws_marketing_site", title: "Marketing site", url: "https://site.northport.run", status: "stopped", runsOn: { id: "rnr_alexpc" }, updatedAt: at },
	];
	const set = (id: string, change: Partial<RunApp>) => {
		const app = apps.find((a) => a.id === id);
		if (!app) throw new Error("no such app");
		const next = { ...app, ...change, updatedAt: new Date().toISOString() };
		apps = apps.map((a) => (a.id === id ? next : a));
		return next;
	};
	return {
		orgApps: async () => apps,
		projectApps: async (project) => apps.filter((a) => a.projectId === project),
		move: async (id, runnerId) => set(id, { runsOn: { id: runnerId }, status: "live" }),
		wake: async (id) => set(id, { status: "live" }),
		stop: async (id) => set(id, { status: "stopped" }),
	};
}

/**
 * `welcome`: nothing connected yet. `terminal-only`: connected for the `yard` command, no workspaces run here. `setup`:
 * connected, the computer lacking Docker. The others: a runner set up here, in different states.
 */
export const FIXTURES = ["welcome", "terminal-only", "setup", "computer", "problem", "approval", "paused", "updates-off", "direct", "stopped", "hang", "cli-runner", "broken"] as const;
export type Fixture = (typeof FIXTURES)[number];

/** The runner's log as the Logs page shows it; one line carries a token, which the window must never show. */
const LOG_LINES = [
	'{"t":"2026-11-25T09:41:02.118Z","level":"info","tag":"link_connected","runnerId":"rnr_alexpc","name":"ALEX-PC","api":"https://api.useyard.app"}',
	'{"t":"2026-11-25T09:41:02.240Z","level":"info","tag":"runner_link_up","token":"yrn_abcdefghijklmnop"}',
	'{"t":"2026-11-25T09:41:03.010Z","level":"info","tag":"docker_ready","version":"29.8.1"}',
	'{"t":"2026-11-25T09:52:17.502Z","level":"info","tag":"box_started","workspaceId":"ws_asset_library","org":"org_northport"}',
	'{"t":"2026-11-25T10:03:44.881Z","level":"warn","tag":"box_memory_high","workspaceId":"ws_asset_library","percent":82}',
	'{"t":"2026-11-25T10:14:02.391Z","level":"error","tag":"git_fetch_failed","repo":"northport/atlas","error":"could not resolve host github.com"}',
	'{"t":"2026-11-25T10:14:33.004Z","level":"info","tag":"git_fetch_ok","repo":"northport/atlas"}',
];

const ALEX = { apiUrl: "https://api.useyard.app", user: { id: "usr_alex", name: "Alex Rivera", email: "alex@example.com" }, orgs: [{ id: "org_northport", slug: "northport", name: "Northport" }] };

const check = (id: CheckResult["id"], title: string, state: CheckResult["state"], detail: string, code: Parameters<typeof runnerError>[0] | null = null, install: CheckResult["install"] = null): CheckResult => ({ id, title, state, detail, error: code ? runnerError(code) : null, install });

const READY: CheckResult[] = [
	check("resources", "Enough room to work", "ready", "8 CPUs, 16 GB of memory. Enough for 4 agents at once."),
	check("disk", "Free disk space", "ready", "212 GB free"),
	check("git", "Git", "ready", "Git 2.47.0 in C:\\Program Files\\Git\\cmd\\git.exe"),
	check("engine", "Container engine", "ready", "Docker Desktop 29.8.1"),
	check("wsl", "Windows Subsystem for Linux", "ready", "WSL 2 is installed"),
	check("image", "Workspace image", "ready", "yard-box:latest present"),
];

const CLEAN_PC: CheckResult[] = [
	READY[0]!,
	READY[1]!,
	READY[2]!,
	check("engine", "Container engine", "missing", "not installed", "YRD-DOCKER-001", "docker"),
	check("wsl", "Windows Subsystem for Linux", "ready", "WSL 2 is installed"),
	check("virtualization", "Virtualization", "ready", "turned on"),
	check("image", "Workspace image", "skipped", "made once the container engine runs"),
];

const DOCKER_STOPPED: CheckResult[] = READY.map((c) => (c.id === "engine" ? { ...check("engine", "Container engine", "failed", "installed, not running", "YRD-DOCKER-002"), error: runnerError("YRD-DOCKER-002", "open //./pipe/dockerDesktopLinuxEngine: The system cannot find the file specified.") } : c));

/** Without containers: Python 3 instead of the engine, WSL and the image. */
const DIRECT_READY: CheckResult[] = [
	READY[0]!,
	check("disk", "Free disk space", "ready", "212 GB free"),
	READY[2]!,
	check("python", "Python 3", "ready", "Python 3.13.1"),
	check("engine", "Container engine", "skipped", "not used: workspaces run without containers"),
];

function status(paused: boolean, connected: boolean, pending: number) {
	return {
		version: "0.14.0",
		connected,
		runnerId: "rnr_alexpc",
		since: new Date(Date.now() - (3 * 60 + 12) * 60_000).toISOString(),
		updatePending: false,
		agents: { working: paused ? 0 : 1, queued: paused ? 0 : 1, limit: 3 },
		machine: { cpus: 8, cpuPercent: 38, memUsedBytes: 9.1e9, memTotalBytes: 16e9, diskUsedBytes: 14e9, diskTotalBytes: 212e9 },
		workspaces: [
			{ id: "ws_asset_library", org: "org_northport", busy: paused ? [] : ["turn"] },
			{ id: "ws_marketing_site", org: "org_northport", busy: [] },
		],
		control: { level: "approved", paused },
		pending,
		capabilities: { os: "windows", arch: "x64", hostname: "ALEX-PC", docker: "27.3.1", gpu: ["NVIDIA GeForce RTX 4070"], display: true, kvm: false, sandboxedDocker: false, git: "git version 2.47.1", agents: ["claude", "codex"] },
		sessions: [
			{ id: "chat_7Qk2mN", org: "org_northport", repos: ["web"], usedAt: new Date(Date.now() - 12 * 60_000).toISOString(), running: !paused },
			{ id: "chat_3Hx9pL", org: "org_northport", repos: ["api", "web"], usedAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), running: false },
		],
	};
}

/** What the API names the stand-in workspaces. */
const WORKSPACE_NAMES: Record<string, string> = { ws_asset_library: "Asset library", ws_marketing_site: "Marketing site" };

const PENDING = [{ id: "apr_1", kind: "terminal", method: "pty.open", workspaceId: "ws_asset_library", requestedBy: { userId: "usr_sam", name: "Sam Okafor" }, at: new Date().toISOString(), expiresAt: new Date(Date.now() + 4 * 60_000).toISOString() }];

const ACTIVITY: ActivityEntry[] = [
	{ at: new Date(Date.now() - 60_000).toISOString(), method: "pty.open", workspaceId: "ws_asset_library", requestedBy: { userId: "usr_sam", name: "Sam Okafor" }, outcome: "denied" },
	{ at: new Date(Date.now() - 5 * 60_000).toISOString(), method: "agent.turn", workspaceId: "ws_asset_library", requestedBy: { userId: "usr_alex", name: "Alex Rivera" }, outcome: "ok" },
	{ at: new Date(Date.now() - 9 * 60_000).toISOString(), method: "workspace.provision", workspaceId: "ws_marketing_site", requestedBy: { userId: "usr_alex", name: "Alex Rivera" }, outcome: "approved" },
];

export function fixtureDeps(name: Fixture): DesktopDeps {
	const signedIn = name !== "welcome";
	const running = name === "computer" || name === "problem" || name === "approval" || name === "paused" || name === "updates-off" || name === "direct";
	const pending = name === "approval" ? PENDING : [];
	let auto = name !== "updates-off";
	// What the runner's folder saved; `config set mode` changes it, as the real command does.
	// `stopped`: set up and signed in, its background runner not running (after an update or a restart).
	// `hang`: set up, but the runner's control pipe never answers (the window stays on "Starting" and shows why).
	const setUp = running || name === "stopped" || name === "hang" || name === "broken";
	let saved: "docker" | "direct" | null = name === "direct" ? "direct" : setUp ? "docker" : null;
	// Direct mode on Windows: the workspace account and the folders it may use; `isolate` changes them, as the real command does.
	let isolated = false;
	let accounts = 0;
	let shared: { path: string; write: boolean; workspace?: string }[] = [];
	return {
		version: "0.14.0",
		platform: "win32",
		hostname: () => "ALEX-PC",
		spec: () => ({ cpus: 8, memBytes: 16e9 }),
		defaultDataDir: "C:\\Users\\alex\\yard",
		async yard(args, onEvent: (e: SetupEvent) => void) {
			// `setup`: Docker Desktop downloading, held there so the screen shows it.
			// `connect`: waiting for the browser, held there so the screen shows the code.
			if (args[0] === "connect") {
				onEvent({ type: "connect", code: "HQ4M-7TZC", verifyUrl: "https://useyard.app/connect/runner?code=HQ4M-7TZC", expiresAt: new Date(Date.now() + 15 * 60_000).toISOString() });
				return new Promise<number>(() => {});
			}
			if (args[0] === "install") {
				onEvent({ type: "install", dep: "docker", label: "Installing Docker Desktop", state: "running", error: null });
				onEvent({ type: "progress", step: "Box image", done: 312, total: 504, unit: "MB" });
				return new Promise<number>(() => {});
			}
			if (args[0] === "config" && args[1] === "set" && args[2] === "mode") saved = args[3] === "direct" ? "direct" : "docker";
			if (args[0] === "isolate" && (args[1] === "on" || args[1] === "off")) {
				isolated = args[1] === "on";
				accounts = isolated ? 8 : 0;
			}
			if (args[0] === "isolate" && args[1] === "more") accounts += 8;
			const ws = args[args.indexOf("--workspace") + 1];
			if (args[0] === "isolate" && args[1] === "allow") shared = [...shared.filter((f) => !(f.path === args[2] && f.workspace === ws)), { path: args[2]!, write: args.includes("--write"), workspace: ws }];
			if (args[0] === "isolate" && args[1] === "deny") shared = shared.filter((f) => !(f.path === args[2] && f.workspace === ws));
			// `stopped`: Start does not bring it up, so the window shows why.
			if (name === "stopped" && args[0] === "service" && args[1] === "start") {
				onEvent({ type: "detail", text: "the service did not come up (ready, last exit code 1). Look at: yard runner service logs" });
				return 1;
			}
			return 0;
		},
		checks: async (_dataDir, mode) => (mode === "direct" ? DIRECT_READY : name === "setup" ? CLEAN_PC : name === "problem" ? DOCKER_STOPPED : READY),
		savedMode: () => saved,
		account: async () => (signedIn ? ALEX : null),

		openUrl: async () => {},
		startDocker: async () => {},
		// `broken`: a value the computer screen cannot draw, to show that the window says so instead of freezing.
		connections: () =>
			name === "broken"
				? [null as never]
				: setUp
				? [
						{ runnerId: "rnr_alexpc", name: "ALEX-PC", scope: "personal", orgId: null, orgSlug: null, orgName: null, local: "default", at: "2026-11-20T09:00:00.000Z" },
						{ runnerId: "rnr_alexpc_np", name: "ALEX-PC", scope: "org", orgId: "org_northport", orgSlug: "northport", orgName: "Northport", local: "org_northport", at: "2026-11-20T09:00:00.000Z" },
					]
				: [],
		createWorkspace: async (org, n) => ({ url: `https://useyard.app/${org}/w/${n.toLowerCase().replace(/\s+/g, "-")}` }),
		async control(_dataDir, req) {
			if (name === "hang") return new Promise(() => {});
			if (!running) return null;
			if (req.op === "status") return { ok: true, result: status(name === "paused", true, pending.length) };
			if (req.op === "control") return { ok: true, result: { level: "approved", paused: name === "paused", owner: { userId: ALEX.user.id, name: ALEX.user.name }, approvedWorkspaces: ["ws_asset_library", "ws_marketing_site"], blockedWorkspaces: [], pending } };
			if (req.op === "activity") return { ok: true, result: { entries: ACTIVITY } };
			if (req.op === "update-now") return { ok: true, result: { installing: "0.15.0" } };
			return { ok: true, result: {} };
		},
		isolation: () => ({ on: isolated, accounts, inUse: isolated ? 2 : 0, shared }),
		workspaceNames: async (ids) => Object.fromEntries(ids.filter((id) => WORKSPACE_NAMES[id]).map((id) => [id, { name: WORKSPACE_NAMES[id]!, slug: id.slice(3).replace(/_/g, "-") }])),
		prepareDataDir: () => {},
		// `cli-runner`: a runner the CLI set up in the default folder, with no background service (not this app's).
		existingRunners: () => (name === "cli-runner" ? [{ dataDir: "C:\\Users\\alex\\.yard", desktop: false, enrolled: true }] : setUp ? [{ dataDir: "C:\\Users\\alex\\yard", desktop: true, enrolled: true }] : []),
		recentLogs: async () => LOG_LINES,
		startWaitMs: 0,
		updates: () => ({ notice: name === "computer" ? { to: "0.14.0", at: new Date().toISOString() } : null, entries: [{ from: "0.13.2", to: "0.14.0", at: new Date().toISOString(), outcome: "installed" }], auto, available: auto ? null : "0.15.0" }),
		setAutoUpdate: (_dataDir, on) => {
			auto = on;
		},
		server: async () => ({ kind: "official", apiUrl: "https://api.useyard.app", webUrl: "https://useyard.app", reachable: true }),
		useServer: async () => {},
		ensureLocalServer: async () => {},
		runsApi: running ? fakeApps() : undefined,
	};
}
