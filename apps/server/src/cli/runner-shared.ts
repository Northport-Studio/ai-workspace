/** What the `yard server …` commands share: how they print, ask and wait, and the little state `main` sets for them. */
import { accessSync, closeSync, constants, openSync, readSync } from "node:fs";
import { userInfo } from "node:os";
import { join, resolve } from "node:path";
import { type RunnerErrorCode, timeAgo } from "@yard/shared";
import { compiled } from "../compiled.ts";
import { defaultDataDir } from "../config.ts";
import { hostCwd, resolveProgram, spawnError } from "../exec.ts";
import { detailLine, emitSetup, nextLine, type SetupStep, setSetupSink, stepErrorCode, stepLine } from "../setup-steps.ts";
import { has } from "./util.ts";

/** What a service should run to get this same program. */
export const selfArgv = () => [...(compiled ? [process.execPath] : [process.execPath, join(import.meta.dir, "..", "cli.ts")]), "server"];

/** State a command run sets as it goes. */
export const cliState = {
	/** `--json` on `up`, `setup`, `check` and `install`: stdout carries only JSON lines (`SetupEvent`); people's text goes to stderr. */
	structured: false,
	/** `--data-dir` named the data directory (main() moves it into RUNNER_DATA_DIR). */
	dataDirGiven: false,
	/** What runs the setup again: `yard server up`, with `--data-dir` for a runner outside the default data directory. */
	upCommand: "yard server up",
	/** The working directory the setup started in, when this account could not enter it (the setup then moved out of it). */
	startCwd: null as string | null,
};

export const jsonMode = () => cliState.structured;

/** Turns on JSON lines for a setup command that was given `--json`. */
export function startJson(): void {
	if (!has("json")) return;
	cliState.structured = true;
	setSetupSink((event) => process.stdout.write(`${JSON.stringify(event)}\n`));
}

/** The last JSON line of a setup command: how it ended. */
export function jsonDone(exitCode: number): number {
	if (cliState.structured) emitSetup({ type: "done", ok: exitCode === 0, exitCode });
	return exitCode;
}
export const say = (line: string) => (jsonMode() ? console.error(line) : console.log(line));
export const fail = (line: string) => console.error(line);
/** `--verbose`: also what host commands said when the setup has its own words for it. */
export const verbose = () => has("verbose");
/** Started by the install script, which has said where yard is and what else is on PATH already. */
export const fromInstaller = () => process.env.YARD_INSTALLER === "1";

/** ` --data-dir <dir>` for commands printed for a runner outside the default data directory, so they address that runner. */
export const dataDirFlag = (dataDir: string) => (resolve(dataDir) === resolve(defaultDataDir()) ? "" : ` --data-dir ${dataDir}`);

/** Whether the person can be asked: a terminal on stdin, or one behind `curl … | sh`. */
export function hasTerminal(): boolean {
	if (process.stdin.isTTY) return true;
	if (process.platform === "win32") return false;
	try {
		closeSync(openSync("/dev/tty", "r"));
		return true;
	} catch {
		return false;
	}
}

/** Runs a command with its output shown, indented, as it comes (installing Docker, starting it). */
export async function streamCommand(argv: string[], onLine: (line: string) => void): Promise<number> {
	let proc: ReturnType<typeof Bun.spawn>;
	const path = resolveProgram(argv[0] ?? "");
	if (!path) {
		onLine(`${argv[0]} not found in $PATH`);
		return 127;
	}
	const cwd = hostCwd();
	try {
		proc = Bun.spawn([path, ...argv.slice(1)], { cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe" });
	} catch (err) {
		onLine(spawnError(err, path, cwd));
		return 126;
	}
	const pump = async (stream: ReadableStream<Uint8Array>) => {
		const decoder = new TextDecoder();
		let rest = "";
		for await (const chunk of stream) {
			const lines = (rest + decoder.decode(chunk, { stream: true })).split(/\r?\n/);
			rest = lines.pop() ?? "";
			for (const line of lines) if (line.trim()) onLine(line.trimEnd());
		}
		if (rest.trim()) onLine(rest.trimEnd());
	};
	await Promise.all([pump(proc.stdout as ReadableStream<Uint8Array>), pump(proc.stderr as ReadableStream<Uint8Array>)]);
	return proc.exited;
}

/** One line typed by the person at the terminal, or null when there is no terminal to ask (a service, CI, a pipe with no tty). */
export function ask(question: string): string | null {
	// The desktop app asks its own questions and passes the answers as flags.
	if (jsonMode()) return null;
	let fd: number | null = null;
	let own = false;
	try {
		if (process.stdin.isTTY) fd = 0;
		else if (process.platform !== "win32") {
			// `curl … | sh` leaves stdin on the pipe; the terminal itself is still there.
			fd = openSync("/dev/tty", "r");
			own = true;
		}
	} catch {
		fd = null;
	}
	if (fd === null) return null;
	process.stdout.write(question);
	const bytes: number[] = [];
	const one = new Uint8Array(1);
	try {
		for (;;) {
			const n = readSync(fd, one, 0, 1, null);
			if (n === 0 || one[0] === 10) break;
			if (one[0] !== 13) bytes.push(one[0]!);
		}
	} catch {
		return null;
	} finally {
		if (own) closeSync(fd);
	}
	return Buffer.from(bytes).toString("utf8").trim();
}

/** `ask`, with what is typed not shown (a token). */
export function askSecret(question: string): string | null {
	if (process.platform === "win32") return ask(question);
	const stty = (setting: string) => Bun.spawnSync(["sh", "-c", `stty ${setting} < /dev/tty`], { stdout: "ignore", stderr: "ignore" }).exitCode === 0;
	const hidden = stty("-echo");
	try {
		return ask(question);
	} finally {
		if (hidden) {
			stty("echo");
			process.stdout.write("\n");
		}
	}
}

/** A failed step: its line, what to do under it, and the one `Next:` line every failed run ends with. */
export function failStep(step: SetupStep, headline: string, details: string[], next: string, code: RunnerErrorCode | null = stepErrorCode(step)): void {
	fail(stepLine(step, "failed", headline));
	for (const line of details) fail(detailLine(line));
	fail(nextLine(next, code));
}

/** The account the runner runs as, by name: `$USER`, which a shell from `su` may not have, else the password database's. */
export function accountName(): string {
	if (process.env.USER) return process.env.USER;
	try {
		return userInfo().username;
	} catch {
		return "this account";
	}
}

/** This account may enter `dir`. */
export function enterable(dir: string): boolean {
	try {
		accessSync(dir, constants.R_OK | constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

export const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Polls `check` until it holds or `ms` pass; whether it held. */
export async function waitFor(check: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
	const until = Date.now() + ms;
	for (;;) {
		if (await check()) return true;
		if (Date.now() > until) return false;
		await pause(250);
	}
}

/** `2026-10-03T10:00:00.000Z (5 min ago)`, for times the runner wrote itself. */
export function when(iso: string | null | undefined): string {
	if (!iso) return "";
	const t = Date.parse(iso);
	if (!Number.isFinite(t)) return iso;
	return `${new Date(t).toISOString().replace(/\.\d+Z$/, "Z")} (${timeAgo(t, { round: Math.round, units: "spaced", recent: null })})`;
}
