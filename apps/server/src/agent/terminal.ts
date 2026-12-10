import { runInBox } from "../box/driver.ts";
import { log } from "../log.ts";
import { type Listener, type Pty, PtySession } from "../pty/session.ts";
import { newParseState } from "./adapter.ts";
import { ScreenReply } from "./screen.ts";
import type { SessionContext } from "./turn.ts";

/** With nobody attached and nothing new in the transcript for this long, a terminal session is ended. */
export const AGENT_TERMINAL_IDLE_MS = 10 * 60_000;

/** Between a pasted message and the Enter that sends it: a TUI that sees both in one read may take the Enter as part of the paste. */
const SUBMIT_DELAY_MS = 300;

/**
 * A CLI counts as up once its output has been quiet this long after it first printed something: before that its TUI
 * has not put the terminal in raw mode, and a paste would be echoed and cut at the line discipline's 4 KB.
 */
const SETTLE_MS = 700;
/** Messages typed before the CLI is up wait at most this long for it. */
const SETTLE_MAX_MS = 15_000;
/** After a viewer attaches, its TUI is asked to repaint (a size change) once what was replayed has landed. */
const REPAINT_DELAY_MS = 400;

/**
 * Follows a session's transcript inside the box, so the runner never opens a file the box owns. Files that exist when
 * it starts are followed from their end (a resumed session appends to its own file); files that appear later (a new
 * session, Claude's `/clear`) from their start. Each complete line comes out as `{"s": <file name>, "l": <line>}`.
 * Prints `ready` once the files that exist were measured, so the CLI is started only then.
 */
const FOLLOW = `
import glob, json, os, sys, time
root, pattern = sys.argv[1], sys.argv[2]
def files():
    return glob.glob(os.path.join(root, pattern))
pos = {}
for f in files():
    try: pos[f] = os.path.getsize(f)
    except OSError: pass
rest = {}
print("ready", flush=True)
while True:
    for f in sorted(files(), key=lambda p: os.path.getmtime(p) if os.path.exists(p) else 0):
        try: size = os.path.getsize(f)
        except OSError: continue
        at = pos.get(f, 0)
        if size < at: at = 0
        if size == at:
            pos[f] = at
            continue
        with open(f, "rb") as h:
            h.seek(at)
            data = h.read(size - at)
        pos[f] = at + len(data)
        lines = (rest.get(f, b"") + data).split(b"\\n")
        rest[f] = lines.pop()
        name = os.path.basename(f)
        for line in lines:
            if line.strip():
                sys.stdout.write(json.dumps({"s": name, "l": line.decode("utf-8", "replace")}) + "\\n")
        sys.stdout.flush()
    time.sleep(0.2)
`;

/** A message typed into the CLI as one bracketed paste, so text of several lines is one message. */
export const pasted = (text: string): string => `\x1b[200~${text.replace(/\r\n?/g, "\n").replace(/\x1b\[20[01]~/g, "")}\x1b[201~`;

/** Prompt text compared the way it comes back in a transcript: whitespace does not count. */
const norm = (text: string) => text.replace(/\s+/g, " ").trim();

/** How much of a long prompt has to come back the same: a CLI may shorten what it records of a long paste. */
const PREFIX = 300;

/** A prompt the transcript shows is one Yard typed in (compared with `norm`). */
export const sameTyped = (typed: string, seen: string): boolean => typed === seen || (typed.length > PREFIX && seen.length >= PREFIX && typed.slice(0, PREFIX) === seen.slice(0, PREFIX));

/**
 * One agent's interactive CLI on a PTY in its box, for a person to take over in a terminal while the chat follows
 * it: what is typed in either place reaches the CLI, and what the CLI records in its transcript comes back as chat
 * events. It is a `Pty` for the registry, so any terminal view attaches to it like to a shell; it outlives its
 * viewers, and ends once nobody watches and the agent has been idle for `AGENT_TERMINAL_IDLE_MS`.
 */
export class AgentTerminal implements Pty {
	private session: PtySession | null = null;
	private readonly viewers = new Set<Listener>();
	private detachSelf: (() => void) | null = null;
	private reaper: ReturnType<typeof setTimeout> | null = null;
	private lastActivity = Date.now();
	/** Messages Yard typed in that the transcript has not shown yet: they are the chat's already, not the person's. */
	private readonly typed: string[] = [];
	/** Messages that came before the CLI was up: typed in once it is (`settle`). */
	private readonly waiting: string[] = [];
	/** The CLI is up and takes what is typed. */
	private up = false;
	/** When the CLI last printed something (for `settle`). */
	private lastOutput = 0;
	/** The terminal's size as it was last set. */
	private size = { cols: 120, rows: 32 };
	private repaintTimer: ReturnType<typeof setTimeout> | null = null;
	/** The reply as the TUI writes it, read from its screen, when the adapter can (`screenReply`). */
	private screen: ScreenReply | null = null;
	exited = false;
	exitCode: number | null = null;
	onExit?: () => void;

	constructor(
		readonly id: string,
		private readonly idleMs = AGENT_TERMINAL_IDLE_MS,
	) {}

	/**
	 * Runs the CLI until it exits, as a session body (`TurnRunner.runSession`): writes its first-run settings, starts
	 * following the transcript, then the TUI. `register` puts this terminal in the registry once the CLI runs.
	 */
	async run(ctx: SessionContext, size: { cols: number; rows: number }, register: (terminal: AgentTerminal) => void): Promise<number> {
		const { spec, cwd, setup, adapter, emit, driver } = ctx;
		const boxCwd = driver.boxPath(spec, cwd);
		const credsDir = setup.request.credsDir;
		if (!adapter.interactiveArgv || !adapter.transcript || !adapter.transcriptFiles) throw new Error("This agent has no terminal sessions.");
		if (!credsDir || !setup.sessionsDir) throw new Error("A terminal session needs the agent's account and the chat it belongs to.");
		if (adapter.firstRun) {
			const res = await runInBox(driver, spec, [...adapter.firstRun, credsDir, boxCwd], { timeoutMs: 15_000 });
			if (res.code !== 0) log.warn("agent_terminal_first_run_failed", { turn: setup.request.resume ?? null, stderr: res.stderr.trim().slice(0, 200) });
		}

		// The transcript, followed from inside the box before the CLI can write to it.
		const follower = driver.exec(spec, ["python3", "-c", FOLLOW, setup.sessionsDir, adapter.transcriptFiles.glob], { env: { PYTHONUNBUFFERED: "1" } });
		const state = newParseState();
		// The transcript has only finished blocks: the screen gives the text before them.
		const screen = adapter.screenReply ? new ScreenReply(size, adapter.screenReply, (text) => emit({ type: "text.delta", text })) : null;
		this.screen = screen;
		let current = setup.request.resume ?? null;
		let ready: () => void = () => {};
		const isReady = new Promise<void>((resolve) => (ready = resolve));
		const onLine = (raw: string) => {
			if (raw === "ready") return ready();
			let entry: { s?: unknown; l?: unknown };
			try {
				entry = JSON.parse(raw);
			} catch {
				return;
			}
			if (typeof entry.s !== "string" || typeof entry.l !== "string") return;
			this.lastActivity = Date.now();
			this.armReaper();
			const id = entry.s.match(adapter.transcriptFiles!.id)?.[1] ?? null;
			// A session of its own (a fresh one, or Claude's `/clear`): the chat carries that one on from now.
			if (id && id !== current) {
				current = id;
				emit({ type: "session", id });
			}
			for (const event of adapter.transcript!(entry.l, state)) {
				if (event.type === "session") {
					if (event.id === current) continue;
					current = event.id;
				}
				// The CLI answers from its prompt to the end of its turn; a block the transcript has is not streamed again.
				if (event.type === "turn_end") screen?.disarm();
				if (event.type === "message" && !event.parent) screen?.close(event.text);
				if (event.type === "terminal_input") {
					screen?.arm();
					const seen = norm(event.text);
					const i = this.typed.findIndex((typed) => sameTyped(typed, seen));
					if (i !== -1) {
						this.typed.splice(i, 1);
						continue;
					}
				}
				emit(event);
			}
		};
		const reading = (async () => {
			const reader = follower.stdout.getReader();
			const decoder = new TextDecoder();
			let buffer = "";
			for (;;) {
				const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
				if (done) break;
				buffer += decoder.decode(value, { stream: true });
				let nl: number;
				while ((nl = buffer.indexOf("\n")) !== -1) {
					onLine(buffer.slice(0, nl));
					buffer = buffer.slice(nl + 1);
				}
			}
			ready();
		})();
		void follower.stderr.getReader().read().catch(() => {});
		await Promise.race([isReady, new Promise((r) => setTimeout(r, 10_000))]);

		const session = new PtySession(this.id, driver, spec, cwd, undefined, setup.env);
		this.session = session;
		const exited = new Promise<number>((resolve) => {
			session.onExit = () => resolve(session.exitCode ?? 1);
		});
		this.size = { cols: size.cols, rows: size.rows };
		session.start(size.cols, size.rows, adapter.interactiveArgv(setup.request));
		// Its own listener keeps the shell reaper away: this terminal decides when nobody needs it (`armReaper`).
		this.detachSelf = session.attach((chunk) => {
			if (chunk.type === "output") {
				this.lastOutput = Date.now();
				void screen?.write(Buffer.from(chunk.data, "base64"));
			}
			for (const viewer of this.viewers) viewer(chunk);
		});
		ctx.onKill(() => this.kill());
		register(this);
		this.armReaper();
		void this.settle(Date.now());
		const code = await exited;
		log.info("agent_terminal_exited", { id: this.id, code });
		this.exited = true;
		this.exitCode = code;
		if (this.reaper) clearTimeout(this.reaper);
		if (this.repaintTimer) clearTimeout(this.repaintTimer);
		// What the CLI wrote last is read before the follower goes.
		await new Promise((r) => setTimeout(r, 600));
		follower.kill();
		await Promise.race([reading, new Promise((r) => setTimeout(r, 2_000))]);
		this.detachSelf?.();
		screen?.dispose();
		this.onExit?.();
		return code;
	}

	attach(listener: Listener): () => void {
		this.viewers.add(listener);
		if (this.reaper) clearTimeout(this.reaper);
		this.reaper = null;
		// Its recent output, then the live stream: the session replays to this terminal's own listener only once.
		const replay = this.session?.attach((chunk) => listener(chunk));
		replay?.();
		this.repaint();
		return () => {
			this.viewers.delete(listener);
			this.armReaper();
		};
	}

	write(data: string): void {
		this.lastActivity = Date.now();
		this.session?.write(data);
	}

	resize(cols: number, rows: number): void {
		this.size = { cols, rows };
		this.session?.resize(cols, rows);
		this.screen?.resize(cols, rows);
	}

	/**
	 * A chat message, typed into the CLI as if pasted and sent. A CLI that is still answering queues it; one that is
	 * not up yet gets it once it is.
	 */
	type(text: string): void {
		if (this.exited) return;
		this.lastActivity = Date.now();
		if (!this.up || !this.session) return void this.waiting.push(text);
		this.typed.push(norm(text));
		this.session.write(pasted(text));
		setTimeout(() => this.session?.write("\r"), SUBMIT_DELAY_MS);
	}

	/** Stop: the CLI is interrupted (Esc, in Claude Code and Codex alike) and the session goes on. */
	interrupt(): void {
		if (this.exited || !this.session) return;
		this.lastActivity = Date.now();
		this.session.write("\x1b");
	}

	/** Waits for the CLI to be up (`SETTLE_MS`), then types what waited for it. */
	private async settle(started: number): Promise<void> {
		while (!this.exited && Date.now() - started < SETTLE_MAX_MS && (this.lastOutput === 0 || Date.now() - this.lastOutput < SETTLE_MS)) await new Promise((r) => setTimeout(r, 100));
		if (this.exited) return;
		this.up = true;
		for (const text of this.waiting.splice(0)) this.type(text);
	}

	/**
	 * Has the TUI draw itself again for a viewer that just attached: the replayed bytes were drawn for another size
	 * and another screen. A size change (one row less, then back) is what makes Claude Code and Codex repaint.
	 */
	private repaint(): void {
		if (this.repaintTimer) clearTimeout(this.repaintTimer);
		this.repaintTimer = setTimeout(() => {
			const { cols, rows } = this.size;
			if (this.exited || !this.session || rows < 3) return;
			this.session.resize(cols, rows - 1);
			this.repaintTimer = setTimeout(() => {
				this.repaintTimer = null;
				if (!this.exited) this.session?.resize(this.size.cols, this.size.rows);
			}, REPAINT_DELAY_MS);
		}, REPAINT_DELAY_MS);
		this.repaintTimer.unref?.();
	}

	kill(): void {
		if (this.reaper) clearTimeout(this.reaper);
		if (this.repaintTimer) clearTimeout(this.repaintTimer);
		this.session?.kill();
	}

	/** Nobody watching and nothing new from the agent for `idleMs`: the session ends, and the chat carries it on later. */
	private armReaper(): void {
		if (this.reaper) clearTimeout(this.reaper);
		this.reaper = null;
		if (this.exited || this.viewers.size > 0) return;
		const wait = Math.max(1_000, this.lastActivity + this.idleMs - Date.now());
		this.reaper = setTimeout(() => {
			if (this.viewers.size > 0 || this.exited) return;
			if (Date.now() - this.lastActivity < this.idleMs) return this.armReaper();
			log.info("agent_terminal_idle", { id: this.id, note: "nobody attached and the agent idle: ending the session" });
			this.kill();
		}, wait);
		this.reaper.unref?.();
	}
}
