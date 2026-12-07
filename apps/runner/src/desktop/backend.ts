/**
 * Yard for desktop's backend: everything its window does, served on 127.0.0.1 by `yard desktop` (`server.ts`) and
 * nothing in the window itself but showing it. Connecting the computer (`yard connect --json --no-browser --service`:
 * one code confirmed in the browser gives the `yard` command its key and, when the person chose to run workspaces
 * here, the runner its registrations), checking and installing what the computer lacks (`yard runner check|install
 * --json`), finishing a runner's setup (`yard runner up --service`, from the token the connection saved), its status,
 * local control and support details all go through here. No key or token passes through the window, and every side
 * effect comes in through `DesktopDeps` so it is tested without a machine.
 */
import { type RunnerErrorReport, runnerError } from "@yard/shared";
import type { Connection } from "../cli/connect.ts";
import type { RequestedBy } from "@yard/shared/protocol";
import type { CheckResult } from "../deps/check.ts";
import type { SetupEvent } from "../setup-steps.ts";
import type { ControlRequest } from "../control/socket.ts";

export interface Account {
	apiUrl: string;
	user: { id: string; name: string; email: string };
	orgs: { id: string; slug: string; name: string }[];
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

export interface ExistingRunner {
	dataDir: string;
	desktop: boolean;
	enrolled: boolean;
}

export interface DesktopDeps {
	version: string;
	platform: NodeJS.Platform;
	hostname?: () => string;
	/** This computer's processors and memory, for the Overview's header. */
	spec?: () => { cpus: number; memBytes: number };
	defaultDataDir: string;
	/**
	 * Runs `yard runner <args>` with `--json`, giving each event as it comes; `stdin` is written and closed. `argv`: the
	 * `yard` to run instead of this one (the copy the service runs from, `installYard`), or `yardCli` for `yard <args>`.
	 */
	yard(args: string[], onEvent: (e: SetupEvent) => void, stdin?: string, argv?: string[]): Promise<number>;
	/** How to run `yard` itself rather than `yard runner` (`yard connect`), when there is no copy in the data folder. */
	yardCli?: string[];
	/**
	 * Copies this `yard` into the data folder and answers how to run that copy. The background service runs it from
	 * there, not from inside the app (a runner updates its own executable, which must never be a signed app's file).
	 */
	installYard?(dataDir: string): string[] | null;
	/** How to run the copy `installYard` made, without copying it again (it may be running); null when there is none. */
	installedYard?(dataDir: string): string[] | null;
	/**
	 * Replaces that copy with this `yard` when the copy is older (this app was updated; the service still runs the build
	 * it was set up with). True when it was replaced; the runner uses it from its next start.
	 */
	refreshYard?(dataDir: string): Promise<boolean>;
	/** What this computer has and lacks for workspaces run in `mode`. */
	checks(dataDir: string, mode: RunMode): Promise<CheckResult[]>;
	/** The mode saved in the folder's `config.json` (or set by RUNNER_MODE); null before a runner was set up there. */
	savedMode(dataDir: string): RunMode | null;
	/** The account of the key `yard connect` saved in the CLI's key store (the one `yard login` uses), or null. */
	account(): Promise<Account | null>;
	openUrl(url: string): Promise<void>;
	/** Starts Docker Desktop (or the engine the computer has), as the person would. */
	startDocker(): Promise<void>;

	createWorkspace(org: string, name: string, runnerId: string): Promise<{ url: string }>;
	/** A request to the running runner's control socket; null when none listens. */
	control(dataDir: string, req: ControlRequest): Promise<{ ok: boolean; result?: unknown; error?: string } | null>;
	/**
	 * Saved before the runner starts: `desktop: true`, the control level, its owner (config.json). `owner` null: not known
	 * yet (before the first connection); one saved earlier is kept.
	 */
	prepareDataDir(dataDir: string, owner: RequestedBy | null): void;
	existingRunners(): ExistingRunner[];
	/** The runner's last `lines` log lines (its service log, or the file a terminal runner writes). */
	recentLogs(dataDir: string, lines?: number): Promise<string[]>;
	/** Who this computer runs for (`connections.json`, written by `yard runner connect`): never tokens. */
	connections(dataDir: string): Connection[];
	updates(dataDir: string): DesktopUpdates;
	/** Saves the "Automatic updates" switch (config.json; the runner reads it at every check). */
	setAutoUpdate(dataDir: string, on: boolean): void;
	/** The server in use now, and whether it answers. */
	server(): Promise<ServerChoice>;
	/**
	 * Uses another server from now on (the CLI's current instance). `custom` needs `apiUrl`, which must answer as a Yard
	 * API; `local` starts the server on this computer when it is not running and waits until it answers.
	 */
	useServer(kind: ServerKind, apiUrl?: string): Promise<void>;
	/** Starts the server on this computer when it is the one in use and does not answer (at start, and every minute). */
	ensureLocalServer(): Promise<void>;
	/**
	 * Direct mode on Windows: whether workspaces run as the hidden workspace account (`windows/account.ts`), and the
	 * folders outside the workspace the owner let it use. Null where it does not apply (containers, not Windows).
	 */
	isolation?(dataDir: string): Isolation | null;
	/**
	 * The names of workspaces, from the API (`GET /v1/workspaces/{ws}`), with their slugs when it gives them (for links
	 * to the workspace's pages in Yard); those it does not know are left out.
	 */
	workspaceNames?(ids: string[]): Promise<Record<string, string | { name: string; slug: string }>>;
	/** Whether a background service is installed for the runner in this folder (false: set up in a terminal, none yet). */
	serviceInstalled?(dataDir: string): boolean;
	/** Keeps one line of the window's trace on disk (`<data folder>/logs/desktop.log`), for support when the window cannot show it. */
	appendTrace?(dataDir: string, line: string): void;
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

/** One line of what the backend is doing, shown while the window waits for it (the "Starting" screen). */
export interface TraceLine {
	n: number;
	at: string;
	text: string;
}

/** A task's event as one line of the trace. */
function eventLine(e: SetupEvent): string | null {
	switch (e.type) {
		case "step":
			return `${e.step}: ${e.mark}${e.detail ? ` · ${e.detail}` : ""}`;
		case "detail":
		case "next":
			return e.text;
		case "done":
			return `done (exit ${e.exitCode})`;
		case "install":
			return `${e.label}: ${e.state}`;
		case "check":
			return `check ${e.result.title}: ${e.result.state}${e.result.detail ? ` · ${e.result.detail}` : ""}`;
		case "connect":
			return `waiting for the browser (code ${e.code})`;
		case "connected":
			return e.runners.length ? `confirmed: ${e.runners.map((r) => (r.scope === "personal" ? "your own runner" : `${r.orgName ?? r.name}'s runner`)).join(", ")}` : "confirmed: the yard command only, no workspaces here";
		default:
			return null;
	}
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

export interface DesktopUpdates {
	notice: { to: string; at: string } | null;
	entries: unknown[];
	/** False when the person turned automatic updates off. */
	auto: boolean;
	/** With automatic updates off: the newer version waiting for "Update now". */
	available: string | null;
}

/** Tokens and keys in support text, whatever the process redacted already. */
const SECRET = /\b(?:yr[a-z]_|yard_|ghs_|ghp_|gho_|sk-ant-|sk-)[A-Za-z0-9_\-.]{8,}|Bearer\s+[A-Za-z0-9_\-.]{8,}/g;
export const redactSecrets = (text: string) => text.replace(SECRET, "[redacted]");

export class DesktopBackend {
	account: Account | null = null;
	checks: CheckResult[] | null = null;
	/**
	 * The browser gave this computer runners in this session, but the runner is not set up to the end yet (a dependency
	 * was missing): the setup screen leads until "Finish setting up" works.
	 */
	finishing = false;
	task: Task | null = null;
	dataDir: string;
	runnerId: string | null = null;
	server: ServerChoice | null = null;
	private serverCheckedAt = 0;
	/** The mode chosen on the setup screen, before a runner saved one in its folder. */
	private chosenMode: RunMode = "docker";
	/** What the backend did, newest last (`/api/trace`): every step until the window first has its state, then what is slow or fails. */
	readonly trace: TraceLine[] = [];
	private traceN = 0;
	private answered = false;

	note(text: string): void {
		const line = { n: ++this.traceN, at: new Date().toISOString(), text };
		this.trace.push(line);
		if (this.trace.length > 500) this.trace.shift();
		try {
			this.d.appendTrace?.(this.dataDir, `${line.at} ${text}`);
		} catch {
			// The window still shows it.
		}
	}

	/**
	 * A control request for the window's state, never longer than 6 s: a pipe that takes the connection but never answers
	 * (a runner stuck, an older one holding it) would otherwise keep the window on "Starting" for good. No answer counts
	 * as no runner, and the trace says so.
	 */
	private async ask(req: ControlRequest): Promise<{ ok: boolean; result?: unknown; error?: string } | null> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<"late">((resolve) => (timer = setTimeout(() => resolve("late"), 6_000)));
		const answer = await Promise.race([this.d.control(this.dataDir, req).catch(() => null), late]);
		clearTimeout(timer);
		if (answer === "late") {
			this.note(`The runner's control pipe took the request (${req.op}) but gave no answer within 6 s: counted as not running`);
			return null;
		}
		return answer;
	}

	/** One step, traced: always before the window's first answer, afterwards only when slow or failing. */
	private async step<T>(label: string, run: () => T | Promise<T>): Promise<T> {
		const started = Date.now();
		const loud = !this.answered;
		if (loud) this.note(`${label}…`);
		const slow = setTimeout(() => this.note(`${label}: still waiting after 3 s`), 3_000);
		try {
			const value = await run();
			const ms = Date.now() - started;
			if (loud || ms > 1_000) this.note(`${label}: done in ${ms} ms`);
			return value;
		} catch (err) {
			this.note(`${label} failed: ${err instanceof Error ? err.message : String(err)}`);
			throw err;
		} finally {
			clearTimeout(slow);
		}
	}

	constructor(private readonly d: DesktopDeps) {
		const existing = d.existingRunners().find((r) => r.desktop) ?? null;
		this.dataDir = existing?.dataDir ?? d.defaultDataDir;
	}

	/** The mode of the runner in this app's folder: what it saved, else what the setup screen chose. */
	get mode(): RunMode {
		return this.d.savedMode(this.dataDir) ?? this.chosenMode;
	}

	async refreshAccount(): Promise<void> {
		await this.step("Asking the Yard server whether it answers", () => this.refreshServer());
		this.note(this.server ? `Server: ${this.server.apiUrl} (${this.server.reachable ? "answers" : "does not answer"})` : "Server: unknown");
		this.account = await this.step("Reading who is signed in", () => this.d.account()).catch(() => null);
		this.note(this.account ? `Signed in as ${this.account.user.name}` : "Not signed in");
	}

	/** Asks the server whether it answers: at most every 30 seconds from the window's poll, at once after a change. */
	private async refreshServer(force = true): Promise<void> {
		if (!force && Date.now() - this.serverCheckedAt < 30_000) return;
		this.serverCheckedAt = Date.now();
		this.server = await this.d.server().catch(() => this.server);
		// The server on this computer stopped (a restart, a crash): it is started again, as the runner's service would be.
		if (this.server?.kind === "local" && !this.server.reachable) void this.d.ensureLocalServer().catch(() => {});
	}

	/**
	 * Switches to another server. The account is that server's (the CLI keeps one key per server), so the window may ask
	 * to connect again; a runner already set up here stays with the server it was set up with.
	 */
	async useServer(kind: ServerKind, apiUrl?: string): Promise<void> {
		if (this.task?.running) throw new Error("something is being set up; wait for it to finish");
		if (kind === "custom" && !apiUrl) throw new Error("enter the address of the Yard API");
		await this.d.useServer(kind, apiUrl);
		await this.refreshAccount();
	}

	/** Everything the window shows, in one answer it polls. */
	async state() {
		const status = await this.step("Asking the runner how it is (control pipe)", () => this.ask({ op: "status" }));
		if (!this.answered) this.note(status?.ok ? "Yard answers on this computer" : "Yard does not answer on this computer");
		const control = status?.ok ? await this.step("Reading the runner's control settings", () => this.ask({ op: "control" })) : null;
		const running = status?.ok ? (status.result as Record<string, unknown> & { connected?: boolean; runnerId?: string | null }) : null;
		if (running?.runnerId) this.runnerId = running.runnerId;
		const existing = await this.step("Looking for Yard already set up on this computer", () => this.d.existingRunners());
		const updates = await this.step("Reading the update history", () => this.d.updates(this.dataDir));
		await this.step("Checking the Yard server", () => this.refreshServer(false));
		const connections = await this.step("Reading who this computer runs for", () => this.d.connections(this.dataDir));
		const names = this.namesFor(((running as { workspaces?: { id: string }[] } | null)?.workspaces ?? []).map((w) => w.id));
		if (!this.answered) this.note("Ready: showing the window");
		this.answered = true;
		return {
			version: this.d.version,
			platform: this.d.platform,
			account: this.account,
			server: this.server,
			/** This computer's name and size, for the Overview's header. */
			hostname: this.d.hostname?.() ?? null,
			spec: this.d.spec?.() ?? null,
			finishing: this.finishing,
			dataDir: this.dataDir,
			mode: this.mode,
			runner: running,
			/** Who this computer runs for: its own runner and the organizations it serves. */
			connections,
			/** Workspace id → name, as far as the API told yet (asked once per id, in the background). */
			workspaceNames: names,
			/** Workspace id → slug, for links to its pages in Yard (Mods, Computers); filled with the names. */
			workspaceSlugs: Object.fromEntries(Object.keys(names).filter((id) => this.slugs.has(id)).map((id) => [id, this.slugs.get(id)!])),
			/** The code and page of a connection waiting for the browser, while one does. */
			connecting: this.connecting(),
			control: control?.ok ? control.result : null,
			checks: this.checks,
			task: this.task,
			// A computer connected for the `yard` command only has nothing a missing dependency would stop.
			problem: running || this.finishing || existing.some((r) => r.dataDir === this.dataDir && r.enrolled) ? this.problem(running, updates.entries as { outcome?: string; at?: string; to?: string; from?: string }[]) : null,
			/** A runner the CLI installed on this computer: offered to be managed here rather than installing a second. */
			existing: existing.filter((r) => r.enrolled && !r.desktop),
			setUp: existing.some((r) => r.desktop && r.enrolled),
			/** Direct mode on Windows: workspaces run as a hidden account without access to the owner's files, or as the owner. */
			isolation: this.mode === "direct" ? (this.d.isolation?.(this.dataDir) ?? null) : null,
			/** False when no background service is installed yet: Start installs one. */
			serviceInstalled: this.d.serviceInstalled?.(this.dataDir) ?? true,
			updates,
		};
	}

	/**
	 * The one problem the window leads with: a failing check, else a runner that runs but is not connected, else an
	 * update that was put back in the last day.
	 */
	problem(running: { connected?: boolean } | null, updates: { outcome?: string; at?: string; to?: string; from?: string }[] = []): RunnerErrorReport | null {
		const failing = this.checks?.find((c) => c.error && (c.state === "failed" || c.state === "missing") && c.id !== "image");
		if (failing?.error) return failing.error;
		if (running && running.connected === false) return runnerError("YRD-ONLINE-001");
		const last = updates.at(-1);
		if (last?.outcome === "rolled_back" && last.at && Date.now() - Date.parse(last.at) < 24 * 3600_000) return runnerError("YRD-UPDATE-001", `${last.to} did not come online; ${last.from} runs again`);
		return null;
	}

	/** The `connect` event of a connection or an "Add organizations" that is still waiting for the browser. */
	private connecting(): { code: string; verifyUrl: string } | null {
		const t = this.task;
		if (!t?.running || (t.kind !== "connect" && t.kind !== "orgs")) return null;
		if (t.events.some((e) => e.type === "connected")) return null;
		const e = [...t.events].reverse().find((x) => x.type === "connect");
		return e && e.type === "connect" ? { code: e.code, verifyUrl: e.verifyUrl } : null;
	}

	/** `mode`: the setup screen's choice; a runner already set up keeps the mode it saved (`setMode` changes that). */
	async check(mode?: RunMode): Promise<CheckResult[]> {
		if (mode) this.chosenMode = mode;
		this.checks = await this.d.checks(this.dataDir, this.mode);
		return this.checks;
	}

	/** One command at a time, its events kept for the window. */
	private async run(kind: Task["kind"], label: string, args: string[], stdin?: string, argv?: string[]): Promise<boolean> {
		if (this.task?.running) throw new Error("something is already being set up; wait for it to finish");
		const task: Task = { kind, label, running: true, ok: null, events: [], error: null };
		this.task = task;
		this.note(`${label}: ${kind === "connect" ? "yard" : "yard runner"} ${args.join(" ")}`);
		const code = await this.d.yard(
			args,
			(e) => {
				task.events = [...task.events, e].slice(-60);
				const line = eventLine(e);
				if (line) this.note(`  ${line}`);
				// The confirmation page opens once, as soon as the CLI has its code.
				if (e.type === "connect") void this.d.openUrl(e.verifyUrl).catch(() => {});
				// Confirmed: the key is saved, so the window can name the account while the runner (if any) is set up.
				if (e.type === "connected") {
					if (e.runners.length) this.finishing = true;
					void this.refreshAccount().catch(() => {});
				}
				if (e.type === "next" && e.error) task.error = e.error;
				if (e.type === "install" && e.error) task.error = e.error;
				if (e.type === "check" && e.result.error && e.result.state !== "ready") task.error ??= e.result.error;
			},
			stdin,
			argv,
		).catch((err) => {
			task.events = [...task.events, { type: "detail", text: String(err instanceof Error ? err.message : err) }];
			this.note(`  ${String(err instanceof Error ? err.message : err)}`);
			return 1;
		});
		this.note(`${label}: ${code === 0 ? "done" : `failed (exit ${code})`}`);
		task.running = false;
		task.ok = code === 0;
		if (task.ok) task.error = null;
		return task.ok;
	}

	/** Installs one dependency. The window asked the person first: this is their yes. */
	async install(dep: "docker" | "git" | "python" | "wsl"): Promise<boolean> {
		const ok = await this.run("install", `Installing ${dep}`, ["install", dep, "--yes"]);
		await this.check();
		return ok;
	}

	/** A one-press fix from the error catalog. */
	async fix(fix: string): Promise<boolean> {
		switch (fix) {
			case "install-docker":
				return this.install("docker");
			case "install-git":
				return this.install("git");
			case "install-python":
				return this.install("python");
			case "wsl-update":
				return this.install("wsl");
			case "start-docker": {
				await this.d.startDocker().catch(() => {});
				await this.check();
				return !this.checks?.some((c) => c.id === "engine" && c.state !== "ready");
			}
			case "rebuild-image":
				return this.run("fix", "Preparing the workspace image", ["setup", "--rebuild", "--data-dir", this.dataDir]);
			case "restart-runner":
				return this.run("fix", "Restarting Yard", ["service", "restart", "--data-dir", this.dataDir]);
			case "sign-in":
				return this.connect();
			default:
				return false;
		}
	}

	private owner(): RequestedBy | null {
		return this.account ? { userId: this.account.user.id, name: this.account.user.name } : null;
	}

	/**
	 * Connects this computer (`yard connect`): the browser opens on the confirmation page, where the person checks the
	 * code and chooses what the computer may do. The `yard` command gets its key (saved where `yard login` saves it) and,
	 * when they chose to run workspaces here, the runner its registrations, which the CLI sets up and starts as a
	 * background service at once. Keys and tokens go from the API to the CLI, never through the window. Also "Run
	 * workspaces on this computer" later, and "Connect again" when the key no longer works.
	 */
	async connect(): Promise<boolean> {
		this.d.prepareDataDir(this.dataDir, this.owner());
		const mode = this.mode;
		this.chosenMode = mode;
		// The service runs from a copy in the data folder: `yard connect` from that copy (its argv without `runner`).
		const copy = this.d.installYard?.(this.dataDir) ?? null;
		const argv = copy ? copy.slice(0, copy.at(-1) === "runner" ? -1 : undefined) : this.d.yardCli;
		const server = this.server?.apiUrl;
		const ok = await this.run("connect", "Connecting this computer", ["connect", ...(server ? ["--server", server] : []), "--service", "--mode", mode, ...(mode === "direct" ? ["--yes"] : []), "--no-install-docker", "--no-browser", "--data-dir", this.dataDir], undefined, argv);
		await this.afterSetup(ok);
		return ok;
	}

	/**
	 * Finishes the runner's setup after a connection whose setup stopped (a dependency was missing, or the person chose
	 * to run without containers): `yard runner up --service` carries on from the token the connection saved.
	 */
	async finishSetup(input: { mode?: RunMode } = {}): Promise<boolean> {
		if (!this.account) throw new Error("connect this computer first");
		const mode = input.mode ?? this.mode;
		this.chosenMode = mode;
		this.d.prepareDataDir(this.dataDir, this.owner());
		const argv = this.d.installedYard?.(this.dataDir) ?? this.d.installYard?.(this.dataDir) ?? undefined;
		const ok = await this.run("setup", "Setting up this computer", ["up", "--service", "--mode", mode, ...(mode === "direct" ? ["--yes"] : []), "--no-install-docker", "--data-dir", this.dataDir], undefined, argv);
		await this.afterSetup(ok);
		return ok;
	}

	/** The account from the saved key, the runner told who owns it, and the checks again for the screen that follows. */
	private async afterSetup(ok: boolean): Promise<void> {
		await this.refreshAccount();
		const owner = this.owner();
		if (owner) {
			this.d.prepareDataDir(this.dataDir, owner);
			// A runner the CLI started before the owner was known learns it now.
			void this.ask({ op: "owner", owner }).catch(() => null);
		}
		if (ok) this.finishing = false;
		await this.check().catch(() => null);
	}

	/** More organizations for the runner here (`yard runner connect --add`): picked in the browser, like the first time. */
	async addOrganizations(): Promise<boolean> {
		if (!this.account) throw new Error("connect this computer first");
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		return this.run("orgs", "Adding organizations", ["connect", "--add", "--api", this.account.apiUrl, "--no-browser", "--data-dir", this.dataDir], undefined, argv);
	}

	/** Stops serving one organization (`yard runner remove-org`); its files stay in the data folder. */
	async removeOrganization(local: string): Promise<boolean> {
		if (!this.d.connections(this.dataDir).some((c) => c.local === local && local !== "default")) throw new Error("this computer does not serve that organization as an extra one");
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		return this.run("orgs", "Removing the organization", ["remove-org", local, "--data-dir", this.dataDir], undefined, argv);
	}

	/**
	 * At the window's start: after this app was updated, the service's copy of `yard` is replaced with this one, and a
	 * runner that does not run (the old build stuck, or stopped by the update) is started from it. A runner that runs
	 * keeps running; it uses the new copy from its next restart. Nothing when the app was not updated.
	 */
	async upgradeRunner(): Promise<"current" | "replaced" | "started"> {
		const here = this.d.existingRunners().find((r) => r.dataDir === this.dataDir);
		if (!here?.desktop || !here.enrolled) {
			this.note(`No runner of this app in ${this.dataDir} yet`);
			return "current";
		}
		const replaced = await this.step("Checking the runner's copy of yard against this app's", async () => (await this.d.refreshYard?.(this.dataDir)) ?? false).catch(() => false);
		if (!replaced) {
			this.note("The runner's copy of yard is up to date");
			return "current";
		}
		this.note("Replaced the runner's copy of yard with this app's");
		if ((await this.d.control(this.dataDir, { op: "status" }))?.ok) {
			this.note("The runner runs: it uses the new copy from its next restart");
			return "replaced";
		}
		await this.service("start");
		return "started";
	}

	/**
	 * Keeps workspaces out of the owner's files, or lets them run as the owner again (`yard runner isolate on|off`):
	 * Windows asks for administrator rights once, then the runner restarts. The window explained both before this.
	 */
	async setIsolation(on: boolean): Promise<boolean> {
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		return this.run("isolation", on ? "Keeping workspaces out of your files" : "Letting workspaces run as you", ["isolate", on ? "on" : "off", "--data-dir", this.dataDir], undefined, argv);
	}

	/** Makes more workspace accounts (`yard runner isolate more`): when every account belongs to a workspace. */
	async moreAccounts(): Promise<boolean> {
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		return this.run("isolation", "Making more workspace accounts", ["isolate", "more", "--data-dir", this.dataDir], undefined, argv);
	}

	/** A folder outside one workspace that it may use (`write`: change too), or no longer (`yard runner isolate allow|deny`). */
	async shareFolder(workspace: string, path: string, allow: boolean, write = false): Promise<boolean> {
		if (!path.trim()) throw new Error("enter a folder");
		if (!workspace) throw new Error("pick a workspace");
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		const name = this.names.get(workspace) ?? workspace;
		return this.run("isolation", allow ? `Letting ${name} use ${path.trim()}` : `Taking ${path.trim()} back from ${name}`, ["isolate", allow ? "allow" : "deny", path.trim(), "--workspace", workspace, ...(allow && write ? ["--write"] : []), "--data-dir", this.dataDir], undefined, argv);
	}

	/** Workspace names known so far; the missing ones are asked of the API once, without holding up the window. */
	private readonly names = new Map<string, string>();
	/** Workspace id → its slug in Yard's addresses, as far as the API told. */
	private readonly slugs = new Map<string, string>();
	private readonly asked = new Set<string>();
	private namesFor(ids: string[]): Record<string, string> {
		const missing = ids.filter((id) => !this.asked.has(id));
		if (missing.length && this.d.workspaceNames) {
			for (const id of missing) this.asked.add(id);
			void this.d
				.workspaceNames(missing)
				.then((got) => {
					for (const [id, w] of Object.entries(got)) {
						this.names.set(id, typeof w === "string" ? w : w.name);
						if (typeof w !== "string") this.slugs.set(id, w.slug);
					}
				})
				.catch(() => {
					// Asked again after a while: the server may have been away.
					setTimeout(() => {
						for (const id of missing) this.asked.delete(id);
					}, 60_000);
				});
		}
		return Object.fromEntries(ids.filter((id) => this.names.has(id)).map((id) => [id, this.names.get(id)!]));
	}

	/** Start or Stop: the background service that runs the runner (`yard runner service start|stop`). */
	async service(action: "start" | "stop"): Promise<boolean> {
		if (this.task?.running) throw new Error("something is already being set up; wait for it to finish");
		// Start runs this app's build: a copy left from before an update would only do what it did before.
		if (action === "start") await this.d.refreshYard?.(this.dataDir).catch(() => false);
		// A runner set up in a terminal (`yard runner up` without a service) has no background service yet: Start installs
		// one, run from a copy of yard in the data folder (never the app's own file, which an update replaces).
		if (action === "start" && this.d.serviceInstalled?.(this.dataDir) === false) {
			this.note("No background service is installed for this runner: installing it");
			const argv = this.d.installedYard?.(this.dataDir) ?? this.d.installYard?.(this.dataDir) ?? undefined;
			return this.run("service", "Installing and starting Yard on this computer", ["service", "install", "--data-dir", this.dataDir], undefined, argv);
		}
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		return this.run("service", action === "start" ? "Starting Yard on this computer" : "Stopping Yard on this computer", ["service", action, "--data-dir", this.dataDir], undefined, argv);
	}

	/** "Test connection": the runner answers here, is linked to the server, and the server answers this computer too. */
	async testConnection(): Promise<{ ok: boolean; lines: { ok: boolean; text: string }[] }> {
		const status = await this.d.control(this.dataDir, { op: "status" });
		const running = status?.ok ? (status.result as { connected?: boolean; runnerId?: string | null; version?: string }) : null;
		this.server = await this.d.server().catch(() => this.server);
		const lines = [
			{ ok: !!running, text: running ? `The runner runs on this computer (Yard ${running.version ?? this.d.version}).` : "The runner does not run on this computer: press Start." },
			{ ok: !!running?.connected, text: running?.connected ? `It is connected to ${this.server?.apiUrl ?? "the server"}.` : "It is not connected to the server." },
			{ ok: !!this.server?.reachable, text: this.server?.reachable ? `${this.server.apiUrl} answers this computer.` : `${this.server?.apiUrl ?? "The server"} does not answer this computer.` },
		];
		return { ok: lines.every((l) => l.ok), lines };
	}

	/** The Logs page: the runner's last lines, with keys and tokens taken out. */
	async logs(lines = 400): Promise<string[]> {
		return (await this.d.recentLogs(this.dataDir, lines).catch(() => [])).map(redactSecrets);
	}

	/**
	 * Switches the runner set up here to `mode` (`yard runner config set mode`, which checks what the mode needs, saves
	 * it and starts the background service again). The window showed what running without containers gives up and the
	 * person confirmed: that is the `--yes`. Refused by the runner while workspaces run.
	 */
	async setMode(mode: RunMode): Promise<boolean> {
		if (mode === this.mode && this.d.savedMode(this.dataDir)) return true;
		const argv = this.d.installedYard?.(this.dataDir) ?? undefined;
		const label = mode === "direct" ? "Switching to running without containers" : "Switching to containers";
		const ok = await this.run("mode", label, ["config", "set", "mode", mode, ...(mode === "direct" ? ["--yes"] : []), "--data-dir", this.dataDir], undefined, argv);
		await this.check();
		return ok;
	}

	/** Manages a runner the CLI installed, instead of installing a second one. */
	adopt(dataDir: string): void {
		this.dataDir = dataDir;
		this.finishing = false;
		if (this.account) this.d.prepareDataDir(dataDir, this.owner());
	}

	async createWorkspace(org: string, name: string): Promise<{ url: string }> {
		if (!this.runnerId) throw new Error("this computer is not connected yet");
		const made = await this.d.createWorkspace(org, name, this.runnerId);
		await this.d.openUrl(made.url).catch(() => {});
		return made;
	}

	control(req: ControlRequest) {
		return this.d.control(this.dataDir, req);
	}

	setAutoUpdate(on: boolean): void {
		this.d.setAutoUpdate(this.dataDir, on);
	}

	/** "Update now" with automatic updates off: the running runner installs the newest build (signed only). */
	async updateNow() {
		const res = await this.d.control(this.dataDir, { op: "update-now" });
		if (!res) throw new Error("Yard is not running in the background; start it first");
		if (!res.ok) throw new Error(res.error ?? "the update did not start");
		return res.result;
	}

	/** "Copy details for support": version, OS, checks and recent log lines, with tokens taken out. */
	async supportDetails(): Promise<string> {
		const checks = this.checks ?? (await this.check());
		const logs = await this.d.recentLogs(this.dataDir).catch(() => []);
		const lines = [
			`Yard for desktop ${this.d.version} on ${this.d.platform}`,
			`data directory: ${this.dataDir}`,
			`server: ${this.server ? `${this.server.kind} ${this.server.apiUrl}${this.server.reachable ? "" : " (not answering)"}` : "unknown"}`,
			`mode: ${this.mode === "direct" ? "direct (no containers)" : "docker"}`,
			`runner: ${this.runnerId ?? "not connected"}`,
			"",
			"checks:",
			...checks.map((c) => `  ${c.state.padEnd(8)} ${c.title}: ${c.detail}${c.error ? ` (${c.error.code})` : ""}`),
			"",
			`last ${logs.length} log lines:`,
			...logs.slice(-50),
		];
		return redactSecrets(lines.join("\n"));
	}
}
