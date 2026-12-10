import type { HostExec } from "../exec.ts";
import { log } from "../log.ts";
import { containerName } from "./docker.ts";
import type { BoxSpec } from "./driver.ts";

/** What the runner reports when a box's container ends without the runner asking (`box.exited`). */
export interface BoxExited {
	workspaceId: string;
	container: string | null;
	at: string;
	/** The container's main process's exit code, as Docker gives it (137: SIGKILL). */
	exitCode: number | null;
	/** Docker's `State.OOMKilled`: the kernel ended the box for memory. Null when it could not be read. */
	oomKilled: boolean | null;
	turnId: string | null;
}

/** One line of `docker events --format '{{json .}}'`: the box a `die` event is about, with its exit code, or null. */
export function parseDieEvent(line: string): { boxId: string; exitCode: number | null; at: string } | null {
	try {
		const event = JSON.parse(line) as { Action?: string; status?: string; time?: number; Actor?: { Attributes?: Record<string, string> } };
		if ((event.Action ?? event.status) !== "die") return null;
		const boxId = event.Actor?.Attributes?.["yard.box"];
		if (!boxId) return null;
		const code = event.Actor?.Attributes?.exitCode;
		return { boxId, exitCode: code !== undefined && /^\d+$/.test(code) ? Number(code) : null, at: typeof event.time === "number" ? new Date(event.time * 1000).toISOString() : new Date().toISOString() };
	} catch {
		return null;
	}
}

export interface BoxExitWatcherDeps {
	exec: HostExec;
	specs(): BoxSpec[];
	/** Whether the runner stopped or removed this box itself a moment ago (`BoxManager.expectsEnd`). */
	expected(boxId: string): boolean;
	/** The box is down: the runner's view of it as running goes. */
	lost(boxId: string): void;
	turnIn(boxId: string): string | null;
	emit(event: BoxExited): void;
}

/**
 * Notices a box's container ending when the runner did not stop it: the host's OOM killer ending the box's init, the
 * Docker daemon restarting, someone running `docker stop` or `docker kill` on the machine. Everything in the box ended
 * with it, so each is reported once (`box.exited`), and the chat of the turn running there says so.
 */
export class BoxExitWatcher {
	private events: { kill(): void } | null = null;
	private stopped = true;

	constructor(private readonly deps: BoxExitWatcherDeps) {}

	start(): void {
		if (!this.stopped) return;
		this.stopped = false;
		this.listen();
	}

	stop(): void {
		this.stopped = true;
		this.events?.kill();
		this.events = null;
	}

	/** One line of the event stream (tests feed it directly). */
	async feed(line: string): Promise<BoxExited | null> {
		const die = parseDieEvent(line);
		if (!die) return null;
		const spec = this.deps.specs().find((s) => s.id === die.boxId);
		if (!spec) return null;
		if (this.deps.expected(die.boxId)) return null;
		this.deps.lost(die.boxId);
		const oom = await this.deps.exec(["docker", "inspect", "-f", "{{.State.OOMKilled}}", containerName(spec.id)], { timeoutMs: 5_000 }).catch(() => null);
		const event: BoxExited = {
			workspaceId: spec.workspaceId,
			container: spec.container,
			at: die.at,
			exitCode: die.exitCode,
			oomKilled: oom?.code === 0 ? oom.stdout.trim() === "true" : null,
			turnId: this.deps.turnIn(spec.id),
		};
		log.warn("box_exited", { boxId: spec.id, exitCode: event.exitCode, oomKilled: event.oomKilled, turnId: event.turnId });
		this.deps.emit(event);
		return event;
	}

	/** `docker events` for `die`, started again whenever it ends. */
	private listen(): void {
		if (this.stopped) return;
		const proc = Bun.spawn(["docker", "events", "--filter", "type=container", "--filter", "event=die", "--filter", "label=yard.box", "--format", "{{json .}}"], { stdout: "pipe", stderr: "ignore", stdin: "ignore" });
		this.events = { kill: () => proc.kill() };
		void (async () => {
			const decoder = new TextDecoder();
			let buffer = "";
			for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
				buffer += decoder.decode(chunk, { stream: true });
				let nl: number;
				while ((nl = buffer.indexOf("\n")) !== -1) {
					const line = buffer.slice(0, nl);
					buffer = buffer.slice(nl + 1);
					void this.feed(line).catch((err) => log.warn("box_exit_check_failed", { error: String(err) }));
				}
			}
			await proc.exited;
			if (this.stopped) return;
			const again = setTimeout(() => this.listen(), 5_000);
			again.unref?.();
		})();
	}
}
