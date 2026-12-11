import type { ContextEntity } from "@yard/shared/contract";
import type { QueueMergeOptions } from "@yard/shared/ui";
import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { ContainerInfo } from "#lib/canvas/host.ts";
import { errorText } from "#lib/format/nav.ts";

export { doneBar, prStage, type DoneAction, type DoneBar } from "#lib/container/done-bar.ts";
export { workingCaption } from "#lib/container/working-steps.ts";
export { activityLine, agentAtWork, agentLine, backgroundCaption, containerProgress, openCriteria, projectTestRuns, statusCriteria, statusShip, testCaption, testsFailing, type ContainerProgress, type TestRunDto } from "#lib/container/progress.ts";
import { agentAtWork, agentLine, statusCriteria, testsFailing } from "#lib/container/progress.ts";
import { placeIn, type MergeQueueDto } from "#lib/container/merge-queue.ts";

export type ContainerDto = components["schemas"]["Container"];
export type ContainerRepoDto = components["schemas"]["ContainerRepo"];
export type CreateContainerInput = components["schemas"]["CreateContainerBody"];
export type AgentChoice = components["schemas"]["StartContainerBody"];

/** What a chat-log block shows; it outlives its container. */
export interface ChatLogDto {
	containerId: string;
	chatId: string;
	title: string;
	deleted: boolean;
	messages: number;
	last: { role: string; text: string }[];
}

/** How long events are gathered before one container is read again. */
const REFETCH_MS = 350;
const CHAT_LOG_MS = 600;

/**
 * The containers of one workspace, kept live. The workspace session owns one
 * and feeds it the workspace channel's events. Actions report success as a
 * boolean and leave the reason in `error` (and its code in `errorCode`).
 */
export class ContainersState {
	/** Oldest first. */
	items = $state.raw<ContainerDto[]>([]);
	/** Closed ones (archived, reopenable), most recently closed first. */
	closed = $state.raw<ContainerDto[]>([]);
	chatLogs = $state.raw<ChatLogDto[]>([]);
	/** Project id → the worktree (repository slug) whose conflicts its agent is resolving, from "Resolve with the agent" until that turn ends. */
	resolving = $state.raw<Record<string, string>>({});
	/** Projects in `resolving` whose agent has been seen running: the turn ending is what clears them. */
	#resolvingSeen = new Set<string>();
	/** The list has been read at least once. */
	loaded = $state(false);
	/** `<action>:<containerId>` while a request is in flight. */
	busy = $state<string | null>(null);
	/**
	 * Projects this browser is merging from their Done bar, by id: `merging` while their pull requests merge, `finishing`
	 * while the project closes after "Merge and finish". Kept apart from `busy`, which holds one action at a time and is
	 * empty between the merge and the close, so the sidebar row can say so for as long as it lasts.
	 */
	merging = $state.raw<Record<string, "merging" | "finishing">>({});
	error = $state<string | null>(null);
	errorCode = $state<string | null>(null);
	/**
	 * This person just set a container's agent to work from here: they created it (the agent drafts the spec),
	 * started the work, or retried. Not called for what other people or the agent itself do.
	 */
	onagentstart: ((container: ContainerDto) => void) | null = null;

	#disposed = false;
	#timers = new Map<string, ReturnType<typeof setTimeout>>();
	/** Bumped per container on every event and every write of this tab, so a slow read cannot overwrite newer state. */
	#stamps = new Map<string, number>();
	/** Bumped per container when this tab's own action wrote it: a read sent before that is thrown away. */
	#writes = new Map<string, number>();
	#logTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(readonly workspaceId: string) {}

	byId(id: string): ContainerDto | null {
		return this.items.find((container) => container.id === id) ?? null;
	}

	bySlug(slug: string): ContainerDto | null {
		return this.items.find((container) => container.slug === slug) ?? null;
	}

	/** A closed container by its directory name. */
	closedBySlug(slug: string): ContainerDto | null {
		return this.closed.find((container) => container.slug === slug) ?? null;
	}

	chatLog(containerId: string): ChatLogDto | null {
		return this.chatLogs.find((log) => log.containerId === containerId) ?? null;
	}

	/** Live facts for a container block on the workspace canvas. */
	info(containerId: string): ContainerInfo | null {
		const container = this.byId(containerId);
		if (!container) return null;
		return {
			status: container.status,
			agentText: agentLine(container),
			agentFailing: agentAtWork(container) && testsFailing(container),
			agentState: container.agentState,
			criteria: statusCriteria(container),
			// Reads "Setting up" while setup is at work, whatever the flow (`containerStatusInfo`).
			direct: container.flow === "direct" || !!container.setup,
			additions: container.additions,
			deletions: container.deletions,
			worktrees: container.repos.filter((repo) => repo.mode === "worktree").length,
			specLine: container.status === "creating" ? (container.setup ? `${container.setup}…` : container.flow === "direct" ? "Setting up…" : container.activity?.writingSpec ? "Writing spec.md…" : "Reading the repositories…") : container.flow === "direct" && !container.criteria.total ? "no spec" : container.criteria.total ? `spec.md · ${container.criteria.done}/${container.criteria.total} criteria` : "spec.md",
		};
	}

	isBusy(id: string, action?: string): boolean {
		return this.busy !== null && (action ? this.busy === `${action}:${id}` : this.busy.endsWith(`:${id}`));
	}

	/** Where this browser's merge of a project is (`merging`), or null when none runs. */
	mergingOf(id: string): "merging" | "finishing" | null {
		return this.merging[id] ?? null;
	}

	#setMerging(id: string, step: "merging" | "finishing" | null): void {
		const { [id]: _, ...rest } = this.merging;
		this.merging = step ? { ...rest, [id]: step } : rest;
	}

	dispose(): void {
		this.#disposed = true;
		for (const timer of this.#timers.values()) clearTimeout(timer);
		this.#timers.clear();
		if (this.#logTimer) clearTimeout(this.#logTimer);
		this.#logTimer = null;
	}

	// ── Reading ─────────────────────────────────────────────────────────

	async load(): Promise<void> {
		try {
			const { containers } = await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws: this.workspaceId } } }));
			if (this.#disposed) return;
			this.items = [...containers].sort(byAge);
			this.loaded = true;
		} catch {
			// The list stays as it was; the sidebar is not worth an error.
		}
		void this.loadClosed();
		void this.loadChatLogs();
	}

	/** Reads the closed containers again. */
	async loadClosed(): Promise<void> {
		try {
			const { containers } = await unwrap(api.GET("/v1/workspaces/{ws}/containers", { params: { path: { ws: this.workspaceId }, query: { closed: "true" } } }));
			if (!this.#disposed) this.closed = [...containers].sort(byClosed);
		} catch {
			// The section keeps what it showed.
		}
	}

	async loadChatLogs(): Promise<void> {
		try {
			const { logs } = await unwrap(api.GET("/v1/workspaces/{ws}/chat-logs", { params: { path: { ws: this.workspaceId } } }));
			if (!this.#disposed) this.chatLogs = logs;
		} catch {
			// The blocks keep what they showed.
		}
	}

	/** Reads one container by its directory name, for a page opened before (or without) the list: an open one lands in `items`, a closed one in `closed`. Null when it does not exist. */
	async fetchBySlug(slug: string): Promise<ContainerDto | null> {
		try {
			const container = await unwrap(api.GET("/v1/workspaces/{ws}/containers/by-slug/{slug}", { params: { path: { ws: this.workspaceId, slug } } }));
			if (!this.#disposed) this.#put(container);
			return container;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) return null;
			throw err;
		}
	}

	/** Reads one container again, with fresh branch numbers and pull-request state. */
	async refresh(id: string): Promise<void> {
		const stamp = this.#stamps.get(id) ?? 0;
		const write = this.#writes.get(id) ?? 0;
		try {
			const container = await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } }));
			if (this.#disposed) return;
			// An action of this tab wrote it while this was in flight: what came back is older than what it shows.
			if ((this.#writes.get(id) ?? 0) !== write) return this.#soon(id);
			if ((this.#stamps.get(id) ?? 0) !== stamp) {
				// Events came in meanwhile. What they said stays, the rest is taken, and it is read once more. Throwing it
				// all away instead would starve the row while events keep coming (a merge queue moving it along).
				const current = this.byId(id);
				if (current) this.#put({ ...container, status: current.status, agentState: current.agentState, error: current.error, activity: current.activity, setup: current.setup });
				return this.#soon(id);
			}
			this.#put(container);
		} catch (err) {
			if (!this.#disposed && err instanceof ApiRequestError && err.status === 404) this.#drop(id);
		}
	}

	#soon(id: string): void {
		if (this.#timers.has(id)) return;
		this.#timers.set(
			id,
			setTimeout(() => {
				this.#timers.delete(id);
				void this.refresh(id);
			}, REFETCH_MS),
		);
	}

	#logsSoon(): void {
		this.#logTimer ??= setTimeout(() => {
			this.#logTimer = null;
			void this.loadChatLogs();
		}, CHAT_LOG_MS);
	}

	/** Files a container where it belongs: among the open ones, or among the closed ones. */
	#put(container: ContainerDto): void {
		this.#trackResolving(container);
		if (container.closedAt) {
			this.#drop(container.id);
			this.closed = [container, ...this.closed.filter((item) => item.id !== container.id)].sort(byClosed);
			return;
		}
		if (this.closed.some((item) => item.id === container.id)) this.closed = this.closed.filter((item) => item.id !== container.id);
		const known = this.items.some((item) => item.id === container.id);
		this.items = known ? this.items.map((item) => (item.id === container.id ? container : item)) : [...this.items, container].sort(byAge);
	}

	/** "Resolve with the agent" was sent for this worktree: it reads "Resolving conflicts…" until the agent's turn ends. */
	markResolving(id: string, repo: string): void {
		this.#resolvingSeen.delete(id);
		this.resolving = { ...this.resolving, [id]: repo };
		// A turn that never starts (the send was refused later, the runner went away) must not leave it resolving for ever.
		setTimeout(() => {
			if (!this.#disposed && this.resolving[id] === repo && !this.#resolvingSeen.has(id)) this.#clearResolving(id);
		}, 30_000);
	}

	#clearResolving(id: string): void {
		this.#resolvingSeen.delete(id);
		const { [id]: _gone, ...rest } = this.resolving;
		this.resolving = rest;
	}

	#trackResolving(container: ContainerDto): void {
		if (!(container.id in this.resolving)) return;
		if (container.agentState === "running") this.#resolvingSeen.add(container.id);
		else if (this.#resolvingSeen.has(container.id)) this.#clearResolving(container.id);
	}

	#patch(id: string, patch: Partial<ContainerDto>): boolean {
		const current = this.byId(id);
		if (!current) return false;
		this.#put({ ...current, ...patch });
		return true;
	}

	#drop(id: string): void {
		if (this.items.some((item) => item.id === id)) this.items = this.items.filter((item) => item.id !== id);
	}

	#touch(id: string): void {
		this.#stamps.set(id, (this.#stamps.get(id) ?? 0) + 1);
	}

	/** This tab's own action wrote the container. */
	#wrote(id: string): void {
		this.#touch(id);
		this.#writes.set(id, (this.#writes.get(id) ?? 0) + 1);
	}

	/** Shows the places an action's answer gives these projects in the merge queue, then reads them again for the rest. */
	#placeAll(ids: string[], queue: MergeQueueDto): void {
		for (const id of ids) {
			const place = placeIn(queue, id);
			if (!place) continue;
			this.#wrote(id);
			this.#patch(id, { mergeQueue: place });
			this.#soon(id);
		}
	}

	/** An event on the workspace channel. */
	handle(name: string, payload: unknown): void {
		if (this.#disposed) return;
		if (name === "container.status") {
			const event = payload as { containerId: string; status: ContainerDto["status"]; agentState: ContainerDto["agentState"]; error: string | null; errorAuth?: boolean; errorDetail?: ContainerDto["errorDetail"]; activity?: ContainerDto["activity"]; setup?: string | null; background?: ContainerDto["background"]; tick?: boolean; deleted?: boolean; deleting?: boolean; closed?: boolean };
			if (event.tick) {
				// Only the live line (or the setup step) moved: nothing is read again.
				this.#patch(event.containerId, { activity: event.activity ?? null, setup: event.setup ?? null });
				return;
			}
			this.#touch(event.containerId);
			if (event.deleted) {
				this.#drop(event.containerId);
				if (this.closed.some((item) => item.id === event.containerId)) this.closed = this.closed.filter((item) => item.id !== event.containerId);
				this.#logsSoon();
				return;
			}
			if (event.deleting) {
				// Someone deleted it: it says so at once and stays listed until its files are gone (`deleted`).
				if (!this.#patch(event.containerId, { deletingAt: this.byId(event.containerId)?.deletingAt ?? new Date().toISOString(), agentState: "idle" })) void this.load();
				return;
			}
			if (event.closed) {
				// Someone closed it: it moves to the closed ones at once, and the list is read again for what the event does not say.
				const open = this.byId(event.containerId);
				if (open) this.#put({ ...open, closedAt: new Date().toISOString(), blockId: null, agentState: "idle" });
				void this.loadClosed();
				return;
			}
			// What the event says shows at once; the numbers behind it follow.
			if (this.#patch(event.containerId, { status: event.status, agentState: event.agentState, error: event.error, errorAuth: event.errorAuth ?? false, ...(event.errorDetail !== undefined ? { errorDetail: event.errorDetail } : {}), ...(event.activity !== undefined ? { activity: event.activity } : {}), ...(event.setup !== undefined ? { setup: event.setup } : {}), ...(event.background !== undefined ? { background: event.background } : {}) })) this.#soon(event.containerId);
			else void this.load();
			this.#logsSoon();
		} else if (name === "container.tests") {
			// A test run moved on: its counts show at once, and nothing is read again.
			const event = payload as { containerId: string; testRuns: ContainerDto["testRuns"] };
			this.#patch(event.containerId, { testRuns: event.testRuns });
		} else if (name === "app.config") {
			// A project's own apps changed: its count of apps only it has ("Only in this project") is read again.
			const event = payload as { containerId?: string | null } | null;
			if (event?.containerId && this.byId(event.containerId)) this.#soon(event.containerId);
		} else if (name === "container.plan") {
			const event = payload as { containerId: string; plan: ContainerDto["plan"] };
			this.#patch(event.containerId, { plan: event.plan });
		} else if (name === "container.progress") {
			const event = payload as { containerId: string; progress: ContainerDto["progress"] };
			this.#patch(event.containerId, { progress: event.progress });
		} else if (name === "container.report") {
			const event = payload as { containerId: string; reportAt: ContainerDto["reportAt"] };
			this.#patch(event.containerId, { reportAt: event.reportAt });
		} else if (name === "git.changed") {
			const slug = (payload as { container?: string | null } | null)?.container;
			const container = slug ? this.bySlug(slug) : null;
			if (container) {
				this.#touch(container.id);
				this.#soon(container.id);
			}
		} else if (name === "chat.message") {
			this.#logsSoon();
		}
	}

	// ── Actions ─────────────────────────────────────────────────────────

	async #run<T>(key: string, call: () => Promise<T>, then?: (result: T) => void): Promise<boolean> {
		this.busy = key;
		this.error = null;
		this.errorCode = null;
		try {
			const result = await call();
			if (!this.#disposed) then?.(result);
			return true;
		} catch (err) {
			this.error = errorText(err);
			this.errorCode = err instanceof ApiRequestError ? err.code : null;
			return false;
		} finally {
			if (this.busy === key) this.busy = null;
		}
	}

	#act(action: string, id: string, call: () => Promise<ContainerDto>): Promise<boolean> {
		return this.#run(`${action}:${id}`, call, (container) => {
			this.#wrote(id);
			this.#put(container);
		});
	}

	clearError(): void {
		this.error = null;
		this.errorCode = null;
	}

	/** Creates a container. Resolves to it, or null with `error` set. */
	async create(body: CreateContainerInput): Promise<ContainerDto | null> {
		let created: ContainerDto | null = null;
		await this.#run(
			"create:",
			() => unwrap(api.POST("/v1/workspaces/{ws}/containers", { params: { path: { ws: this.workspaceId } }, body })),
			(container) => {
				created = container;
				this.#put(container);
				this.#logsSoon();
				// Created without starting: no agent runs until the first message or spec edit.
				if (!container.unstarted) this.onagentstart?.(container);
			},
		);
		return created;
	}

	rename(id: string, title: string): Promise<boolean> {
		return this.#act("rename", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { title } })));
	}

	/** The project's own verification depth for its agent; null: the workspace's again. */
	setVerificationDepth(id: string, verificationDepth: "quick" | "standard" | "thorough" | null): Promise<boolean> {
		return this.#act("depth", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { verificationDepth } })));
	}

	/** Marks a Done project ready to merge (it leaves the active lists for Ready to merge), or puts it back with false. */
	setReadyToMerge(id: string, readyToMerge: boolean): Promise<boolean> {
		return this.#act("readyToMerge", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { readyToMerge } })));
	}

	/** Gives a project's box limits of its own (owners); each null field is the workspace's. Its box restarts with them. */
	setLimits(id: string, limits: { cpus: number | null; memoryMb: number | null; shmMb: number | null }): Promise<boolean> {
		return this.#act("limits", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { limits } })));
	}

	/** Checks repositories out in a project: new worktrees or read-only checkouts, or read-only ones made writable. */
	attachRepos(id: string, repos: { repoId: string; mode: "worktree" | "readonly" }[]): Promise<boolean> {
		return this.#act("attachRepos", id, () => unwrap(api.POST("/v1/containers/{id}/repos", { params: { path: { id } }, body: { repos } })));
	}

	async retry(id: string): Promise<boolean> {
		const ok = await this.#act("retry", id, () => unwrap(api.POST("/v1/containers/{id}/retry", { params: { path: { id } } })));
		if (ok) this.#agentStarted(id);
		return ok;
	}

	async start(id: string, choice: AgentChoice = {}): Promise<boolean> {
		const ok = await this.#act("start", id, () => unwrap(api.POST("/v1/containers/{id}/start", { params: { path: { id } }, body: choice })));
		if (ok) this.#agentStarted(id);
		return ok;
	}

	#agentStarted(id: string): void {
		const container = this.byId(id);
		if (container && !this.#disposed) this.onagentstart?.(container);
	}

	stop(id: string): Promise<boolean> {
		return this.#act("stop", id, () => unwrap(api.POST("/v1/containers/{id}/stop", { params: { path: { id } } })));
	}

	/**
	 * "Check on main" on a failed test run of the agent's: it runs again on the repository's base branch (`yard tests
	 * base`), to tell which failures were there before. The run says `checking` at once; its result comes with the
	 * project's runs. Busy as `base:<runId>`.
	 */
	checkOnBase(id: string, runId: string): Promise<boolean> {
		return this.#run(`base:${runId}:${id}`, () => unwrap(api.POST("/v1/containers/{id}/test-runs/{runId}/base", { params: { path: { id, runId } } })), (run) => {
			const current = this.byId(id);
			if (current) this.#patch(id, { testRuns: current.testRuns.map((r) => (r.id === run.id ? run : r)) });
		});
	}

	/** "Accept as is": a done project with criteria still open goes on to merge; nothing is ticked. */
	acceptCriteria(id: string): Promise<boolean> {
		return this.#act("accept", id, () => unwrap(api.POST("/v1/containers/{id}/accept-criteria", { params: { path: { id } } })));
	}

	/** Skips one acceptance criterion (by its text): it counts as skipped, not met, and no longer holds up merging. */
	skipCriterion(id: string, text: string, reason: string): Promise<boolean> {
		return this.#act("skip", id, () => unwrap(api.POST("/v1/containers/{id}/criteria/skip", { params: { path: { id } }, body: { text, ...(reason.trim() ? { reason: reason.trim() } : {}) } })));
	}

	/** Takes the skip of a criterion back: it is open again. */
	restoreCriterion(id: string, text: string): Promise<boolean> {
		return this.#act("restore", id, () => unwrap(api.POST("/v1/containers/{id}/criteria/restore", { params: { path: { id } }, body: { text } })));
	}

	markDone(id: string): Promise<boolean> {
		return this.#act("done", id, () => unwrap(api.POST("/v1/containers/{id}/done", { params: { path: { id } } })));
	}

	push(id: string): Promise<boolean> {
		return this.#act("push", id, () => unwrap(api.POST("/v1/containers/{id}/push", { params: { path: { id } } })));
	}

	/** `allowOpenCriteria`: someone confirmed opening them with spec criteria open (as drafts); without it the API refuses with `criteria_open`. */
	openPrs(id: string, input: { title?: string; body?: string; allowOpenCriteria?: boolean } = {}): Promise<boolean> {
		return this.#act("prs", id, () => unwrap(api.POST("/v1/containers/{id}/prs", { params: { path: { id } }, body: input })));
	}

	merge(id: string, method: "merge" | "squash" | "rebase" = "squash"): Promise<boolean> {
		return this.#act("merge", id, () => unwrap(api.POST("/v1/containers/{id}/merge", { params: { path: { id } }, body: { method } })));
	}

	/**
	 * "Merge PRs" and "Merge and finish" of the Done bar: merges the project's pull requests and, with `close`, then
	 * closes it (`beforeClose` runs between the two). While it runs, `mergingOf(id)` says which step it is at, for the
	 * sidebar; whatever the outcome it is cleared at the end. True when every step it was asked for worked; otherwise
	 * `error` says why, as for `merge` and `close`.
	 */
	async mergeAndFinish(id: string, options: { close?: boolean; beforeClose?: () => void } = {}): Promise<boolean> {
		this.#setMerging(id, "merging");
		try {
			if (!(await this.merge(id))) return false;
			if (!options.close) return true;
			options.beforeClose?.();
			this.#setMerging(id, "finishing");
			return await this.close(id);
		} finally {
			this.#setMerging(id, null);
		}
	}

	// ── Merge queue ─────────────────────────────────────────────────────

	/**
	 * Queues Done projects for merge, in this order, at the end of the workspace's queue. Resolves to the projects the
	 * API skipped (with why), or null with `error` set. The rows show their place at once, from the API's answer.
	 */
	async enqueueMerge(ids: string[], options: QueueMergeOptions): Promise<{ containerId: string; reason: string }[] | null> {
		let skipped: { containerId: string; reason: string }[] | null = null;
		await this.#run(
			`queue:${ids[0] ?? ""}`,
			() => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue", { params: { path: { ws: this.workspaceId } }, body: { containerIds: ids, ...options } })),
			(result) => {
				skipped = result.skipped;
				this.#placeAll(ids, result.queue);
			},
		);
		return skipped;
	}

	/** Takes a project out of the merge queue. */
	dequeueMerge(id: string): Promise<boolean> {
		return this.#run(
			`dequeue:${id}`,
			() => unwrap(api.DELETE("/v1/workspaces/{ws}/merge-queue/{containerId}", { params: { path: { ws: this.workspaceId, containerId: id } } })),
			() => this.#patch(id, { mergeQueue: null }),
		);
	}

	/** Puts a project whose merge failed back at the end of the queue. */
	retryMerge(id: string): Promise<boolean> {
		return this.#run(
			`queue-retry:${id}`,
			() => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/{containerId}/retry", { params: { path: { ws: this.workspaceId, containerId: id } } })),
			(queue) => this.#placeAll([id], queue),
		);
	}

	/**
	 * Pauses (or resumes) the workspace's whole merge queue. The rows show it at once; the API announces it to
	 * everyone else.
	 */
	pauseMergeQueue(): Promise<boolean> {
		return this.#run(
			"queue-pause",
			() => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/pause", { params: { path: { ws: this.workspaceId } } })),
			() => this.#pausedQueue(true),
		);
	}

	resumeMergeQueue(): Promise<boolean> {
		return this.#run(
			"queue-resume",
			() => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/resume", { params: { path: { ws: this.workspaceId } } })),
			() => this.#pausedQueue(false),
		);
	}

	#pausedQueue(paused: boolean): void {
		for (const container of this.items) if (container.mergeQueue) this.#patch(container.id, { mergeQueue: { ...container.mergeQueue, paused } });
	}

	/**
	 * Closing or deleting a project that made monitors nobody merged: the API refuses (409 `unmerged_outputs`) until it
	 * is told what happens to them. The question is put here (`ContainerDialogs` draws it), and whoever asked to close
	 * or delete waits for the answer: `merge` or `delete` tries again with it, `null` gives up (`errorCode` is then
	 * `outputs_cancelled`).
	 */
	outputsQuestion = $state.raw<{ id: string; action: "close" | "remove"; message: string; answer: (choice: "merge" | "delete" | null) => void } | null>(null);

	async #withOutputs(id: string, action: "close" | "remove", attempt: (outputs?: "merge" | "delete") => Promise<boolean>): Promise<boolean> {
		if (await attempt()) return true;
		if (this.errorCode !== "unmerged_outputs") return false;
		const message = this.error ?? "This project made monitors that are not merged into the workspace.";
		const choice = await new Promise<"merge" | "delete" | null>((resolve) => (this.outputsQuestion = { id, action, message, answer: resolve }));
		this.outputsQuestion = null;
		if (!choice) {
			this.error = `Not ${action === "close" ? "closed" : "deleted"}: the monitors this project made are still unmerged.`;
			this.errorCode = "outputs_cancelled";
			return false;
		}
		return attempt(choice);
	}

	/**
	 * Deletes a container. Without `force` the API refuses to lose unpushed work (`errorCode` is then `unpushed_changes`).
	 * With unmerged monitors the person is asked first (`outputsQuestion`). The API answers once the project is marked
	 * deleting: it stays listed as such (`deletingAt`) while its files go, and leaves on the `deleted` event.
	 */
	remove(id: string, force = false): Promise<boolean> {
		return this.#withOutputs(id, "remove", (outputs) =>
			this.#run(
				`remove:${id}`,
				() => unwrap(api.DELETE("/v1/containers/{id}", { params: { path: { id }, query: { ...(force ? { force: "true" as const } : {}), ...(outputs ? { outputs } : {}) } } })),
				() => {
					this.#touch(id);
					this.#patch(id, { deletingAt: this.byId(id)?.deletingAt ?? new Date().toISOString(), agentState: "idle" });
					this.#logsSoon();
				},
			),
		);
	}

	/**
	 * Closes a container: it is archived and can be reopened. A running agent is stopped by the API as part of it.
	 * Without `force` the API refuses to drop worktree changes that are not on GitHub (`errorCode` is then `unpushed_changes`).
	 * With unmerged monitors the person is asked first (`outputsQuestion`).
	 */
	close(id: string, force = false, children?: "close" | "keep"): Promise<boolean> {
		return this.#withOutputs(id, "close", async (outputs) => {
			const done = await this.#act("close", id, () => unwrap(api.POST("/v1/containers/{id}/close", { params: { path: { id }, query: { ...(force ? { force: "true" as const } : {}), ...(outputs ? { outputs } : {}), ...(children ? { children } : {}) } } })));
			// Its sub-projects were closed with it, or moved up a level: read them again.
			if (done && this.childrenOf(id).length) void this.load();
			return done;
		});
	}

	/** The open sub-projects of a project, oldest first. */
	childrenOf(id: string): ContainerDto[] {
		return this.items.filter((container) => container.parentId === id);
	}

	/**
	 * Sub-projects of a project, made in one call and not started (no agent runs for any of them until someone opens
	 * one). Resolves to the projects made, or null with `error` set.
	 */
	async createChildren(parentId: string, items: { title: string; instructions: string }[]): Promise<ContainerDto[] | null> {
		let made: ContainerDto[] | null = null;
		await this.#run(`children:${parentId}`, () => unwrap(api.POST("/v1/containers/{id}/children", { params: { path: { id: parentId } }, body: { items, base: "parent" } })), (result) => {
			made = result.containers;
			for (const container of result.containers) this.#put(container);
		});
		if (made) void this.refresh(parentId);
		return made;
	}

	/** Moves a project under another (a sub-project), or back to the top level with null. */
	setParent(id: string, parentId: string | null): Promise<boolean> {
		return this.#act("parent", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { parentId } })));
	}

	/** Brings a closed container back: its directory, its worktrees and a frame on the canvas. */
	reopen(id: string): Promise<boolean> {
		return this.#act("reopen", id, () => unwrap(api.POST("/v1/containers/{id}/reopen", { params: { path: { id } } })));
	}

	/** Puts the conversation on the workspace canvas as a chat-log block (the one that is there when asked again). Resolves to the block's id, or null with `error` set. */
	async exportChatLog(id: string): Promise<string | null> {
		let blockId: string | null = null;
		await this.#run(
			`chatlog:${id}`,
			() => unwrap(api.POST("/v1/containers/{id}/chat-log-block", { params: { path: { id } } })),
			(container) => {
				blockId = container.chatLogBlockId;
				this.#touch(id);
				this.#put(container);
				this.#logsSoon();
			},
		);
		return blockId;
	}

	/** Copies workspace blocks (of a sheet other than the first, with `sheetId`) into the container's canvas and records the link. */
	link(id: string, blockIds: string[], sheetId: string | null = null): Promise<boolean> {
		return this.#run(`link:${id}`, () => unwrap(api.POST("/v1/containers/{id}/links", { params: { path: { id } }, body: { blockIds, ...(sheetId ? { sheetId } : {}) } })));
	}

	/** Links things into the project as anything is linked: each with everything it depends on (a doc and what it references), resolved by the API. */
	linkThings(id: string, context: ContextEntity[]): Promise<boolean> {
		return this.#run(`link:${id}`, () => unwrap(api.POST("/v1/containers/{id}/links", { params: { path: { id } }, body: { blockIds: [], context } })));
	}

	/** Takes given things out of the project again by their keys in its Context (a drop's Undo). */
	forget(id: string, keys: string[]): Promise<boolean> {
		return this.#run(`forget:${id}`, () => unwrap(api.POST("/v1/containers/{id}/context/forget", { params: { path: { id } }, body: { keys } })));
	}

	unlink(id: string, blockId: string): Promise<boolean> {
		return this.#run(`unlink:${id}`, () => unwrap(api.DELETE("/v1/containers/{id}/links/{block}", { params: { path: { id, block: blockId } } })));
	}

	/** Brings blocks edited in the container to their workspace originals, merged with the workspace's own changes. What cannot be merged goes to `onconflicts`. */
	syncBack(id: string, blockIds: string[], onconflicts?: (conflicts: { id: string; path: string }[]) => void): Promise<boolean> {
		return this.#run(
			`sync:${id}`,
			() => unwrap(api.POST("/v1/containers/{id}/sync-back", { params: { path: { id } }, body: { blockIds } })),
			(result) => onconflicts?.(result.conflicts.flatMap((conflict) => (conflict ? [conflict] : []))),
		);
	}

	/** Throws away edits made in the container: the workspace copies come back. */
	discardEdits(id: string, blockIds: string[]): Promise<boolean> {
		return this.#run(`discard:${id}`, () => unwrap(api.POST("/v1/containers/{id}/discard-edits", { params: { path: { id } }, body: { blockIds } })));
	}
}

const byAge = (a: ContainerDto, b: ContainerDto) => a.createdAt.localeCompare(b.createdAt);
const byClosed = (a: ContainerDto, b: ContainerDto) => (b.closedAt ?? "").localeCompare(a.closedAt ?? "");
