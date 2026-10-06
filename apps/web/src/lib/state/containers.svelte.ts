import type { components } from "@yard/shared/client";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import type { ContainerInfo } from "#lib/canvas/host.ts";
import { errorText } from "./nav.ts";

export { doneBar, prStage, type DoneAction, type DoneBar } from "#lib/container/done-bar.ts";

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

/** Header stages: Explore → Draft → Working → Done. */
export const STAGE_OF: Record<ContainerDto["status"], number> = { creating: 0, draft: 1, ready: 2, done: 3 };

/** How long events are gathered before one container is read again. */
const REFETCH_MS = 350;
const CHAT_LOG_MS = 600;

type PlanStep = ContainerDto["plan"][number];
/** A step's words. The agent's task list calls them `content`; the API has also sent them as `text`. */
const stepText = (step: PlanStep): string => ((step as { text?: string }).text ?? (step as { content?: string }).content ?? "").trim();

/**
 * What the agent is doing right now, as one line: the step it is on, else the task of its plan it works at,
 * else nothing. The spec page, the toolbar, the sidebar row and the canvas block all show this line.
 */
export function activityLine(container: ContainerDto): string | null {
	if (container.agentState !== "running") return null;
	if (container.activity?.text) return container.activity.text;
	const plan = container.plan ?? [];
	const at = plan.find((step) => step.status === "in_progress");
	return (at && stepText(at)) || null;
}

/** What the agent is doing, in the words the toolbar and the canvas block use. Null when it is idle. */
export function agentLine(container: ContainerDto): string | null {
	if (container.agentState !== "running") return null;
	const live = activityLine(container);
	if (container.status === "creating") return live ?? (container.flow === "direct" ? "setting up" : "agent writing spec.md");
	if (container.status === "done") return live ? `${live} · was done` : "agent working · was done";
	if (live) return live;
	if (container.status !== "ready") return "agent running";
	const plan = container.plan;
	if (plan.length === 0) return "agent running";
	const current = plan.findIndex((step) => step.status !== "completed");
	return `agent running · step ${Math.min(plan.length, (current < 0 ? plan.length - 1 : current) + 1)}/${plan.length}`;
}

/** How far a project's work is, for its row in the sidebar. */
export interface ContainerProgress {
	done: number;
	total: number;
	/** Whole percent done, 0–100. */
	percent: number;
	/** What is counted: the agent's own task list, or (without one) the criteria ticked in the spec. */
	source: "plan" | "criteria";
	/** The task the agent is on, while it works. */
	current: string | null;
}


/**
 * Progress of a project that is being worked on (or is done): the agent's task list as completed/total, falling back
 * to the spec's acceptance criteria when the agent keeps no list. Null when there is nothing to count yet.
 */
export function containerProgress(container: ContainerDto): ContainerProgress | null {
	if (container.status !== "ready" && container.status !== "done") return null;
	const plan = container.plan ?? [];
	if (plan.length > 0) {
		const done = plan.filter((step) => step.status === "completed").length;
		const working = container.agentState === "running";
		const at = plan.find((step) => step.status === "in_progress") ?? plan.find((step) => step.status !== "completed");
		return { done, total: plan.length, percent: Math.round((done / plan.length) * 100), source: "plan", current: working && at ? stepText(at) || null : null };
	}
	const { done, total } = container.criteria;
	if (total > 0) return { done: Math.min(done, total), total, percent: Math.round((Math.min(done, total) / total) * 100), source: "criteria", current: null };
	return null;
}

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
	error = $state<string | null>(null);
	errorCode = $state<string | null>(null);
	/**
	 * This person just set a container's agent to work from here: they created it (the agent drafts the spec),
	 * started the work, or retried. Not called for what other people or the agent itself do.
	 */
	onagentstart: ((container: ContainerDto) => void) | null = null;

	#disposed = false;
	#timers = new Map<string, ReturnType<typeof setTimeout>>();
	/** Bumped per container on every event, so a slow read cannot overwrite newer state. */
	#stamps = new Map<string, number>();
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
			agentState: container.agentState,
			direct: container.flow === "direct",
			additions: container.additions,
			deletions: container.deletions,
			worktrees: container.repos.filter((repo) => repo.mode === "worktree").length,
			specLine: container.status === "creating" ? (container.flow === "direct" ? "Setting up…" : container.activity?.writingSpec ? "Writing spec.md…" : "Reading the repositories…") : container.flow === "direct" && !container.criteria.total ? "no spec" : container.criteria.total ? `spec.md · ${container.criteria.done}/${container.criteria.total} criteria` : "spec.md",
		};
	}

	isBusy(id: string, action?: string): boolean {
		return this.busy !== null && (action ? this.busy === `${action}:${id}` : this.busy.endsWith(`:${id}`));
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
		try {
			const container = await unwrap(api.GET("/v1/containers/{id}", { params: { path: { id } } }));
			if (this.#disposed) return;
			// Something happened while this was in flight: what came back may already be old.
			if ((this.#stamps.get(id) ?? 0) !== stamp) return this.#soon(id);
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

	/** An event on the workspace channel. */
	handle(name: string, payload: unknown): void {
		if (this.#disposed) return;
		if (name === "container.status") {
			const event = payload as { containerId: string; status: ContainerDto["status"]; agentState: ContainerDto["agentState"]; error: string | null; activity?: ContainerDto["activity"]; tick?: boolean; deleted?: boolean; closed?: boolean };
			if (event.tick) {
				// Only the live line moved: nothing is read again.
				this.#patch(event.containerId, { activity: event.activity ?? null });
				return;
			}
			this.#touch(event.containerId);
			if (event.deleted) {
				this.#drop(event.containerId);
				if (this.closed.some((item) => item.id === event.containerId)) this.closed = this.closed.filter((item) => item.id !== event.containerId);
				this.#logsSoon();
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
			if (this.#patch(event.containerId, { status: event.status, agentState: event.agentState, error: event.error, ...(event.activity !== undefined ? { activity: event.activity } : {}) })) this.#soon(event.containerId);
			else void this.load();
			this.#logsSoon();
		} else if (name === "container.plan") {
			const event = payload as { containerId: string; plan: ContainerDto["plan"] };
			this.#patch(event.containerId, { plan: event.plan });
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
			this.#touch(id);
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
				this.onagentstart?.(container);
			},
		);
		return created;
	}

	rename(id: string, title: string): Promise<boolean> {
		return this.#act("rename", id, () => unwrap(api.PATCH("/v1/containers/{id}", { params: { path: { id } }, body: { title } })));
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

	markDone(id: string): Promise<boolean> {
		return this.#act("done", id, () => unwrap(api.POST("/v1/containers/{id}/done", { params: { path: { id } } })));
	}

	push(id: string): Promise<boolean> {
		return this.#act("push", id, () => unwrap(api.POST("/v1/containers/{id}/push", { params: { path: { id } } })));
	}

	openPrs(id: string, input: { title?: string; body?: string } = {}): Promise<boolean> {
		return this.#act("prs", id, () => unwrap(api.POST("/v1/containers/{id}/prs", { params: { path: { id } }, body: input })));
	}

	merge(id: string, method: "merge" | "squash" | "rebase" = "squash"): Promise<boolean> {
		return this.#act("merge", id, () => unwrap(api.POST("/v1/containers/{id}/merge", { params: { path: { id } }, body: { method } })));
	}

	// ── Merge queue ─────────────────────────────────────────────────────

	/**
	 * Queues Done projects for merge, in this order, at the end of the workspace's queue. Resolves to the projects the
	 * API skipped (with why), or null with `error` set. The rows show their place once the API announces it.
	 */
	async enqueueMerge(ids: string[], options: { method: "merge" | "squash" | "rebase"; closeAfter: boolean }): Promise<{ containerId: string; reason: string }[] | null> {
		let skipped: { containerId: string; reason: string }[] | null = null;
		await this.#run(
			`queue:${ids[0] ?? ""}`,
			() => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue", { params: { path: { ws: this.workspaceId } }, body: { containerIds: ids, ...options } })),
			(result) => {
				skipped = result.skipped;
				for (const id of ids) this.#soon(id);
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
		return this.#run(`queue-retry:${id}`, () => unwrap(api.POST("/v1/workspaces/{ws}/merge-queue/{containerId}/retry", { params: { path: { ws: this.workspaceId, containerId: id } } })), () => this.#soon(id));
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

	/** Deletes a container. Without `force` the API refuses to lose unpushed work (`errorCode` is then `unpushed_changes`). */
	remove(id: string, force = false): Promise<boolean> {
		return this.#run(
			`remove:${id}`,
			() => unwrap(api.DELETE("/v1/containers/{id}", { params: { path: { id }, query: force ? { force: "true" } : {} } })),
			() => {
				this.#touch(id);
				this.#drop(id);
				this.#logsSoon();
			},
		);
	}

	/**
	 * Closes a container: it is archived and can be reopened. A running agent is stopped by the API as part of it.
	 * Without `force` the API refuses to drop worktree changes that are not on GitHub (`errorCode` is then `unpushed_changes`).
	 */
	close(id: string, force = false): Promise<boolean> {
		return this.#act("close", id, () => unwrap(api.POST("/v1/containers/{id}/close", { params: { path: { id }, query: force ? { force: "true" } : {} } })));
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
