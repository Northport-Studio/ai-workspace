/**
 * The window's state: one poll of `yard desktop`'s `/api/state` every two seconds, and the calls the pages make.
 * The session key comes in the URL fragment the shell opened the window with (`#key=…`), which no request carries.
 */
import type { ActivityEntry, CheckResult, DesktopState, RunMode, ServerChoice, ServerKind } from "@yard/shared/desktop";
import { desktopInfo, invoke } from "./shell.ts";

export type Page = "computer" | "workspaces" | "settings" | "control" | "activity" | "logs";

/** What the tray shows (the Tauri shell's `set_tray`). */
export type TrayState = "online" | "working" | "needs-you" | "paused" | "offline";

export function trayState(s: DesktopState | null): TrayState {
	if (!s?.runner) return "offline";
	if (s.problem || (s.control?.pending.length ?? 0) > 0) return "needs-you";
	if (s.runner.control.paused) return "paused";
	if (!s.runner.connected) return "offline";
	return s.runner.agents.working > 0 ? "working" : "online";
}

/**
 * Which screen leads: Welcome until the computer is connected (the saved key names an account), the setup screen while
 * a runner the browser gave it is not set up to the end, else the computer itself (with or without a runner).
 */
export function stage(s: DesktopState | null): "loading" | "welcome" | "setup" | "computer" {
	if (!s) return "loading";
	if (!s.account) return "welcome";
	if (s.finishing) return "setup";
	return "computer";
}

/** The server as one short name: `useyard.app`, `yard.example.com`, `this computer`. */
export function serverName(server: ServerChoice | null): string {
	if (!server) return "useyard.app";
	if (server.kind === "local") return "this computer";
	try {
		return new URL(server.webUrl ?? server.apiUrl.replace(/\/\/api\./, "//")).host;
	} catch {
		return server.apiUrl;
	}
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

	/** What the backend did while the window waits for it (`/api/trace`), with the window's own lines: the "Starting" screen shows it. */
	trace = $state<{ at: string; text: string; from: "backend" | "window" }[]>([]);
	private traceAfter = 0;

	noteWindow(text: string): void {
		this.trace = [...this.trace, { at: new Date().toISOString(), text, from: "window" as const }].slice(-400);
	}

	private oldBackendNoted = false;

	/** New backend lines since the last read; quiet when the backend does not answer (the window's own lines say so). */
	async loadTrace(): Promise<void> {
		try {
			const { lines } = await this.call<{ lines: { n: number; at: string; text: string }[] }>(`/api/trace?after=${this.traceAfter}`, undefined, 5_000);
			if (!lines.length) return;
			this.traceAfter = lines[lines.length - 1]!.n;
			this.trace = [...this.trace, ...lines.map((l) => ({ at: l.at, text: l.text, from: "backend" as const }))].slice(-400);
		} catch (err) {
			// A backend without /api/trace is an older yard.exe than this window: the installer could not replace it.
			if (!this.oldBackendNoted && err instanceof Error && /not found|404/.test(err.message)) {
				this.oldBackendNoted = true;
				this.noteWindow("The backend is an older yard.exe than this window (it has no log): the installer could not replace yard.exe in the install folder");
			}
		}
	}

	/** `timeoutMs`: give up instead of waiting forever on a backend that does not answer. */
	private async call<T>(path: string, body?: unknown, timeoutMs?: number): Promise<T> {
		const res = await fetch(`${this.base}${path}`, {
			method: body === undefined ? "GET" : "POST",
			headers: { "x-yard-desktop-key": this.key, ...(body === undefined ? {} : { "content-type": "application/json" }) },
			...(body === undefined ? {} : { body: JSON.stringify(body) }),
			...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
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

	private refreshing = false;

	async refresh(): Promise<void> {
		// One state request at a time: a slow backend is not piled up with more.
		if (this.refreshing) return;
		this.refreshing = true;
		const first = !this.state;
		const started = Date.now();
		if (first) this.noteWindow("Asking the backend for this computer's state…");
		const waiting = first ? setInterval(() => this.noteWindow(`Still no answer after ${Math.round((Date.now() - started) / 1000)} s`), 5_000) : null;
		try {
			this.state = await this.call<DesktopState>("/api/state", undefined, 60_000);
			if (first) this.noteWindow(`The backend answered in ${Date.now() - started} ms`);
			this.tray();
		} catch (err) {
			const message = err instanceof Error ? (err.name === "TimeoutError" ? "the backend did not answer within 60 s" : err.message) : String(err);
			if (first) this.noteWindow(`State request failed: ${message}`);
			this.error = message;
		} finally {
			if (waiting) clearInterval(waiting);
			this.refreshing = false;
		}
	}

	start(): () => void {
		this.noteWindow(`Window opened${this.key ? "" : " without its key (#key=…): every request will be refused"}`);
		// Errors outside a screen (a handler, a timer) go into the log too.
		addEventListener("error", (e) => this.noteWindow(`Error: ${e.message}${e.filename ? ` (${e.filename.split("/").pop()}:${e.lineno})` : ""}`));
		addEventListener("unhandledrejection", (e) => this.noteWindow(`Error: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));
		void this.loadTrace();
		// The trace, so the "Starting" screen (and the Logs page) shows what happens.
		const tracer = setInterval(() => void this.loadTrace(), 1500);
		void this.refresh().then(() => (this.state?.account && !this.state.checks ? this.check() : undefined));
		this.timer = setInterval(() => void this.refresh(), 2000);
		// A problem is checked again every 30 seconds, so a fixed one clears by itself.
		const recheck = setInterval(() => (this.state?.problem && !this.state.task?.running ? void this.check() : undefined), 30_000);
		return () => {
			if (this.timer) clearInterval(this.timer);
			clearInterval(recheck);
			clearInterval(tracer);
		};
	}

	/** Tells the Tauri shell what the tray shows and what the web app may know; nothing outside the shell. */
	private tray(): void {
		void invoke("set_tray", { state: trayState(this.state) });
		// The shell updates itself only while automatic updates are on, like the runner.
		if (this.state) void invoke("set_auto_update", { on: this.state.updates.auto });
		void invoke("set_desktop_info", { info: { version: "", ...desktopInfo(this.state) } });
	}

	/** Tells the shell to install its own newer build now ("Update now"); outside the shell, nothing. */
	private shellUpdateNow(): void {
		void invoke("update_now");
	}

	check = () => this.act("/api/check");
	/** The setup screen's choice: the checks are asked again for it. */
	chooseMode = (mode: RunMode) => this.act("/api/check", { mode });
	/** Switches a runner already set up; the window asked the person to confirm first. */
	setMode = (mode: RunMode) => this.act("/api/mode", { mode });
	addOrgs = () => this.act("/api/orgs/add");
	removeOrg = (local: string) => this.act("/api/orgs/remove", { local });
	startRunner = () => this.act("/api/runner/service", { action: "start" });
	setIsolation = (on: boolean) => this.act("/api/isolation", { on });
	moreAccounts = () => this.act("/api/isolation/more");
	shareFolder = (workspace: string, path: string, allow: boolean, write: boolean) => this.act("/api/isolation/folder", { workspace, path, allow, write });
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
	/** Welcome's Connect, and "Run workspaces on this computer" later: `yard connect`, one code in the browser. */
	connect = () => this.act("/api/connect");
	/**
	 * The web app's `connect_start` (Get started's Computer step in the window): `yard connect` without the browser, and
	 * only the code goes back to the shell, which hands it to the page. The computer is connected only after the
	 * person's yes in this window (`confirmConnect`).
	 */
	connectFromWeb = async () => {
		const answer = (args: Record<string, unknown>) => void invoke("connect_code", args);
		try {
			await this.call("/api/connect", { embedded: true });
		} catch (err) {
			return answer({ error: err instanceof Error ? err.message : String(err) });
		}
		const until = Date.now() + 45_000;
		while (Date.now() < until) {
			await this.refresh();
			const c = this.state?.connecting;
			if (c?.code && c.expiresAt) return answer({ code: { code: c.code, expiresAt: c.expiresAt } });
			const t = this.state?.task;
			if (t?.kind === "connect" && !t.running) return answer({ error: t.error?.title ?? "This computer could not start connecting" });
			await new Promise((done) => setTimeout(done, 300));
		}
		answer({ error: "This computer did not get a code in time" });
	};
	/** "Connect this computer to …?": the person's answer to a connection the web app approved. */
	confirmConnect = (yes: boolean) => this.act("/api/connect/confirm", { yes });
	install = (dep: string) => this.act("/api/install", { dep });
	fix = (fix: string) => this.act("/api/fix", { fix });
	finishSetup = (mode: RunMode) => this.act("/api/setup", { mode });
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

	/** The Terminal card's command, copied: "Copied" for a few seconds. */
	commandCopied = $state(false);
	copyCommand = async (text: string) => {
		await navigator.clipboard.writeText(text).catch(() => {});
		this.commandCopied = true;
		setTimeout(() => (this.commandCopied = false), 3000);
	};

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
