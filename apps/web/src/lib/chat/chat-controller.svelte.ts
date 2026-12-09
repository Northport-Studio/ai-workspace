import { type ChatQuestion, DECIDE_FOR_ME, formatAnswers } from "@yard/shared/chat";
import type { ConversationRange } from "@yard/shared/entity";
import { api, ApiRequestError, unwrap } from "#lib/api.ts";
import { toasts } from "#lib/state/toasts.svelte.ts";
import { contextFields, sendContext } from "./send-context.ts";
import { ChatTurns } from "./chat-turns.svelte.ts";
import { FORK_START, problemOf, type AgentChoice, type ChatAddedItem, type ChatContextBlock, type ChatDroppedDoc, type ChatDto, type QuestionAnswers, type SendOptions } from "./chat-model.ts";

/**
 * One chat with an agent: its messages, what is queued, the reply being
 * written, and the composer's unsent state. Kept up to date by the realtime
 * events the registry hands it. Actions report success as a boolean.
 */
export class ChatController extends ChatTurns {

	setAnswer(questionId: string, value: string | string[]): void {
		this.answers = { ...this.answers, [questionId]: value };
	}

	/** What was attached to each question (or `NOTE_ATTACHMENTS`): files, and things dragged in, sent with the answers. */
	questionFiles = $state.raw<Record<string, { id: string; label: string }[]>>({});

	/** Files for one question: they go with the next message, and the answer says which question they are for. */
	attachToQuestion(question: string, files: File[]): void {
		const before = new Set(this.attachments.map((file) => file.id));
		this.attach(files);
		const added = this.attachments.filter((file) => !before.has(file.id)).map((file) => ({ id: file.id, label: file.name }));
		this.questionFiles = { ...this.questionFiles, [question]: [...(this.questionFiles[question] ?? []), ...added] };
	}

	/** Something dragged onto a question: the caller has put it in the message's context, and the answer says what for. */
	noteOnQuestion(question: string, items: { id: string; label: string }[]): void {
		this.questionFiles = { ...this.questionFiles, [question]: [...(this.questionFiles[question] ?? []), ...items] };
	}

	removeFromQuestion(question: string, id: string): void {
		this.questionFiles = { ...this.questionFiles, [question]: (this.questionFiles[question] ?? []).filter((item) => item.id !== id) };
		if (this.attachments.some((file) => file.id === id)) this.files.remove(id);
		else this.removeContext(id);
	}

	setNote(value: string): void {
		this.note = value;
	}

	/** "Decide for me": every question the agent recommended an option for takes that option, and the note says it was left to the agent. */
	decideForMe(questions: ChatQuestion[]): void {
		const answers = { ...this.answers };
		for (const q of questions) if (q.recommended) answers[q.id] = q.recommended;
		this.answers = answers;
		this.note = [this.note.trim(), `${DECIDE_FOR_ME}: I take your recommendation. Write it down as recommended.`].filter(Boolean).join("\n\n");
	}

	/** Sends the filled-in form back to the agent as an ordinary message. */
	async answer(questions: ChatQuestion[], answers: QuestionAnswers = this.answers, options: SendOptions = {}, note: string = this.note): Promise<boolean> {
		if (this.answering) return false;
		// Someone else's chat: the answers go to a chat of this person's own, started from a summary, once they confirm.
		if (this.othersChat) {
			this.forkAsk = { owner: this.owner?.name ?? "Someone", kind: "answer", choice: { provider: options.provider, model: options.model, effort: options.effort }, text: formatAnswers(questions, answers, note) };
			return false;
		}
		const asked = this.openQuestions?.id ?? null;
		this.answering = true;
		this.answeredFor = asked;
		try {
			const named = Object.fromEntries(Object.entries(this.questionFiles).map(([id, items]) => [id, items.map((item) => item.label)]));
			const ok = await this.send(formatAnswers(questions, answers, note, named), options);
			if (ok) this.questionFiles = {};
			if (!ok) this.answeredFor = null;
			// The user message may have arrived before the request returned.
			else if (this.openQuestions?.id !== asked) {
				this.answeredFor = null;
				this.answers = {};
				this.note = "";
			}
			return ok;
		} finally {
			this.answering = false;
		}
	}

	// ── Composer ────────────────────────────────────────────────────────


	setContext(blocks: ChatContextBlock[]): void {
		this.context = blocks;
	}

	removeContext(blockId: string): void {
		this.context = this.context.filter((block) => block.id !== blockId);
		this.monitors = this.monitors.filter((monitor) => monitor.id !== blockId);
		this.added = this.added.filter((item) => item.id !== blockId);
		this.dropped = this.dropped.filter((item) => item.id !== blockId);
	}

	/** Blocks dropped on the composer: context of the next message, once each. */
	addContext(blocks: ChatContextBlock[]): void {
		this.context = [...this.context, ...blocks.filter((block, at) => !this.context.some((have) => have.id === block.id) && blocks.findIndex((other) => other.id === block.id) === at)];
	}

	/** Docs and canvas tabs dropped on the composer: context of the next message only, once each. */
	addDropped(items: ChatDroppedDoc[]): void {
		this.dropped = [...this.dropped, ...items.filter((item, at) => !this.dropped.some((have) => have.id === item.id) && items.findIndex((other) => other.id === item.id) === at)];
	}

	/** A dropped conversation's messages were chosen: its range, and how many messages that is. */
	setDroppedRange(id: string, range: ConversationRange, size: number): void {
		this.dropped = this.dropped.map((item) => (item.id === id ? { ...item, range, size } : item));
	}

	/** Something was linked to the project from this chat: a chip until the next message, which names it as newly added. */
	addLinked(items: ChatAddedItem[]): void {
		this.added = [...this.added, ...items.filter((item) => !this.added.some((have) => have.id === item.id))];
	}

	/** Uploads files into the workspace as attachments of the next message. */
	attach(files: File[]): void {
		this.files.attach(files);
	}

	/** Files already in the box (picked in the explorer, or named with @): attached as they are, nothing is uploaded. */
	addPaths(entries: { name: string; path: string }[]): void {
		this.files.addPaths(entries);
	}


	dismissProblem(): void {
		this.problem = null;
	}

	/**
	 * "Start my own chat" on someone else's chat: the message being written goes to a new chat of this person's own,
	 * which quotes this one, after they confirm (`confirmFork`).
	 */
	startOwn(choice: AgentChoice = {}): void {
		if (this.mine) return;
		this.forkAsk = { owner: this.owner?.name ?? "Someone", kind: "draft", choice };
	}

	cancelFork(): void {
		this.forkAsk = null;
	}

	/**
	 * "Start my chat": a new chat of this person's own, quoting this one, with the message sent there (or, with none, a
	 * line asking the agent to take the context in). Answers to the agent's questions go through `continueInNew`
	 * instead. This chat is left as it was; the composer here empties, and the host shows the new chat.
	 */
	async confirmFork(): Promise<boolean> {
		const ask = this.forkAsk;
		if (!ask || !this.id || this.forking || this.continuing) return false;
		if (ask.kind === "answer") {
			const ok = await this.continueInNew(ask.choice, ask.text);
			this.forkAsk = null;
			if (ok) {
				this.answers = {};
				this.note = "";
			}
			return ok;
		}
		const files = this.attachments;
		const text = this.draft.trim() || (files.length ? `See the attached ${files.length === 1 ? "file" : "files"}.` : FORK_START);
		this.forking = true;
		this.problem = null;
		try {
			const chat = await this.#fork(text, ask.choice, files.flatMap((file) => (file.path ? [file.path] : [])));
			this.forkAsk = null;
			this.draft = "";
			this.files.clear();
			this.host.forked?.(chat);
			return true;
		} catch (err) {
			this.forkAsk = null;
			this.problem = problemOf(err);
			return false;
		} finally {
			this.forking = false;
		}
	}

	/**
	 * "Summarize and continue in a new chat" on someone else's chat: this person's agent summarizes it, on their own
	 * account, into a new chat of theirs that starts from the summary; `text` is sent there after it. An agent that
	 * cannot write the summary (`agent_unsupported`: Codex, Cursor) gets the plain fork instead, which quotes this chat.
	 */
	async continueInNew(choice: AgentChoice = {}, text?: string): Promise<boolean> {
		if (!this.id || this.continuing || this.forking) return false;
		this.continuing = true;
		this.problem = null;
		try {
			const { chat } = await unwrap(
				api.POST("/v1/chats/{id}/continue", {
					params: { path: { id: this.id } },
					body: { ...(text?.trim() ? { text: text.trim() } : {}), provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined },
				}),
			);
			this.host.forked?.(chat);
			return true;
		} catch (err) {
			if (!(err instanceof ApiRequestError) || err.code !== "agent_unsupported") {
				this.problem = problemOf(err);
				return false;
			}
			try {
				const chat = await this.#fork(text?.trim() || FORK_START, choice, []);
				toasts.show("Your agent cannot write a summary, so your new chat quotes this one instead.");
				this.host.forked?.(chat);
				return true;
			} catch (failed) {
				this.problem = problemOf(failed);
				return false;
			}
		} finally {
			this.continuing = false;
		}
	}

	/** A new chat of this person's own that quotes this one as text, with `text` sent there. */
	async #fork(text: string, choice: AgentChoice, attachments: string[]): Promise<ChatDto> {
		const { chat } = await unwrap(
			api.POST("/v1/chats/{id}/fork", {
				params: { path: { id: this.id! } },
				body: { text, ...contextFields(sendContext(this.context.map((block) => ({ kind: "block", id: block.id, label: block.label, ...(block.sheetId !== undefined ? { sheetId: block.sheetId } : {}) })))), attachments, provider: choice.provider, model: choice.model || undefined, effort: choice.effort || undefined },
			}),
		);
		return chat;
	}

}
