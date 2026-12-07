/**
 * The guided setup (`yard runner up`) as numbered steps, each marked done or failed, and how a service that did not
 * come online is explained. Pure, so it can be tested; cli.ts does the work and prints these lines.
 */

import { runnerError, runnerErrorLine, type RunnerErrorCode, type RunnerErrorReport } from "@yard/shared";

export const SETUP_STEPS = ["Data directory", "Token", "Mode", "Docker", "Box image", "Service", "Online"] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

/**
 * `--json`: the setup as one JSON object per line on stdout, for the desktop app. The same lines a person reads are
 * made from these events, so the two never say different things; every question becomes a flag and is never asked.
 */
export type SetupEvent =
	| { type: "step"; step: SetupStep; n: number; mark: StepMark; detail: string }
	| { type: "detail"; text: string }
	| { type: "progress"; step: SetupStep; done: number; total: number | null; unit: string }
	| { type: "next"; text: string; error: RunnerErrorReport | null }
	| { type: "done"; ok: boolean; exitCode: number }
	/** `yard runner check`: one per check (`deps/check.ts`). */
	| { type: "check"; result: import("./deps/check.ts").CheckResult }
	/** `yard runner connect`: the code and link to confirm in the browser, then who the machine now runs for. */
	| { type: "connect"; code: string; verifyUrl: string; expiresAt: string }
	| { type: "connected"; runners: { name: string; scope: "personal" | "org"; orgName: string | null }[] }
	/** `yard runner install`: each step of the plan as it starts and ends. */
	| { type: "install"; dep: string; label: string; state: "running" | "done" | "failed"; error: RunnerErrorReport | null };

let sink: ((event: SetupEvent) => void) | null = null;

/** Sends every setup event to `write` (null: back to plain lines only). */
export function setSetupSink(write: ((event: SetupEvent) => void) | null): void {
	sink = write;
}

export const emitSetup = (event: SetupEvent) => sink?.(event);

/**
 * How far building or pulling the box image is, from one line of docker's output: a build's `#7 [3/12] RUN …` step,
 * or a pull's `Downloading  12.5MB/48.1MB`. Null for any other line.
 */
export function imageProgress(line: string): { done: number; total: number | null; unit: string } | null {
	const step = line.match(/\[\s*(?:[\w-]+\s+)?(\d+)\/(\d+)\]/);
	if (step) return { done: Number(step[1]), total: Number(step[2]), unit: "steps" };
	const bytes = line.match(/(?:Downloading|Extracting)\s+\[?[=>\s]*\]?\s*([\d.]+)\s*([kMG]?B)\s*\/\s*([\d.]+)\s*([kMG]?B)/);
	if (!bytes) return null;
	const mb = (n: string, u: string) => Number(n) * ({ B: 1 / 1e6, kB: 1 / 1e3, MB: 1, GB: 1e3 } as Record<string, number>)[u]!;
	return { done: Math.round(mb(bytes[1]!, bytes[2]!)), total: Math.round(mb(bytes[3]!, bytes[4]!)), unit: "MB" };
}

/** The catalog error a failed step means when nothing more precise is known (Docker passes its own). */
export function stepErrorCode(step: SetupStep): RunnerErrorCode | null {
	switch (step) {
		case "Data directory":
			return "YRD-DATADIR-001";
		case "Token":
			return "YRD-TOKEN-001";
		case "Box image":
			return "YRD-IMAGE-001";
		case "Service":
			return "YRD-SERVICE-001";
		case "Online":
			return "YRD-ONLINE-001";
		default:
			return null;
	}
}

const WIDTH = Math.max(...SETUP_STEPS.map((s) => s.length)) + 1;

export type StepMark = "done" | "failed" | "skipped" | "waiting";
const MARKS: Record<StepMark, string> = { done: "✓", failed: "✗", skipped: "-", waiting: "…" };

/** `  4. Docker         ✓ docker 29.8.2 (installed just now)` */
export function stepLine(step: SetupStep, mark: StepMark, detail: string): string {
	const n = SETUP_STEPS.indexOf(step) + 1;
	sink?.({ type: "step", step, n, mark, detail });
	return `  ${n}. ${step.padEnd(WIDTH)}${MARKS[mark]} ${detail}`;
}

/** A line under a step (box image build output, service log lines), indented past the step's label. */
export const detailLine = (line: string) => {
	sink?.({ type: "detail", text: line });
	return `       ${line}`;
};

/**
 * The last line of every failed run: the one thing to do next, and when the failure is in the error catalog its code
 * and guide (`Next: start Docker Desktop, then run "yard runner up" (Error YRD-DOCKER-002 · guide: https://…)`).
 */
export const nextLine = (what: string, code: RunnerErrorCode | null = null) => {
	sink?.({ type: "next", text: what, error: code ? runnerError(code) : null });
	return `Next: ${what}${code ? ` (${runnerErrorLine(code)})` : ""}`;
};

/**
 * Every question of the setup in one style: what is asked, then what Enter does.
 * `Data directory  ~/.yard  (Enter to keep, or type a path): `, `Run as a background service? (Enter for yes, n for no): `
 */
export function prompt(question: string, enter: string): string {
	return `${question}${question.endsWith("?") ? " " : "  "}(${enter}): `;
}

/** A yes/no question where Enter is yes. */
export const yesNoPrompt = (question: string) => prompt(question, "Enter for yes, n for no");

/** A path for a person: `~/…` under the home directory. */
export function tildePath(path: string, home: string): string {
	if (!home || home === "/") return path;
	const h = home.replace(/\/+$/, "");
	return path === h ? "~" : path.startsWith(`${h}/`) ? `~${path.slice(h.length)}` : path;
}

/** The setup's one header line: what runs, which build from where, as whom. `Setting up Yard on this computer · yard 0.12.2 (~/.yard/bin/yard) · alex@box` */
export function headerLine(input: { version: string; exe: string | null; user: string; host: string; home: string }): string {
	const exe = input.exe ? ` (${tildePath(input.exe, input.home)})` : "";
	return `Setting up Yard on this computer · yard ${input.version}${exe} · ${input.user}@${input.host}`;
}

/** What the setup knows about this session before it asks anything. */
export interface PreflightInput {
	user: string;
	home: string;
	/** The working directory the setup started in, and whether this account may enter it (a plain `su <user>` from `/root` may not; the setup then works in the home directory). */
	cwd: string;
	cwdEnterable: boolean;
	/** The account is listed in the `docker` group in /etc/group, and this process has that group. Null: no docker group. */
	dockerGroup: { listed: boolean; active: boolean } | null;
	/** Docker mode (the docker group matters only then). */
	docker: boolean;
	/** A Linux user service is wanted, and no systemd user session could be found or started. Null: not needed. */
	userSession: { ok: boolean; service: boolean } | null;
}

/** Short blocks printed before the token is asked for, each a headline and its indented lines. */
export type PreflightNotes = string[][];

/** The docker group was given after this shell started: the same words for the pre-flight and the Docker step. */
export const groupNotActiveLines = (user: string) => [`${user} is in the docker group, but this shell started before that. Open a new login:`, `  su - ${user}   (or a new SSH session, or: newgrp docker)`];

/** No systemd user session (a shell from `su`): what to run as root, for the pre-flight and the Service step. */
export const noUserSessionLines = (user: string) => [`As root:  loginctl enable-linger ${user}`, `Then:     yard runner up   (or log in over SSH / machinectl shell ${user}@)`];

/** The warnings shown before any question, from what would otherwise fail later. Pure; cli.ts gathers the input. */
export function preflight(input: PreflightInput): PreflightNotes {
	const notes: string[][] = [];
	if (!input.cwdEnterable) {
		notes.push([`${input.user} cannot enter ${input.cwd}: working in ${tildePath(input.home, input.home)} instead.`, `  (a shell from "su ${input.user}" keeps root's directory; "su - ${input.user}" starts in the home directory)`]);
	}
	if (input.docker && input.dockerGroup?.listed && !input.dockerGroup.active) notes.push(groupNotActiveLines(input.user));
	if (input.userSession && !input.userSession.ok) {
		if (input.userSession.service) notes.push([`No systemd user session for ${input.user} (this shell came from su): the background service cannot be installed yet.`, ...noUserSessionLines(input.user).map((l) => `  ${l}`)]);
		else notes.push([`(No systemd user session for ${input.user}: fine with --no-service; a background service would need "loginctl enable-linger ${input.user}" as root.)`]);
	}
	return notes;
}

/** What is already saved for a data directory when `yard runner up` runs again. */
export interface SavedSetup {
	/** A token is saved (or set in the environment). */
	token: boolean;
	mode: "docker" | "direct" | null;
	/** A service is installed for this data directory. */
	service: boolean;
}

/**
 * The questions a resumed setup does not ask again: their answers are taken from what was saved. Docker, the box
 * image and the online check are always run again; each one is quick when it is already done.
 */
export function resumeSkips(saved: SavedSetup): SetupStep[] {
	const skip: SetupStep[] = [];
	// A data directory with a runner in it was chosen before.
	if (saved.token) skip.push("Data directory", "Token");
	if (saved.mode) skip.push("Mode");
	if (saved.service) skip.push("Service");
	return skip;
}

/** Why a service did not come online, in plain words, and what to run about it. */
export interface Failure {
	cause: string;
	fix: string;
	/** The catalog error it is, when one fits (`packages/shared/src/runner-errors.ts`). */
	code?: RunnerErrorCode;
}

/** The last line of the log that says what went wrong: an error-level JSON line, or any line that reads like an error. */
export function lastErrorLine(lines: string[]): string | null {
	for (let i = lines.length - 1; i >= 0; i--) {
		const line = lines[i]!.trim();
		if (!line) continue;
		try {
			const parsed = JSON.parse(line) as { level?: string; tag?: string; note?: string; error?: string; reason?: string };
			if (parsed.level === "error") return [parsed.tag, parsed.error ?? parsed.reason ?? parsed.note].filter(Boolean).join(": ");
			continue;
		} catch {
			// Not a log line of the runner: plain text, e.g. from systemd or a crash.
		}
		if (/error|fail|refus|denied|cannot|not enrolled/i.test(line)) return line;
	}
	return null;
}

/**
 * Picks the cause of a failed start from the service's exit code and its log. `dataDirFlag` is ` --data-dir <dir>`
 * when the runner is not in the default data directory, so the commands printed address this runner.
 */
export function failureCause(input: { exitCode: number | null; logs: string[]; timedOut: boolean; waitSeconds: number; dataDirFlag?: string }): Failure {
	const text = input.logs.join("\n");
	const d = input.dataDirFlag ?? "";
	if (/rejected this runner's token|token_rejected|token was refused/i.test(text))
		return { cause: "the API refused this computer's token (it was deleted, or replaced in Yard → Computers)", fix: `create a new token in Yard → Computers, then: yard runner config set token <token>${d}`, code: "YRD-TOKEN-001" };
	if (/not enrolled/i.test(text)) return { cause: "this computer is not enrolled: no token is saved for it", fix: `yard runner up --token <token>${d}`, code: "YRD-TOKEN-001" };
	if (/belongs to (runner|computer)|data_dir_owned_by_other_runner/i.test(text))
		return { cause: "its data directory belongs to another computer", fix: `give this computer its own data directory (yard runner up --data-dir <path>), or, if that computer is gone for good: yard runner adopt-data-dir --yes${d}`, code: "YRD-DATADIR-001" };
	if (/an admin refused this machine|link_pending_approval/i.test(text))
		return { cause: "this computer was registered from another machine: an admin has to approve this one in Yard → Computers", fix: `approve it in Yard → Computers, then: yard runner service status${d}` };
	if (/too old for the API|versionMismatch|protocol/i.test(text)) return { cause: "this computer is too old for the API", fix: "yard update" };
	if (input.exitCode === 78) return { cause: "the token was refused, or this computer is not enrolled (exit code 78)", fix: `yard runner up --token <token>${d}`, code: "YRD-TOKEN-001" };
	const last = lastErrorLine(input.logs);
	if (input.timedOut)
		return {
			cause: `it did not connect within ${input.waitSeconds} s${last ? ` (last error: ${last})` : ""}`,
			fix: `check that this machine can reach the API, then: yard runner service logs -f${d}   (it keeps trying in the background)`,
			code: "YRD-ONLINE-001",
		};
	return {
		cause: `the computer stopped${input.exitCode !== null ? ` with exit code ${input.exitCode}` : ""}${last ? `: ${last}` : ""}`,
		fix: `yard runner service logs -n 100${d}, fix what it says, then: yard runner up${d}`,
		code: "YRD-SERVICE-001",
	};
}

/**
 * Commands to run one after the other, as the shell of this machine takes them: `a && b` in sh, `a; b` in PowerShell,
 * whose version 5 (the one Windows ships) does not know `&&`.
 */
export function commandChain(commands: string[], platform: NodeJS.Platform = process.platform): string {
	return commands.join(platform === "win32" ? "; " : " && ");
}
