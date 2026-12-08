import { hostLoad, type RunnerLoad } from "@yard/shared";
import type { BoxStats, HostStats } from "@yard/shared/protocol";
import type { HubPong, HubSocket, HubStatus } from "@yard/shared/realtime";
import { currentTime } from "#lib/workspace/clock.svelte.ts";

/** How often an open workspace pings. */
export const PING_EVERY_MS = 5_000;
/** The footer says how long ago the last reply was once it is older than this. */
export const STALE_AFTER_MS = 5_000;
/** No reply for this long: the connection is lagging and the canvas goes read-only until it recovers. */
export const LAG_AFTER_MS = 12_000;
/** The runner said nothing to the API for this long: the same. */
export const RUNNER_QUIET_MS = 20_000;

/** How many round trips are kept for the health card's sparkline: two minutes of pings. */
const TRIPS_KEPT = 24;

/** "8 s", "2 min": how long ago something was, for the footer. */
export function agoText(ms: number): string {
	const seconds = Math.floor(ms / 1000);
	return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min`;
}

/**
 * How the connection of one open workspace is doing: the browser ↔ API round trip, what the API says about the
 * workspace's runner, and how long ago the last reply was. `start()` makes the hub ping every five seconds;
 * the returned function stops it. Everything the server does not report (an older API) stays "unknown" and never counts as lag.
 */
export class ConnectionHealth {
	/** Browser ↔ API round trip of the last answered ping; null until one is answered. */
	apiRttMs = $state<number | null>(null);
	/** API ↔ runner round trip; null while unknown. */
	runnerRttMs = $state<number | null>(null);
	/** How long the runner had been quiet when the API last answered; null while unknown. */
	runnerQuietMs = $state<number | null>(null);
	/** How busy the runner's machine is (CPU, memory, disk); null while unknown or from a runner that does not say. */
	host = $state.raw<HostStats | null>(null);
	/** How close the workspace is to a limit (its machine, or its own CPU and memory); null while unknown. */
	load = $state.raw<RunnerLoad | null>(null);
	/** The workspace's boxes against its limits; null while unknown, or from a runner that does not measure them. */
	boxes = $state.raw<BoxStats[] | null>(null);
	/** The socket dropped and is being opened again; over once the new connection has answered a ping. */
	reconnecting = $state(false);
	/** Browser ↔ API round trips of the last answered pings, oldest first. */
	trips = $state.raw<number[]>([]);

	/** When the last reply arrived; until the first one, when waiting for it began. */
	#lastReplyAt = $state(0);
	/**
	 * The time as of the last reply, or of the last time the silence crossed a line (stale, lagging). In between, the
	 * shared clock moves "8 s ago" on, every second only while the health card shows it.
	 */
	#now = $state(0);
	/** Wakes up when the silence crosses the next line; a reply in time puts it off, so a healthy connection never wakes it. */
	#deadline: ReturnType<typeof setTimeout> | null = null;
	#running = $state(false);
	/** The socket has been open at least once: only then is a closed one "reconnecting". */
	#wasOpen = false;

	constructor(
		private readonly socket: HubSocket,
		private readonly workspaceId: () => string,
		/** The runner is supposed to be there: its silence only means lag then (an offline runner is said elsewhere). */
		private readonly runnerExpected: () => boolean,
	) {}

	/** How long ago the last reply was, in ms. 0 while not running. */
	get sinceReplyMs(): number {
		return this.#running && this.#lastReplyAt ? Math.max(0, Math.max(this.#now, currentTime()) - this.#lastReplyAt) : 0;
	}

	/** The last reply is old enough to mention. */
	get stale(): boolean {
		return this.sinceReplyMs > STALE_AFTER_MS;
	}

	/** Why the connection counts as lagging, or null while it is healthy. */
	get lagReason(): "reconnecting" | "no-reply" | "runner-quiet" | null {
		if (!this.#running) return null;
		if (this.reconnecting) return "reconnecting";
		if (this.sinceReplyMs > LAG_AFTER_MS) return "no-reply";
		if (this.runnerExpected() && this.runnerQuietMs !== null && this.runnerQuietMs > RUNNER_QUIET_MS) return "runner-quiet";
		return null;
	}

	get lagging(): boolean {
		return this.lagReason !== null;
	}

	start(): () => void {
		this.#running = true;
		this.#now = Date.now();
		this.#lastReplyAt = this.#now;
		this.#wasOpen = this.socket.status === "open";
		const offPong = this.socket.onPong((pong) => this.#pong(pong));
		const offStatus = this.socket.onStatus((status) => this.#status(status));
		const offBeat = this.socket.setPingEvery(PING_EVERY_MS);
		this.#arm();
		// A hidden tab's timers sleep: on coming back, ask at once and count the silence from now, not from before the nap.
		const shown = () => {
			if (document.visibilityState !== "visible") return;
			this.#now = Date.now();
			this.#lastReplyAt = Math.max(this.#lastReplyAt, this.#now - STALE_AFTER_MS);
			this.#arm();
			this.socket.ping();
		};
		document.addEventListener("visibilitychange", shown);
		return () => {
			this.#running = false;
			offPong();
			offStatus();
			offBeat();
			if (this.#deadline) clearTimeout(this.#deadline);
			this.#deadline = null;
			document.removeEventListener("visibilitychange", shown);
		};
	}

	/**
	 * Wakes up once the silence since the last reply is worth mentioning (a second past stale, the pings come every
	 * five), then once it means lag, then with every ping while it lasts.
	 */
	#arm(): void {
		if (this.#deadline) clearTimeout(this.#deadline);
		const since = Date.now() - this.#lastReplyAt;
		const next = [STALE_AFTER_MS + 1000, LAG_AFTER_MS + 1].find((line) => line > since);
		this.#deadline = setTimeout(
			() => {
				this.#now = Date.now();
				this.#arm();
			},
			next === undefined ? PING_EVERY_MS : next - since,
		);
	}

	#pong(pong: HubPong): void {
		this.#now = Math.max(this.#now, pong.at);
		this.#lastReplyAt = pong.at;
		if (this.#running) this.#arm();
		this.reconnecting = false;
		this.apiRttMs = pong.rttMs;
		this.trips = [...this.trips, pong.rttMs].slice(-TRIPS_KEPT);
		const runner = pong.runners[this.workspaceId()];
		this.runnerRttMs = runner ? runner.rttMs : null;
		this.runnerQuietMs = runner ? runner.quietMs : null;
		this.host = runner ? runner.host : null;
		// An API that does not decide load itself: the machine's numbers alone, unsmoothed.
		this.load = runner ? (runner.load === undefined ? hostLoad(runner.host, null) : runner.load) : null;
		this.boxes = runner ? runner.boxes : null;
	}

	#status(status: HubStatus): void {
		if (status === "open") {
			// Not healthy yet: the ping sent on opening has to come back first.
			this.#wasOpen = true;
		} else if (this.#wasOpen) {
			this.reconnecting = true;
			this.apiRttMs = null;
			this.runnerRttMs = null;
			this.runnerQuietMs = null;
			this.host = null;
			this.load = null;
			this.boxes = null;
		}
	}
}
