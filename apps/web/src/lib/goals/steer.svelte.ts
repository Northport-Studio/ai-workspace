/**
 * A goal's Steer box: the same composer as every chat, writing to the goal's agent. What is typed, attached or dropped
 * on it is the goal chat's next message (so the chat beside the page shows the same draft), sent with the agent picked
 * in it; the goal's agent plans around it.
 */
import { attachables, type Attachables } from "#lib/chat/attachables.ts";
import { chatComposerModel } from "#lib/chat/chat-composer.svelte.ts";
import type { ChatController } from "#lib/chat/chat.svelte.ts";
import { AgentChoiceState, workspaceAgent } from "#lib/chat/agent-choice.svelte.ts";
import { Dictation } from "#lib/chat/dictation.svelte.ts";
import type { GoalDto } from "#lib/state/goals.svelte.ts";
import type { WorkspaceSession } from "#lib/state/workspace.svelte.ts";

export const STEER_PLACEHOLDER = "Steer the goal: tell its agents what to change, or type @ to add context";

export class GoalSteer {
	readonly agent: AgentChoiceState;
	/** The agent picker hangs from the composer's agent button while it is open. */
	pickerAnchor = $state<HTMLElement | null>(null);
	sending = $state(false);
	readonly #dictation: Dictation;
	readonly composer;

	constructor(
		private readonly session: WorkspaceSession,
		private readonly goal: () => GoalDto,
	) {
		this.agent = workspaceAgent(session);
		this.#dictation = new Dictation(() => session.workspace?.orgId ?? null);
		this.composer = chatComposerModel({
			chat: () => this.chat,
			me: () => session.user.id,
			isOwner: () => session.isOwner,
			workspaceId: () => session.workspace!.id,
			room: () => ({ kind: "goal", id: this.goal().id }),
			root: () => ({ scope: "workspace" }),
			blocked: () => !this.chat,
			dictation: () => this.#dictation,
			dictate: (append) => (this.text = append(this.text)),
			toast: (text) => session.toast(text),
		});
	}

	/** The goal's chat, where the steer goes. */
	get chat(): ChatController | null {
		const id = this.goal().chatId;
		return id ? this.session.chats.controller(id, null) : null;
	}

	/** The `+` menu's search: the workspace's docs, canvases, goals and projects, attached as links. */
	get attach(): Attachables {
		const session = this.session;
		return attachables(
			{ kind: "goal", id: this.goal().id },
			{
				docs: session.library?.library.docs ?? [],
				blocks: null,
				canvases: (session.sheets?.canvases ?? []).flatMap((sheet) => (sheet.id ? [{ id: sheet.id, name: sheet.name }] : [])),
				goals: session.goals?.items ?? [],
				projects: session.containers.filter((c) => !c.closedAt).map((c) => ({ id: c.id, title: c.title, links: c.links, repoIds: c.repos.map((repo) => repo.repoId) })),
			},
		);
	}

	get text(): string {
		return this.chat?.draft ?? "";
	}
	set text(value: string) {
		const chat = this.chat;
		if (chat) chat.draft = value;
	}

	/** Reads the agent accounts the picker offers; the returned function stops what it started. */
	start(): () => void {
		void this.agent.load();
		const off = this.agent.accounts.follow();
		return () => {
			off?.();
			this.#dictation.stop();
		};
	}

	/** Sends the draft to the goal's agent, with what it was given and the agent picked. */
	async send(): Promise<void> {
		const chat = this.chat;
		if (this.sending) return;
		if (!chat) return this.session.toast("This goal's chat is gone.", "error");
		if (!chat.draft.trim() && !chat.attachments.length) return;
		this.sending = true;
		try {
			if (await chat.submit({ ...this.agent.choice })) this.session.toast("Told the goal's agent");
		} finally {
			this.sending = false;
		}
	}
}
