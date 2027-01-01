/**
 * What a project needs from a machine to check its work (docs/runner.md, Remote runs): a desktop, an operating system,
 * a real screen, a GPU, KVM. The agent declares it with `yard needs set`; runners of the org that meet it are offered,
 * and `yard remote run` runs commands on the one a person picks.
 */
import { z } from "zod";

export const NeedOs = z.enum(["linux", "macos", "windows"]);
export type NeedOs = z.infer<typeof NeedOs>;

export const Need = z
	.object({
		/** A screen to open windows on: a virtual one (Xvfb) is enough unless `realScreen`. */
		desktop: z.boolean().default(true),
		os: NeedOs.optional(),
		/** A signed-in desktop session on the machine itself, not a virtual display. */
		realScreen: z.boolean().optional(),
		gpu: z.boolean().optional(),
		kvm: z.boolean().optional(),
		/** One line on why, shown on the card. */
		why: z.string().trim().max(500).default(""),
	})
	.meta({ id: "Need" });
export type Need = z.infer<typeof Need>;

/** What `runnerMeets` reads: the parts of `RunnerCapabilities` a need depends on. */
export interface NeedCapabilities {
	os: string;
	driver: "docker" | "process";
	display: boolean;
	gpu: string[];
	kvm?: { gid: number } | null;
}

/** The OS a runner's commands run on: a Docker-mode runner runs them in Linux boxes, whatever the machine is. */
export function runnerOs(caps: Pick<NeedCapabilities, "os" | "driver">): NeedOs | null {
	if (caps.driver === "docker") return "linux";
	if (caps.os === "linux") return "linux";
	if (caps.os === "darwin") return "macos";
	if (caps.os === "win32") return "windows";
	return null;
}

const OS_LABEL: Record<NeedOs, string> = { linux: "Linux", macos: "macOS", windows: "Windows" };

/** A stable key for a need, e.g. `desktop:windows`, `desktop:linux+gpu`, `desktop:macos+screen`. */
export function needKey(need: Need): string {
	const extras = [need.realScreen ? "screen" : null, need.gpu ? "gpu" : null, need.kvm ? "kvm" : null].filter(Boolean);
	return `${need.desktop ? "desktop" : "run"}:${need.os ?? "any"}${extras.length ? `+${extras.join("+")}` : ""}`;
}

/** The need in words: "Windows desktop with a real screen and a GPU". */
export function needLabel(need: Need): string {
	// An OS name keeps its own case (macOS); otherwise the first word is capitalised.
	const base = need.os ? `${OS_LABEL[need.os]} ${need.desktop ? "desktop" : "machine"}` : need.desktop ? "Desktop" : "Machine";
	const extras = [need.realScreen ? "a real screen" : null, need.gpu ? "a GPU" : null, need.kvm ? "KVM" : null].filter((x): x is string => !!x);
	if (!extras.length) return base;
	const list = extras.length > 1 ? `${extras.slice(0, -1).join(", ")} and ${extras.at(-1)}` : extras[0];
	return `${base} with ${list}`;
}

/**
 * Whether a runner, as it reports itself, meets a need, and what it lacks. A Docker-mode runner gives every box a
 * virtual display (`yard-display`), so it meets a Linux desktop; a real screen needs a direct-mode runner with a
 * signed-in session.
 */
export function runnerMeets(caps: NeedCapabilities, need: Need): { ok: boolean; missing: string[] } {
	const missing: string[] = [];
	const os = runnerOs(caps);
	if (need.os && os !== need.os) missing.push(`runs ${os ? OS_LABEL[os] : caps.os}, not ${OS_LABEL[need.os]}`);
	if (need.realScreen) {
		if (caps.driver !== "process" || !caps.display) missing.push("no signed-in screen");
	} else if (need.desktop && caps.driver !== "docker" && !caps.display) {
		missing.push("no display");
	}
	if (need.gpu && caps.gpu.length === 0) missing.push("no GPU");
	if (need.kvm && !caps.kvm) missing.push("no KVM");
	return { ok: missing.length === 0, missing };
}

/**
 * How a direct-mode runner's owner fixes what `runnerMeets` found missing, when detection may have missed it: a runner
 * from before 0.57.0 never reported a GPU in direct mode, nor a desktop session when started by its Windows logon task.
 * Null when there is nothing the owner can set (Docker mode, the wrong OS, KVM).
 */
export function runnerMissingFix(caps: Pick<NeedCapabilities, "driver">, missing: string[]): string | null {
	if (caps.driver !== "process") return null;
	const display = missing.includes("no display") || missing.includes("no signed-in screen");
	const gpu = missing.includes("no GPU");
	if (!display && !gpu) return null;
	const set = [display ? "`yard runner config set display on`" : null, gpu ? '`yard runner config set gpu "<GPU name>"`' : null].filter(Boolean).join(" and ");
	return `If the machine has it, its owner updates the runner (yard update) so it detects it, or runs ${set} on it${display ? "; the runner must run in their signed-in session (yard runner up), not as a service" : ""}`;
}

/** Where a runner stands for a need, as the picker shows it. */
export const RunnerNeedState = z.enum(["confirmed", "reported", "not-allowed", "missing"]);
export type RunnerNeedState = z.infer<typeof RunnerNeedState>;

/**
 * `confirmed`: a probe or run with this need passed there and it still matches; `reported`: its capabilities match;
 * `not-allowed`: it matches but the workspace does not allow it yet (Connect allows it); `missing`: it does not match.
 */
export function runnerNeedState(input: { meets: { ok: boolean }; allowed: boolean; confirmed: boolean }): RunnerNeedState {
	if (!input.meets.ok) return "missing";
	if (!input.allowed) return "not-allowed";
	return input.confirmed ? "confirmed" : "reported";
}

/** How long a remote run may take, in minutes. */
export const REMOTE_RUN_DEFAULT_MINUTES = 30;
export const REMOTE_RUN_MAX_MINUTES = 120;
/** The most a run's output (`$YARD_OUT`, packed) may weigh. */
export const REMOTE_OUTPUT_MAX_BYTES = 200 * 1024 * 1024;
/** Runs at once per project. */
export const REMOTE_RUNS_PER_PROJECT = 2;

export const RemoteRunState = z.enum(["queued", "running", "passed", "failed", "cancelled", "error"]);
export type RemoteRunState = z.infer<typeof RemoteRunState>;
export const isRemoteRunDone = (state: RemoteRunState): boolean => state !== "queued" && state !== "running";

/**
 * What the person deciding on a remote run may answer (docs/runner.md → Remote runs, "Asking first"): run it this
 * once, let this project's runs on that computer go without asking, let every project of the workspace do so there
 * (what "allowed once per computer" used to mean), or refuse it.
 */
export const RemoteRunChoice = z.enum(["once", "project", "computer", "deny"]);
export type RemoteRunChoice = z.infer<typeof RemoteRunChoice>;
export const REMOTE_RUN_CHOICE_LABEL: Record<RemoteRunChoice, string> = { once: "Run once", project: "Always for this project", computer: "Always on this computer", deny: "Deny" };
/** How long a run waits for its answer before it is cancelled. */
export const REMOTE_APPROVAL_MINUTES = 30;
/** A preview lists at most this many of the files sent (the count and size cover them all). */
export const REMOTE_PREVIEW_FILES = 200;

/** A run as the permission prompt shows it before anything reaches the other computer. */
export const RemoteRunPreview = z.object({
	runId: z.string(),
	computer: z.object({ id: z.string(), name: z.string() }),
	project: z.object({ id: z.string(), title: z.string() }),
	workspace: z.object({ id: z.string(), name: z.string() }),
	requestedBy: z.object({ id: z.string().nullable(), name: z.string() }).nullable(),
	/** The command(s) it runs, one per line as written; empty for a probe. */
	commands: z.array(z.string().max(4096)).max(50),
	probe: z.boolean(),
	/** The files sent: every worktree of the project as it is now, uncommitted changes included. */
	files: z.object({
		count: z.number().int().min(0),
		bytes: z.number().int().min(0),
		/** The first `REMOTE_PREVIEW_FILES`, as `<repo>/<path>`. */
		list: z.array(z.object({ path: z.string().max(1100), size: z.number().int().min(0) })).max(REMOTE_PREVIEW_FILES),
		truncated: z.boolean(),
		repos: z.array(z.object({ repo: z.string(), sha: z.string(), count: z.number().int().min(0), bytes: z.number().int().min(0) })).max(20),
	}),
	/** What comes back, in words, and the most it may weigh. */
	returns: z.string().max(400),
	maxOutputBytes: z.number().int().positive(),
	timeoutMinutes: z.number().int().positive(),
	/** Unanswered by then: the run is cancelled. */
	expiresAt: z.string(),
	/**
	 * Set when this asks for a live agent session (`yard agent call --computer`) rather than a command: the agent that
	 * works on the computer, its model, the task it is given and the child chat it works in. `commands` is then empty.
	 */
	session: z.object({ chatId: z.string(), agentId: z.string(), agent: z.string().max(200), model: z.string().max(200).nullable(), task: z.string().max(4000) }).optional(),
});
export type RemoteRunPreview = z.infer<typeof RemoteRunPreview>;

/**
 * Where a run stands with its permission: `waiting` for an answer; `approved` by a person (`choice`, `by`); `standing`:
 * an earlier "Always" covered it; `denied`; `expired` unanswered. Null on runs from before the prompt.
 */
export const RemoteRunApproval = z.object({
	state: z.enum(["waiting", "approved", "standing", "denied", "expired"]),
	choice: RemoteRunChoice.nullable(),
	by: z.string().nullable(),
	/** Where it was answered: the web app, its Inbox, the desktop app on that computer, or an earlier standing answer. */
	via: z.enum(["web", "inbox", "desktop", "standing"]).nullable(),
	at: z.string().nullable(),
	/** Who may answer (the computer's owner and whoever allowed it in the workspace), by user id. */
	approvers: z.array(z.string()).max(20),
	preview: RemoteRunPreview,
});
export type RemoteRunApproval = z.infer<typeof RemoteRunApproval>;
