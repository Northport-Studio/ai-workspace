/**
 * Private previews of what runs in a project's box (docs/previews.md): the ports its box listens on, read every few
 * seconds while something shows them (the chat's background list, the Ports view), and opened behind Yard's
 * sign-in in a tab or in the view's frame. A port can also be published at an address of its own on the hosting
 * runner (Publishing a port): the chat asks about each port that starts listening, unless the person said not to in
 * this project. One instance per project, shared by everything that shows it.
 */
import type { PreviewPort, PublishedPort, PublishOptions, PublishPortBody } from "@yard/shared/contract";
import { copyText } from "#lib/format/nav.ts";
import { channels } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { localDirectTicket } from "#lib/realtime/direct.ts";
import { hub } from "#lib/realtime/hub.ts";
import { preferences } from "#lib/state/preferences.svelte.ts";

/** How often the ports are read while the chat's background list shows them: a run is starting servers. */
const POLL_MS = 4_000;
/** How often while only the Ports view shows them: a project left open reads them no more than every 10 s. */
const IDLE_POLL_MS = 10_000;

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
	/** Whether (and where) the signed-in person can publish this project's ports. */
	publishing = $state.raw<PublishOptions | null>(null);
	/** Published ports that do not listen right now (kept until a person unpublishes them, while the box is stopped). */
	quietPublished = $state.raw<PublishedPort[]>([]);
	/** Ports that started listening since the page loaded, newest last: the chat asks about the newest. */
	fresh = $state.raw<number[]>([]);
	/** Ports the person dismissed the question for, this session. */
	dismissed = $state.raw<number[]>([]);
	/** The port being published or unpublished right now, and why the last attempt failed. */
	publishingPort = $state<number | null>(null);
	publishError = $state<string | null>(null);
	/** What this person published here since the page loaded: the chat confirms it under the background list. */
	confirmed = $state.raw<PublishedPort | null>(null);
	/** The publish dialog, for a port, opened from the chat or the Ports view (each shows its own). */
	dialog = $state<{ port: number; from: "chat" | "ports" } | null>(null);

	private watchers = 0;
	/** The watchers that want the quick reads (a background run in the chat). */
	private quick = 0;
	private timer: ReturnType<typeof setTimeout> | null = null;
	private seen: Set<number> | null = null;
	private off: (() => void) | null = null;

	/** The project's workspace, once a caller says it: what a local preview's ticket is asked for. */
	workspaceId: string | null = null;

	constructor(readonly containerId: string) {}

	/**
	 * Reads the ports now and again until the returned function is called (by every watcher): every few seconds while
	 * a `quick` watcher is on, otherwise every 10 s.
	 */
	watch(quick = false): () => void {
		this.watchers += 1;
		if (quick) this.quick += 1;
		if (this.watchers === 1) {
			void this.poll();
			// A publish or unpublish (by anyone, or by the runner) is read at once, not on the next tick.
			this.off = hub.subscribe(channels.container(this.containerId), (event) => {
				if (event.name === "preview.published") void this.refresh();
			});
		}
		let done = false;
		return () => {
			if (done) return;
			done = true;
			this.watchers -= 1;
			if (quick) this.quick -= 1;
			if (this.watchers === 0) {
				if (this.timer) clearTimeout(this.timer);
				this.timer = null;
				this.off?.();
				this.off = null;
			}
		};
	}

	/**
	 * Reads the ports once and again whenever one is published or unpublished, without polling: what the tab bar
	 * counts. Answers the function that stops it.
	 */
	follow(): () => void {
		void this.refresh();
		return hub.subscribe(channels.container(this.containerId), (event) => {
			if (event.name === "preview.published" && this.watchers === 0) void this.refresh();
		});
	}

		private async poll(): Promise<void> {
		if (this.watchers === 0) return;
		// A hidden tab reads nothing; it catches up on the next tick after it is shown again.
		if (typeof document === "undefined" || !document.hidden) await this.refresh();
		if (this.watchers > 0) this.timer = setTimeout(() => void this.poll(), this.quick > 0 ? POLL_MS : IDLE_POLL_MS);
	}

	async refresh(): Promise<void> {
		try {
			const res = await unwrap(api.GET("/v1/containers/{id}/previews", { params: { path: { id: this.containerId } } }));
			this.ports = res.ports;
			this.enabled = res.enabled;
			this.running = res.running;
			this.publishing = res.publishing;
			this.quietPublished = res.published;
			this.error = null;
			this.noteFresh(res.ports);
		} catch (err) {
			this.error = (err as { message?: string }).message ?? "The box's ports could not be read.";
		} finally {
			this.loaded = true;
		}
	}

	/** The first reading is what already listened; a port seen later is new, and asked about once. */
	private noteFresh(ports: PreviewPort[]): void {
		const now = ports.map((p) => p.port);
		if (!this.seen) {
			this.seen = new Set(now);
			return;
		}
		const added = now.filter((port) => !this.seen!.has(port));
		for (const port of added) this.seen.add(port);
		// A port that stopped listening is no longer asked about; it is new again when it comes back.
		for (const port of [...this.seen]) if (!now.includes(port)) this.seen.delete(port);
		const kept = this.fresh.filter((port) => now.includes(port));
		if (added.length || kept.length !== this.fresh.length) this.fresh = [...kept, ...added];
	}

	/** The project is one where the person said "Don't ask in this project". */
	get quiet(): boolean {
		return (preferences.value.previews?.quiet ?? []).includes(this.containerId);
	}

	/** The port the chat asks about: the newest one that started listening, is not published and was not dismissed. */
	get asking(): PreviewPort | null {
		if (this.quiet || !this.publishing || this.publishing.reason === "viewer") return null;
		for (const port of [...this.fresh].reverse()) {
			const found = this.ports.find((p) => p.port === port);
			if (found && !found.published && !this.dismissed.includes(port)) return found;
		}
		return null;
	}

	/** The published address last copied, for a moment (the Copy button says so). */
	copied = $state<string | null>(null);

	async copy(url: string): Promise<void> {
		if (!(await copyText(url))) {
			this.error = "The address could not be copied.";
			return;
		}
		this.copied = url;
		setTimeout(() => {
			if (this.copied === url) this.copied = null;
		}, 1500);
	}

		openDialog(port: number, from: "chat" | "ports"): void {
		this.publishError = null;
		this.dialog = { port, from };
	}

	closeDialog(): void {
		this.dialog = null;
		this.publishError = null;
	}

		dismiss(port: number): void {
		this.dismissed = [...this.dismissed, port];
	}

	/** "Don't ask in this project": kept on the account, so it holds on every device. */
	stopAsking(): void {
		const quiet = preferences.value.previews?.quiet ?? [];
		if (!quiet.includes(this.containerId)) preferences.update({ previews: { quiet: [...quiet, this.containerId].slice(-200) } });
	}

	/** Every published port: those that listen now, and those that do not. */
	get published(): PublishedPort[] {
		return [...this.ports.flatMap((p) => (p.published ? [p.published] : [])), ...this.quietPublished];
	}

	publishedOf(port: number): PublishedPort | null {
		return this.ports.find((p) => p.port === port)?.published ?? this.quietPublished.find((p) => p.port === port) ?? null;
	}

	/** Publishes a port (or changes how it is published). Answers the published port, or null with `publishError` set. */
	async publish(port: number, body: PublishPortBody): Promise<PublishedPort | null> {
		this.publishingPort = port;
		this.publishError = null;
		try {
			const published = await unwrap(api.PUT("/v1/containers/{id}/previews/{port}/publish", { params: { path: { id: this.containerId, port } }, body }));
			this.confirmed = published;
			this.dialog = null;
			await this.refresh();
			return published;
		} catch (err) {
			this.publishError = (err as { message?: string }).message ?? "The port could not be published.";
			return null;
		} finally {
			this.publishingPort = null;
		}
	}

	async unpublish(port: number): Promise<void> {
		this.publishingPort = port;
		try {
			await unwrap(api.DELETE("/v1/containers/{id}/previews/{port}/publish", { params: { path: { id: this.containerId, port } } }));
			if (this.confirmed?.port === port) this.confirmed = null;
			await this.refresh();
		} catch (err) {
			this.error = (err as { message?: string }).message ?? "The port could not be unpublished.";
		} finally {
			this.publishingPort = null;
		}
	}

	/** The ports a process listens on, itself or through a process below it (`npm run dev` → `vite`). */
	portsOf(pid: number): number[] {
		if (pid <= 0) return [];
		return this.ports.filter((p) => p.pid === pid || p.ancestors.includes(pid)).map((p) => p.port);
	}

	/**
	 * A signed address that opens the port for the signed-in person (for a tab, or a frame's src), and the port's own
	 * address there. In Yard for desktop on the computer whose runner has the project's box, it is the runner's loopback
	 * listener (decision 029, local previews); otherwise, or when that fails, the API's preview domain.
	 */
	async signedAddress(port: number, path = "/"): Promise<{ src: string; url: string | null }> {
		const local = this.workspaceId ? await localPreviewAddress(this.workspaceId, this.containerId, port, path).catch(() => null) : null;
		if (local) return local;
		const res = await unwrap(api.POST("/v1/containers/{id}/previews/{port}/open", { params: { path: { id: this.containerId, port } }, body: { path } }));
		return { src: res.redirect, url: null };
	}

	async signedUrl(port: number, path = "/"): Promise<string> {
		return (await this.signedAddress(port, path)).src;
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
			const signed = await this.signedAddress(port);
			const src = signed.src;
			const url = signed.url ?? this.ports.find((p) => p.port === port)?.url ?? src;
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

/**
 * `http://<port>-<project id without ctr_>.localhost:<listener port>`: the address of a project's port on this
 * computer's loopback listener. Each port of each project is a site of its own, as on the preview domain.
 */
export function localPreviewOrigin(listener: string, containerId: string, port: number): string {
	return `http://${port}-${containerId.replace(/^ctr_/, "")}.localhost:${new URL(listener).port}`;
}

/** Where the listener exchanges a `preview` ticket for its cookie, then sends the page on to `path`. */
export function localPreviewSignIn(origin: string, ticket: string, path: string): string {
	const next = path.startsWith("/") && !path.startsWith("//") ? path : "/";
	return `${origin}/__yard/auth?${new URLSearchParams({ ticket, next })}`;
}

/** A local preview's sign-in address and own address, or null when this window cannot use one (then the relay is used). */
export async function localPreviewAddress(workspaceId: string, containerId: string, port: number, path: string, ticket = localDirectTicket): Promise<{ src: string; url: string } | null> {
	const target = await ticket(workspaceId, { purpose: "preview", project: containerId, port });
	if (!target) return null;
	const origin = localPreviewOrigin(target.url, containerId, port);
	return { src: localPreviewSignIn(origin, target.ticket, path), url: `${origin}/` };
}

const shared = new Map<string, ProjectPreviews>();

/** The one previews state of a project. `workspaceId`, when known, lets Yard for desktop open its ports locally. */
export function projectPreviews(containerId: string, workspaceId?: string): ProjectPreviews {
	let found = shared.get(containerId);
	if (!found) {
		found = new ProjectPreviews(containerId);
		shared.set(containerId, found);
	}
	if (workspaceId) found.workspaceId = workspaceId;
	return found;
}
