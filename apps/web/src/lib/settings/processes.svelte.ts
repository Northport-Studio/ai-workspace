import type { components } from "@yard/shared/client";
import type { ProcessRow, SelectOption } from "@yard/shared/ui";
import { channels } from "@yard/shared/protocol";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { live } from "#lib/realtime/live.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";
import { bytes } from "./format.ts";

export type ProcessList = components["schemas"]["ProcessList"];

/** No two readings closer than this, however many events come. */
const GAP_MS = 5000;

/** The Processes tab: what runs in the workspace's container or in one project's, and stopping one of them. */
export class ProcessesState {
	/** Whose container is listed: "" is the workspace's own, otherwise a project's slug. */
	container = $state("");
	list = $state.raw<ProcessList | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	/** The process whose kill is waiting to be confirmed. */
	doomed = $state.raw<ProcessRow | null>(null);
	/** The pid being killed. */
	killing = $state<number | null>(null);
	/** "Stop all containers" is waiting to be confirmed, or running. */
	stopAllAsked = $state(false);
	stoppingAll = $state(false);

	/** Bumped with every request, so an answer for a container that is no longer picked is dropped. */
	#request = 0;

	constructor(private readonly session: WorkspaceSession) {}

	/** Looking at processes is for people who can edit; viewers do not get a shell either. */
	get allowed(): boolean {
		return this.session.workspace?.role !== "viewer";
	}

	get live(): boolean {
		return this.session.ready && this.session.runnerOnline;
	}

	get targets(): SelectOption[] {
		return [{ value: "", label: "Workspace" }, ...this.session.containers.map((container) => ({ value: container.slug, label: container.title }))];
	}

	get targetName(): string {
		return this.targets.find((target) => target.value === this.container)?.label ?? "Workspace";
	}

	get rows(): ProcessRow[] {
		return (this.list?.processes ?? []).map((process) => ({ pid: process.pid, user: process.user, elapsed: process.elapsed, memory: bytes(process.rssBytes), command: process.command }));
	}

	pick(container: string): void {
		if (container === this.container) return;
		this.container = container;
		this.list = null;
		void this.load();
	}

	async load(): Promise<void> {
		const id = this.session.workspace?.id;
		if (!id || !this.allowed || !this.live) return;
		// The project that was picked is gone (closed, deleted): back to the workspace's own container.
		if (this.container && !this.session.containers.some((container) => container.slug === this.container)) this.container = "";
		const request = ++this.#request;
		const container = this.container;
		if (!this.list) this.loading = true;
		try {
			const list = await unwrap(api.GET("/v1/workspaces/{ws}/processes", { params: { path: { ws: id }, query: container ? { container } : {} } }));
			if (request !== this.#request) return;
			this.list = list;
			this.error = null;
		} catch (err) {
			if (request === this.#request) this.error = errorText(err);
		} finally {
			if (request === this.#request) this.loading = false;
		}
	}

	/**
	 * Keeps the list fresh while the tab is open: read again when the runner reports new numbers for the workspace
	 * (`workspace.usage`), a project, chat or app changes state, or the window is shown again. Returns the stop function.
	 */
	watch(): () => void {
		const tick = () => {
			// Not under a confirm: the row being asked about should not move.
			if (document.visibilityState === "visible" && !this.doomed && this.killing === null && this.list?.supported !== false) void this.load();
		};
		const id = this.session.workspace?.id;
		let first = true;
		const stopLive = id
			? live({
					channels: [channels.workspace(id)],
					matches: (e) => e.name === "workspace.usage" || e.name === "chat.status" || e.name === "app.status" || e.name === "runner.status" || (e.name === "container.status" && !(e.payload as { tick?: boolean } | null)?.tick),
					// The first reading goes whatever the window shows; later ones only while it is visible.
					load: () => (first ? ((first = false), void this.load()) : tick()),
					gapMs: GAP_MS,
				})
			: () => {};
		document.addEventListener("visibilitychange", tick);
		return () => {
			stopLive();
			document.removeEventListener("visibilitychange", tick);
		};
	}

	/** Owners may stop the whole runtime of a workspace. */
	get canStopAll(): boolean {
		return this.session.isOwner && this.live;
	}

	/** Stops every container of the workspace (agents first). Each starts again when it is next used. */
	async stopAll(): Promise<void> {
		const id = this.session.workspace?.id;
		if (!id) return;
		this.stoppingAll = true;
		try {
			const result = await unwrap(api.POST("/v1/workspaces/{ws}/containers/stop-runtime", { params: { path: { ws: id } } }));
			this.session.toast(result.stopped === 1 ? "Stopped 1 container" : `Stopped ${result.stopped} containers`);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.stoppingAll = false;
			this.stopAllAsked = false;
		}
		await this.load();
	}

	/** Stops the process that was confirmed, then reads the list again. */
	async kill(): Promise<void> {
		const id = this.session.workspace?.id;
		const target = this.doomed;
		if (!id || !target) return;
		this.killing = target.pid;
		try {
			await unwrap(api.POST("/v1/workspaces/{ws}/processes/kill", { params: { path: { ws: id } }, body: { pid: target.pid, ...(this.container ? { container: this.container } : {}) } }));
			this.session.toast(`Stopped process ${target.pid}`);
		} catch (err) {
			this.session.toast(errorText(err), "error");
		} finally {
			this.killing = null;
			this.doomed = null;
		}
		await this.load();
	}
}
