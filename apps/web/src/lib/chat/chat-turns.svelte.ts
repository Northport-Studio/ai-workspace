import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { sendContext } from "./send-context.ts";
import { chatContextRefs } from "./context-size.svelte.ts";
import { ChatBase } from "./chat-base.svelte.ts";
import { emptyLive, problemOf, terminalRefusal, type AgentChoice, type ChatActivityDto, type ChatQueueItemDto, type ChatSubagentDto, type QueueEntry, type SendOptions, type SubmitChoice } from "./chat-model.ts";

let counter = 0;

/** Sending, the queue, the turn and the terminal session. */
export class ChatTurns extends ChatBase {
	// ── Actions ─────────────────────────────────────────────────────────

	/** Queues a message. It shows in the queue at once and starts when the agent is free. */
	async send(text: string, options: SendOptions = {}): Promise<boolean> {
		return (await this.#send(text, options)) !== null;
	}

	/**
	 * `send`, then straight into the running turn (a board's doc composer, whose text is not this chat's draft). True
	 * once it is queued: when the turn cannot take it now, it stays queued and runs next.
	 */
	async sendAndSteer(text: string, options: SendOptions = {}): Promise<boolean> {
		const item = await this.#send(text, options);
		if (!item) return false;
		await this.steer(item.id);
		return true;
	}

	/** `send`, answering with the queued item (null when it was not queued). */
	async #send(text: string, options: SendOptions): Promise<ChatQueueItemDto | null> {
		const body = text.trim();
		if (!body) return null;
		if (!this.id && !(await this.load())) {
			this.problem = { code: "error", message: this.error ?? "The chat could not be loaded." };
			return null;
		}
		const user = this.host.user();
		const entry: QueueEntry = { id: `pending-${++counter}`, text: body, author: { id: user.id, name: user.name }, pending: true, held: false, steerable: false, steering: false, editable: false };
		// Into a terminal session it is typed at once: it never waits, so it is not shown as waiting either.
		const typed = this.inTerminal;
		if (!typed) this.pending = [...this.pending, entry];
		this.problem = null;
		try {
			const item = await unwrap(
				api.POST("/v1/chats/{id}/messages", {
					params: { path: { id: this.id! } },
					body: { text: body, ...(options.context?.length ? { context: options.context } : {}), ...(options.contextPaths?.length ? { contextPaths: options.contextPaths } : {}), sheetId: options.sheetId !== undefined ? options.sheetId : (this.host.sheetId?.() ?? null), ...(options.monitorIds?.length ? { monitorIds: options.monitorIds } : {}), ...(options.draftMonitors ? { draftMonitors: options.draftMonitors } : {}), ...(this.host.place?.() && !this.containerId ? { place: this.host.place() } : {}), ...(this.host.location?.() && !this.containerId ? { location: this.host.location()! } : {}), ...(options.docId ? { docId: options.docId } : {}), ...(options.prototypePrefs ? { prototypePrefs: options.prototypePrefs } : {}), ...(options.added && this.containerId ? { added: options.added } : {}), ...(options.commentThreads?.length && this.containerId ? { commentThreads: options.commentThreads } : {}), ...(!this.containerId ? (this.host.stats?.() ?? {}) : {}), ...(this.containerId && this.host.reviewChanges?.().length ? { reviewChanges: this.host.reviewChanges() } : {}), attachments: options.attachments ?? [], provider: options.provider, model: options.model || undefined, effort: options.effort || undefined },
				}),
			);
			this.pending = this.pending.filter((pending) => pending.id !== entry.id);
			if (this.withdrawn.delete(entry.id)) {
				void this.unqueue(item.id);
				return null;
			}
			// Typed into the terminal: it is in the conversation already (or about to be), not in the queue.
			if (typed || this.inTerminal) return item;
			// The socket usually says so first. When it has not yet, show the item until it does.
			if (!this.seen.has(item.id)) {
				this.seen.add(item.id);
				this.serverQueue = [...this.serverQueue, item];
			}
			return item;
		} catch (err) {
			this.pending = this.pending.filter((pending) => pending.id !== entry.id);
			this.withdrawn.delete(entry.id);
			this.problem = problemOf(err);
			if (this.problem.code === "container_deleted") this.deleted = true;
			return null;
		}
	}

	/** Sends what is in the composer with the chosen agent. The draft comes back if the send is refused. */
	async submit(choice: SubmitChoice = {}): Promise<boolean> {
		if (this.editing) return this.saveEdit();
		return (await this.#submit(choice)) !== null;
	}

	/**
	 * Sends what is in the composer straight into the running turn: it is queued, then steered. When the turn cannot
	 * take it now, it stays queued and runs next.
	 */
	async steerDraft(choice: SubmitChoice = {}): Promise<boolean> {
		const item = await this.#submit(choice);
		return item ? this.steer(item.id) : false;
	}

	/** "Edit" on a queued message: its words go into the composer, and Send saves them in its place in the queue. */
	editQueued(itemId: string): void {
		const item = this.serverQueue.find((entry) => entry.id === itemId);
		if (!item?.editable) return;
		this.editing = { id: itemId, put: this.editing ? this.editing.put : this.draft };
		this.draft = item.text;
	}


	/** Leaves the edit: the queued message stays as it was, and what was typed before is back in the composer. */
	cancelEdit(): void {
		if (!this.editing) return;
		this.draft = this.editing.put;
		this.editing = null;
	}

	/** Saves the composer's text into the queued message being edited. False when it was taken meanwhile: the text stays to be sent anew. */
	async saveEdit(): Promise<boolean> {
		const editing = this.editing;
		const text = this.draft.trim();
		if (!editing || !text || !this.id) return false;
		try {
			const item = await unwrap(api.PATCH("/v1/chats/{id}/queue/{item}", { params: { path: { id: this.id, item: editing.id } }, body: { text } }));
			this.serverQueue = this.serverQueue.map((entry) => (entry.id === item.id ? item : entry));
			if (this.editing?.id === editing.id) {
				this.draft = editing.put;
				this.editing = null;
			}
			return true;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 409 && err.code === "queue_item_taken") {
				// Too late: the edit becomes a message of its own to send, if the person wants to.
				this.editing = null;
				toasts.show("That message already went to the agent. Your edit is in the box: send it as a new message.");
			} else toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** `submit`, answering with the queued item (null when nothing was queued). */
	async #submit(choice: SubmitChoice): Promise<ChatQueueItemDto | null> {
		if (this.uploading) {
			toasts.show("Wait for the upload to finish.");
			return null;
		}
		// Someone else's chat is written in as it is: the turn runs on this person's own agent account, which gets the
		// messages so far as context. "Start my own chat" (`startOwn`) makes a separate one instead.
		const draft = this.draft;
		const files = this.attachments;
		const text = draft.trim() || (files.length ? `See the attached ${files.length === 1 ? "file" : "files"}.` : "");
		if (!text) return null;
		const monitors = this.monitors;
		const added = this.added;
		const dropped = this.dropped;
		this.draft = "";
		this.attachments = [];
		this.monitors = [];
		this.added = [];
		this.dropped = [];
		// Blocks picked here, blocks of other tabs, and what was dropped on the composer: things, read with what they depend on.
		const given = sendContext(
			chatContextRefs({ context: this.context, monitors, dropped }).map((one) => one.ref),
			files.flatMap((file) => (file.path ? [file.path] : [])),
		);
		const newly = added.length ? { blockIds: added.flatMap((a) => (a.kind === "block" ? [a.id] : [])), repos: added.flatMap((a) => (a.kind === "repository" ? [a.name ?? a.label] : [])) } : undefined;
		const item = await this.#send(text, { ...choice, ...(newly ? { added: newly } : {}), ...given, attachments: files.flatMap((file) => (file.path ? [file.path] : [])) });
		if (!item && this.problem) {
			if (!this.draft) this.draft = draft;
			if (!this.monitors.length) this.monitors = monitors;
			if (!this.added.length) this.added = added;
			if (!this.dropped.length) this.dropped = dropped;
			this.attachments = [...files, ...this.attachments];
		} else this.files.release(files);
		return item;
	}

	/** The turn that waits in the runner's queue is being started ahead of it. */
	startingNow = $state(false);
	/** Start now was pressed while the turn waits for the runner's load: the warning is up, waiting for a yes. */
	confirmingStart = $state(false);

	/**
	 * Starts the turn that waits in the runner's queue now, over the runner's limit. While it waits for the runner's
	 * load, the first press only raises the warning; `confirmed` is the person's yes to it.
	 */
	async startNow(confirmed = false): Promise<boolean> {
		if (!this.id || this.startingNow) return false;
		if (this.live?.queuedReason === "load" && !confirmed) {
			this.confirmingStart = true;
			return false;
		}
		this.confirmingStart = false;
		this.startingNow = true;
		try {
			const { started } = await unwrap(api.POST("/v1/chats/{id}/start-now", { params: { path: { id: this.id }, query: confirmed ? { confirmLoad: "true" } : {} } }));
			return started;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.startingNow = false;
		}
	}

	/** The failed turn, or the messages held for AI usage, are being sent again. */
	retrying = $state(false);
	resuming = $state(false);
	/** The turn the runner going offline cut off is being carried on. */
	resumingTurn = $state(false);

	/**
	 * Carries on the turn the runner going offline cut off: the agent picks up where it left off; nothing is sent again.
	 * While the runner is offline it waits in the queue and starts when the runner is back.
	 */
	async resumeInterrupted(): Promise<boolean> {
		if (!this.id || this.resumingTurn) return false;
		this.resumingTurn = true;
		try {
			const { queue } = await unwrap(api.POST("/v1/chats/{id}/resume", { params: { path: { id: this.id } } }));
			for (const item of queue) this.seen.add(item.id);
			this.serverQueue = queue;
			this.editedGone();
			if (this.status === "error") this.status = "idle";
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.resumingTurn = false;
		}
	}

	/** Sends again what the last turn was asked, after it ended in an error. */
	async retry(): Promise<boolean> {
		if (!this.id || this.retrying) return false;
		this.retrying = true;
		try {
			await unwrap(api.POST("/v1/chats/{id}/retry", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.retrying = false;
		}
	}

	/** Usage is available again: the messages held for the agent account go back into the queue. */
	async resumeUsage(): Promise<boolean> {
		if (!this.id || this.resuming) return false;
		this.resuming = true;
		try {
			await unwrap(api.POST("/v1/chats/{id}/resume-usage", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.resuming = false;
		}
	}

	/** Stops the running turn. */
	async stop(): Promise<boolean> {
		if (!this.id || this.stopping) return false;
		this.stopping = true;
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: this.id } } }));
			// The status event clears `stopping`; when nothing was running there will be none. A terminal session's CLI
			// is interrupted and goes on, so its status stays.
			if (!stopped || this.inTerminal) this.stopping = false;
			return stopped;
		} catch (err) {
			this.stopping = false;
			toasts.show(errorText(err), "error");
			return false;
		}
	}


	/** The terminal asked for after the running turn: it, once the session is open, or null when it did not open. */
	#terminalWait: Promise<string | null> | null = null;

	#untilTerminal(): Promise<string | null> {
		this.#terminalWait ??= new Promise<string | null>((resolve) => {
			const check = () => {
				const opened = this.status === "terminal" && this.terminalId ? this.terminalId : null;
				if (!opened && (this.terminalPending || this.status === "terminal")) return;
				this.statusWaiters = this.statusWaiters.filter((waiter) => waiter !== check);
				this.#terminalWait = null;
				resolve(opened);
			};
			this.statusWaiters = [...this.statusWaiters, check];
			check();
		});
		return this.#terminalWait;
	}

	/**
	 * "Open in terminal": the chat's agent as its own CLI in a terminal session, on the chosen agent. Answers the
	 * terminal to attach to, or null. While a turn runs nothing is stopped: the session opens once the turn is over
	 * (`terminalPending`), and the answer waits for it.
	 */
	async openTerminal(choice: AgentChoice = {}, size?: { cols: number; rows: number }): Promise<string | null> {
		if (!this.id || this.openingTerminal) return null;
		if (this.inTerminal && this.terminalId) return this.terminalId;
		if (this.terminalPending && this.#terminalWait) return this.#terminalWait;
		this.openingTerminal = true;
		let terminalId: string | null;
		try {
			({ terminalId } = await unwrap(
				api.POST("/v1/chats/{id}/terminal", { params: { path: { id: this.id } }, body: { ...(size ? { cols: size.cols, rows: size.rows } : {}), provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined } }),
			));
		} catch (err) {
			toasts.show(terminalRefusal(err), "error");
			return null;
		} finally {
			this.openingTerminal = false;
		}
		if (!terminalId) {
			// The turn goes on; the status event usually says so first.
			this.terminalPending = true;
			return this.#untilTerminal();
		}
		this.terminalId = terminalId;
		if (!this.inTerminal) {
			// The status event usually says so first.
			this.status = "terminal";
			this.live ??= emptyLive();
		}
		return terminalId;
	}

	/** "End": the agent's CLI is hung up on; the chat says so, and the next message carries the conversation on. */
	async endTerminal(): Promise<boolean> {
		if (!this.id || this.endingTerminal) return false;
		this.endingTerminal = true;
		try {
			const { ended } = await unwrap(api.DELETE("/v1/chats/{id}/terminal", { params: { path: { id: this.id } } }));
			// The status event clears `endingTerminal`; with nothing to end there is none.
			if (!ended) this.endingTerminal = false;
			return ended;
		} catch (err) {
			this.endingTerminal = false;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** Stops one subagent of the running turn; the turn goes on. It shows as stopping until its status changes. */
	async stopSubagent(subagentId: string): Promise<boolean> {
		if (!this.id || this.stoppingSubagents.includes(subagentId)) return false;
		this.stoppingSubagents = [...this.stoppingSubagents, subagentId];
		const done = () => (this.stoppingSubagents = this.stoppingSubagents.filter((id) => id !== subagentId));
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/subagents/{subagentId}/stop", { params: { path: { id: this.id, subagentId } } }));
			if (!stopped) done();
			return stopped;
		} catch {
			done();
			return false;
		}
	}

	/** Stops one process the agent left running; the others go on. It shows as stopping until its state changes. */
	async stopBackground(processId: string): Promise<boolean> {
		if (!this.id || this.stoppingBackground.includes(processId)) return false;
		this.stoppingBackground = [...this.stoppingBackground, processId];
		const done = () => (this.stoppingBackground = this.stoppingBackground.filter((id) => id !== processId));
		try {
			const { stopped } = await unwrap(api.POST("/v1/chats/{id}/background/{processId}/stop", { params: { path: { id: this.id, processId } } }));
			if (!stopped) done();
			return stopped;
		} catch (err) {
			done();
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/** The agents of this chat that have ended (done, failed or stopped), oldest first: the loaded messages', then the live turn's. */
	get completedSubagents(): ChatSubagentDto[] {
		return [...this.messages.flatMap((message) => message.subagents ?? []), ...(this.live?.subagents ?? [])].filter((s) => s.status !== "running");
	}

	/** A subagent of the live turn or of a message, with its own steps; null when it is in neither. */
	subagent(subagentId: string): { subagent: ChatSubagentDto; steps: ChatActivityDto[]; live: boolean } | null {
		const live = this.live?.subagents.find((s) => s.id === subagentId);
		if (live) return { subagent: live, steps: this.live!.activity.filter((step) => step.parent === subagentId), live: true };
		for (let i = this.messages.length - 1; i >= 0; i--) {
			const message = this.messages[i]!;
			const found = message.subagents?.find((s) => s.id === subagentId);
			if (found) return { subagent: found, steps: message.activity.filter((step) => step.parent === subagentId), live: false };
		}
		return null;
	}

	/** Takes a waiting message back. */
	async unqueue(itemId: string): Promise<boolean> {
		if (this.editing?.id === itemId) this.cancelEdit();
		if (this.pending.some((pending) => pending.id === itemId)) {
			// Not on the server yet: it is removed there as soon as it arrives.
			this.withdrawn.add(itemId);
			this.pending = this.pending.filter((pending) => pending.id !== itemId);
			return true;
		}
		if (!this.id) return false;
		const before = this.serverQueue;
		this.serverQueue = before.filter((item) => item.id !== itemId);
		try {
			await unwrap(api.DELETE("/v1/chats/{id}/queue/{item}", { params: { path: { id: this.id, item: itemId } } }));
			return true;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) {
				toasts.show("That message has already started.");
				return false;
			}
			// Still waiting as far as this tab knows: put it back.
			if (!this.serverQueue.some((item) => item.id === itemId) && before.some((item) => item.id === itemId)) this.serverQueue = before;
			toasts.show(errorText(err), "error");
			return false;
		}
	}

	/**
	 * Pushes a waiting message into the running turn: the agent reads it at its next step, without stopping. When the
	 * runner cannot take it now, it stays queued and runs next, and a toast says so.
	 */
	async steer(itemId: string): Promise<boolean> {
		if (!this.id || this.steering.includes(itemId)) return false;
		this.steering = [...this.steering, itemId];
		try {
			const { steered } = await unwrap(api.POST("/v1/chats/{id}/queue/{item}/steer", { params: { path: { id: this.id, item: itemId } } }));
			if (!steered) toasts.show("The agent could not take it now; it stays queued.");
			return steered;
		} catch (err) {
			if (err instanceof ApiRequestError && err.status === 404) toasts.show("That message has already started.");
			else if (err instanceof ApiRequestError && err.code === "cannot_steer") toasts.show(`${err.message || "It cannot go into this turn."} It stays queued.`);
			else toasts.show(errorText(err), "error");
			return false;
		} finally {
			this.steering = this.steering.filter((id) => id !== itemId);
		}
	}

	/** Takes back every waiting message this person may remove: their own, or everyone's with `anyone` (owners). */
	async clearQueue(anyone = false): Promise<boolean> {
		for (const pending of this.pending) this.withdrawn.add(pending.id);
		this.pending = [];
		if (!this.id) return true;
		const me = this.host.user().id;
		const before = this.serverQueue;
		const kept = before.filter((item) => !anyone && item.author.id !== me);
		this.serverQueue = kept;
		try {
			await unwrap(api.DELETE("/v1/chats/{id}/queue", { params: { path: { id: this.id } } }));
			return true;
		} catch (err) {
			// Nothing was removed: show what is still waiting, unless the server has said otherwise since.
			if (this.serverQueue === kept) this.serverQueue = before;
			toasts.show(errorText(err), "error");
			return false;
		}
	}
}
