/**
 * Private previews of what runs in a project's box (docs/previews.md): the ports its box listens on, read every few
 * seconds while something shows them (the chat's background list, the Ports view), and opened behind Yard's
 * sign-in in a tab or in the view's frame. One instance per project, shared by everything that shows it.
 */
import type { PreviewPort } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";

const POLL_MS = 4_000;

export class ProjectPreviews {
	ports = $state.raw<PreviewPort[]>([]);
	/** False when this Yard has no preview domain: ports are listed, nothing opens. */
	enabled = $state(true);
	/** False when the project's box is not running (or its runner is offline). */
	running = $state(false);
	loaded = $state(false);
	error = $state<string | null>(null);
	/** The port being opened right now. */
	opening = $state<number | null>(null);
	/** The port the Ports view shows in its frame, and what the frame loads (`key` changes on every reload). */
	shown = $state<{ port: number; src: string; url: string; key: number } | null>(null);

	private watchers = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly containerId: string) {}

	/** Reads the ports now and every few seconds until the returned function is called (by every watcher). */
	watch(): () => void {
		this.watchers += 1;
		if (this.watchers === 1) void this.poll();
		let done = false;
		return () => {
			if (done) return;
			done = true;
			this.watchers -= 1;
			if (this.watchers === 0 && this.timer) {
				clearTimeout(this.timer);
				this.timer = null;
			}
		};
	}

	private async poll(): Promise<void> {
		if (this.watchers === 0) return;
		// A hidden tab reads nothing; it catches up on the next tick after it is shown again.
		if (typeof document === "undefined" || !document.hidden) await this.refresh();
		if (this.watchers > 0) this.timer = setTimeout(() => void this.poll(), POLL_MS);
	}

	async refresh(): Promise<void> {
		try {
			const res = await unwrap(api.GET("/v1/containers/{id}/previews", { params: { path: { id: this.containerId } } }));
			this.ports = res.ports;
			this.enabled = res.enabled;
			this.running = res.running;
			this.error = null;
		} catch (err) {
			this.error = (err as { message?: string }).message ?? "The box's ports could not be read.";
		} finally {
			this.loaded = true;
		}
	}

	/** The ports a process listens on, itself or through a process below it (`npm run dev` → `vite`). */
	portsOf(pid: number): number[] {
		if (pid <= 0) return [];
		return this.ports.filter((p) => p.pid === pid || p.ancestors.includes(pid)).map((p) => p.port);
	}

	/** A signed address that opens the port for the signed-in person (for a tab, or a frame's src). */
	async signedUrl(port: number, path = "/"): Promise<string> {
		const res = await unwrap(api.POST("/v1/containers/{id}/previews/{port}/open", { params: { path: { id: this.containerId, port } }, body: { path } }));
		return res.redirect;
	}

	/**
	 * Opens the port in a new tab. The tab is opened at once, while the click still counts (a blocked pop-up is
	 * worse than a blank tab for a moment), and sent to the signed address when it is there.
	 */
	async openInTab(port: number, path = "/"): Promise<void> {
		const tab = window.open("", "_blank");
		this.opening = port;
		try {
			const url = await this.signedUrl(port, path);
			if (tab) {
				tab.opener = null;
				tab.location.replace(url);
			} else window.open(url, "_blank", "noopener");
		} catch (err) {
			tab?.close();
			const e = err as { status?: number; message?: string };
			this.error = e.status === 409 ? "Previews are not set up on this Yard (PREVIEW_URL)." : (e.message ?? "The preview could not be opened.");
		} finally {
			this.opening = null;
		}
	}

	/** Shows the port in the Ports view's frame: the frame signs itself in to the port's host, then loads it. */
	async show(port: number): Promise<void> {
		this.opening = port;
		try {
			const src = await this.signedUrl(port);
			const url = this.ports.find((p) => p.port === port)?.url ?? src;
			this.shown = { port, src, url, key: Date.now() };
		} catch (err) {
			const e = err as { status?: number; message?: string };
			this.error = e.status === 409 ? "Previews are not set up on this Yard (PREVIEW_URL)." : (e.message ?? "The preview could not be opened.");
		} finally {
			this.opening = null;
		}
	}

	/** Loads the frame again from the port's own address (its sign-in is kept). */
	reload(): void {
		if (this.shown) this.shown = { ...this.shown, src: this.shown.url, key: Date.now() };
	}

	hide(): void {
		this.shown = null;
	}
}

const shared = new Map<string, ProjectPreviews>();

/** The one previews state of a project. */
export function projectPreviews(containerId: string): ProjectPreviews {
	let found = shared.get(containerId);
	if (!found) {
		found = new ProjectPreviews(containerId);
		shared.set(containerId, found);
	}
	return found;
}
