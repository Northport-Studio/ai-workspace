/**
 * The window's state: one poll of `yard desktop`'s `/api/state` every two seconds, and the calls the pages make.
 * The session key comes in the URL fragment the shell opened the window with (`#key=…`), which no request carries.
 */
import type { ActivityEntry, CheckResult, DesktopState, RunMode, ServerKind } from "./types.ts";

export type Page = "computer" | "logs" | "control" | "activity" | "help";

/** What the tray shows (the Tauri shell's `set_tray`). */
export type TrayState = "online" | "working" | "needs-you" | "paused" | "offline";

export function trayState(s: DesktopState | null): TrayState {
	if (!s?.runner) return "offline";
	if (s.problem || (s.control?.pending.length ?? 0) > 0) return "needs-you";
	if (s.runner.control.paused) return "paused";
	if (!s.runner.connected) return "offline";
	return s.runner.agents.working > 0 ? "working" : "online";
}

/** Which screen leads: signing in, getting the computer ready, or the computer itself. */
export function stage(s: DesktopState | null): "loading" | "sign-in" | "setup" | "computer" {
	if (!s) return "loading";
	if (!s.account) return "sign-in";
	if (!s.setUp && !s.runner) return "setup";
	return "computer";
}

/** Setup may go on once nothing it needs is missing or failing (the image is made by setup itself). */
export function checksPass(checks: CheckResult[] | null): boolean {
	return !!checks && checks.every((c) => c.state === "ready" || c.state === "warn" || c.state === "skipped" || c.id === "image");
}

export class Desktop {
	state = $state<DesktopState | null>(null);
	page = $state<Page>("computer");
	error = $state<string | null>(null);
	activity = $state<ActivityEntry[]>([]);
	copied = $state(false);
	/** Switching servers (starting the one on this computer takes a while). */
	switching = $state(false);
	private timer: ReturnType<typeof setInterval> | null = null;
	private readonly key: string;

	constructor(private readonly base = "") {
		this.key = new URLSearchParams(location.hash.slice(1)).get("key") ?? "";
	}

	private async call<T>(path: string, body?: unknown): Promise<T> {
		const res = await fetch(`${this.base}${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: { "x-yard-desktop-key": this.key, ...(body === undefined ? {} : { "content-type": "application/json" }) },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
		});
		const data = (await res.json().catch(() => ({}))) as T & { error?: string };
		if (!res.ok) throw new Error(data.error ?? `${res.status}`);
		return data;
	}

	private async act(path: string, body: unknown = {}): Promise<void> {
		this.error = null;
		try {
			await this.call(path, body);
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
		await this.refresh();
	}

	async refresh(): Promise<void> {
		try {
			this.state = await this.call<DesktopState>("/api/state");
			this.tray();
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	start(): () => void {
		void this.refresh().then(() => (this.state?.account && !this.state.checks ? this.check() : undefined));
		this.timer = setInterval(() => void this.refresh(), 2000);
		// A problem is checked again every 30 seconds, so a fixed one clears by itself.
		const recheck = setInterval(() => (this.state?.problem && !this.state.task?.running ? void this.check() : undefined), 30_000);
		return () => {
			if (this.timer) clearInterval(this.timer);
			clearInterval(recheck);
		};
	}

	/** Tells the Tauri shell what the tray shows; nothing outside the shell. */
	private tray(): void {
		const tauri = (globalThis as { __TAURI__?: { core?: { invoke?: (cmd: string, args: unknown) => Promise<unknown> } } }).__TAURI__;
		void tauri?.core?.invoke?.("set_tray", { state: trayState(this.state) }).catch(() => {});
		// The shell updates itself only while automatic updates are on, like the runner.
		if (this.state) void tauri?.core?.invoke?.("set_auto_update", { on: this.state.updates.auto }).catch(() => {});
	}

	/** Tells the shell to install its own newer build now ("Update now"); outside the shell, nothing. */
	private shellUpdateNow(): void {
		const tauri = (globalThis as { __TAURI__?: { core?: { invoke?: (cmd: string, args: unknown) => Promise<unknown> } } }).__TAURI__;
		void tauri?.core?.invoke?.("update_now", {}).catch(() => {});
	}

	check = () => this.act("/api/check");
	/** The setup screen's choice: the checks are asked again for it. */
	chooseMode = (mode: RunMode) => this.act("/api/check", { mode });
	/** Switches a runner already set up; the window asked the person to confirm first. */
	setMode = (mode: RunMode) => this.act("/api/mode", { mode });
	addOrgs = () => this.act("/api/orgs/add");
	removeOrg = (local: string) => this.act("/api/orgs/remove", { local });
	startRunner = () => this.act("/api/runner/service", { action: "start" });
	stopRunner = () => this.act("/api/runner/service", { action: "stop" });
	/** The last "Test connection", shown until the next. */
	tested = $state<{ ok: boolean; lines: { ok: boolean; text: string }[] } | null>(null);
	testing = $state(false);
	testConnection = async () => {
		this.testing = true;
		try {
			this.tested = await this.call("/api/runner/test", {});
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
		this.testing = false;
	};
	/** The Logs page: the runner's last lines, read again every few seconds while it follows. */
	logLines = $state<string[]>([]);
	loadLogs = async () => {
		try {
			this.logLines = (await this.call<{ lines: string[] }>("/api/logs", { lines: 400 })).lines;
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	};
	signIn = () => this.act("/api/sign-in");
	install = (dep: string) => this.act("/api/install", { dep });
	fix = (fix: string) => this.act("/api/fix", { fix });
	setUp = (dataDir: string, mode: RunMode) => this.act("/api/setup", { dataDir, mode });
	adopt = (dataDir: string) => this.act("/api/adopt", { dataDir });
	answer = (approvalId: string, approve: boolean) => this.act("/api/control/answer", { approvalId, approve });
	setLevel = (level: string) => this.act("/api/control/level", { level });
	pause = () => this.act("/api/control/pause");
	resume = () => this.act("/api/control/resume");
	block = (workspaceId: string) => this.act("/api/control/block", { workspaceId });
	allow = (workspaceId: string) => this.act("/api/control/allow", { workspaceId });
	setAutoUpdate = (on: boolean) => this.act("/api/updates/auto", { on });
	useServer = async (kind: ServerKind, apiUrl?: string) => {
		this.switching = true;
		await this.act("/api/server", { kind, ...(apiUrl ? { apiUrl } : {}) });
		this.switching = false;
	};
	updateNow = async () => {
		await this.act("/api/updates/now");
		this.shellUpdateNow();
	};

	async createWorkspace(org: string, name: string): Promise<void> {
		await this.act("/api/workspace", { org, name });
	}

	async loadActivity(method?: string): Promise<void> {
		try {
			const res = await this.call<{ ok: boolean; result?: { entries: ActivityEntry[] } }>("/api/activity", { limit: 200, ...(method ? { method } : {}) });
			this.activity = res.result?.entries ?? [];
		} catch (err) {
			this.error = err instanceof Error ? err.message : String(err);
		}
	}

	async copySupport(): Promise<void> {
		const { text } = await this.call<{ text: string }>("/api/support");
		await navigator.clipboard.writeText(text).catch(() => {});
		this.copied = true;
		setTimeout(() => (this.copied = false), 3000);
	}

	/** The web app of the server in use (what its API says), else the hosted Yard's. */
	openYard(path = ""): void {
		const web = this.state?.server?.webUrl ?? (this.state?.account?.apiUrl ?? "https://api.useyard.app").replace(/\/\/api\./, "//");
		window.open(`${web}${path}`, "_blank");
	}
}
