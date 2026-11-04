/**
 * Agents working together: asking another agent, its answer sent on or dismissed, proposed steps started as child
 * threads, a held message given to an agent, a thread stopped. The only place that calls those routes.
 */
import type { components } from "@yard/shared/client";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export type StepRun = components["schemas"]["ChatStepRun"];

export class Together {
	busy = $state<string | null>(null);
	/** A message's steps as edited, until they are started. */
	drafts = $state.raw<Record<string, StepRun[]>>({});
	/** The message "Ask another agent" was pressed on, the agent picked, and the question being written. */
	asking = $state<{ messageId: string; seq: number; agentId: string; text: string } | null>(null);

	constructor(private readonly toast: (text: string, tone?: "default" | "error") => void) {}

	async #run(key: string, work: () => Promise<unknown>): Promise<boolean> {
		this.busy = key;
		try {
			await work();
			return true;
		} catch (err) {
			this.toast(errorText(err), "error");
			return false;
		} finally {
			if (this.busy === key) this.busy = null;
		}
	}

	stepsOf(messageId: string, steps: StepRun[]): StepRun[] {
		return this.drafts[messageId] ?? steps;
	}

	editSteps(messageId: string, steps: StepRun[]): void {
		this.drafts = { ...this.drafts, [messageId]: steps };
	}

	async startSteps(chatId: string, messageId: string, steps: StepRun[]): Promise<void> {
		const body = { messageId, steps: steps.filter((step) => step.state === "proposed").map((step) => ({ id: step.id, title: step.title, task: step.task || step.title, ...(step.rule ? { rule: step.rule } : {}), ...(step.agent ? { agent: step.agent } : {}), ...(step.after?.length ? { after: step.after } : {}) })) };
		if (await this.#run(`steps:${messageId}`, () => unwrap(api.POST("/v1/chats/{id}/steps/start", { params: { path: { id: chatId } }, body })))) {
			const { [messageId]: _started, ...rest } = this.drafts;
			this.drafts = rest;
		}
	}

	async ask(chatId: string): Promise<void> {
		const asking = this.asking;
		if (!asking || !asking.text.trim()) return;
		const body = { text: asking.text.trim(), sourceSeq: asking.seq, agentId: asking.agentId };
		if (await this.#run("ask", () => unwrap(api.POST("/v1/chats/{id}/second-opinions", { params: { path: { id: chatId } }, body })))) this.asking = null;
	}

	send(chatId: string, child: string): Promise<boolean> {
		return this.#run(`send:${child}`, () => unwrap(api.POST("/v1/chats/{id}/second-opinions/{child}/send", { params: { path: { id: chatId, child } }, body: {} })));
	}

	followUp(chatId: string, child: string, text: string): Promise<boolean> {
		return this.#run(`follow:${child}`, () => unwrap(api.POST("/v1/chats/{id}/second-opinions/{child}/follow-up", { params: { path: { id: chatId, child } }, body: { text } })));
	}

	dismiss(chatId: string, child: string): Promise<boolean> {
		return this.#run(`dismiss:${child}`, () => unwrap(api.POST("/v1/chats/{id}/second-opinions/{child}/dismiss", { params: { path: { id: chatId, child } } })));
	}

	chooseHeld(chatId: string, agentId: string): Promise<boolean> {
		return this.#run("held", () => unwrap(api.POST("/v1/chats/{id}/held/choose", { params: { path: { id: chatId } }, body: { agentId } })));
	}

	stop(chatId: string): Promise<boolean> {
		return this.#run(`stop:${chatId}`, () => unwrap(api.POST("/v1/chats/{id}/cancel", { params: { path: { id: chatId } } })));
	}
}
