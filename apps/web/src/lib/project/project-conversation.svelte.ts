/**
 * A project's Chat view and its approval rules, as systems: the project's one conversation everyone writes in, the
 * summaries people shared of their agent sessions (with my own to share, edit or stop sharing), and the owner's
 * standing approval rules (`ProjectConversation.svelte`, `ProjectApprovals.svelte` draw them).
 */
import type { ApprovalRuleDto, ChatSummaryDto, ConversationDto } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";

export class ProjectTalk {
	conversation = $state.raw<ConversationDto | null>(null);
	failed = $state<string | null>(null);
	summaries = $state.raw<ChatSummaryDto[]>([]);
	/** The Share a summary dialog: what it will share, while a draft is written or the share goes. */
	sharing = $state<{ text: string; busy: boolean; error: string | null } | null>(null);

	constructor(readonly containerId: string) {}

	load(): void {
		void unwrap(api.GET("/v1/containers/{id}/conversation", { params: { path: { id: this.containerId } } }))
			.then((conv) => (this.conversation = conv))
			.catch((err) => (this.failed = errorText(err)));
		void this.loadSummaries();
	}

	async loadSummaries(): Promise<void> {
		this.summaries = await unwrap(api.GET("/v1/containers/{id}/summaries", { params: { path: { id: this.containerId } } })).catch(() => this.summaries);
	}

	get mine(): ChatSummaryDto | null {
		return this.summaries.find((s) => s.mine) ?? null;
	}

	/** Opens the dialog on my shared summary, or on a draft my agent writes of my session (`chatId`). */
	async openShare(chatId: string): Promise<void> {
		const mine = this.mine;
		this.sharing = { text: mine?.summary ?? "", busy: !mine, error: null };
		if (mine) return;
		try {
			const draft = await unwrap(api.POST("/v1/chats/{id}/summary/draft", { params: { path: { id: chatId } } }));
			if (this.sharing) this.sharing = { ...this.sharing, text: draft.summary, busy: false };
		} catch (err) {
			if (this.sharing) this.sharing = { ...this.sharing, busy: false, error: errorText(err) };
		}
	}

	async share(chatId: string): Promise<void> {
		if (!this.sharing) return;
		this.sharing = { ...this.sharing, busy: true, error: null };
		try {
			await unwrap(api.PUT("/v1/chats/{id}/summary", { params: { path: { id: chatId } }, body: { summary: this.sharing.text.trim() } }));
			this.sharing = null;
			await this.loadSummaries();
		} catch (err) {
			if (this.sharing) this.sharing = { ...this.sharing, busy: false, error: errorText(err) };
		}
	}

	async unshare(summary: ChatSummaryDto): Promise<void> {
		await unwrap(api.DELETE("/v1/chats/{id}/summary", { params: { path: { id: summary.chatId } } })).catch(() => {});
		await this.loadSummaries();
	}
}

/** My standing approval rules on a project I own: whose suggested changes go through without asking. */
export class ApprovalRules {
	rules = $state.raw<ApprovalRuleDto[]>([]);
	error = $state<string | null>(null);

	constructor(readonly containerId: string) {}

	load(): void {
		void unwrap(api.GET("/v1/containers/{id}/approval-rules", { params: { path: { id: this.containerId } } }))
			.then((list) => (this.rules = list))
			.catch((err) => (this.error = errorText(err)));
	}

	async remove(rule: ApprovalRuleDto): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/approval-rules/{id}", { params: { path: { id: rule.id } } }));
			this.rules = this.rules.filter((r) => r.id !== rule.id);
		} catch (err) {
			this.error = errorText(err);
		}
	}
}
