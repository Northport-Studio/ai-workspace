/** An insight board's page: its cards, asking it a question, refreshing it, and changing or removing a card. */
import type { InsightBoard, InsightCard, InsightViz } from "@yard/shared/contract";
import { api, unwrap } from "#lib/api.ts";
import type { WorkspaceMonitors } from "./store.svelte.ts";

/** Why "Ask" did not give a card, in words. */
function askError(err: unknown): string {
	const code = (err as { code?: string }).code;
	if (code === "agent_required" || code === "agent_unsupported") return "Asking needs your own Claude Code account: sign in to it under Account settings, Agents.";
	if (code === "insight_sql_refused") return "The query the agent wrote was refused: only one read-only SELECT may run. Ask it differently.";
	if (code === "insight_unparseable" || code === "insight_refused") return "The agent's answer could not be used. Ask it differently.";
	return (err as Error).message || "The question could not be answered.";
}

export class InsightBoardState {
	question = $state("");
	asking = $state(false);
	askError = $state<string | null>(null);
	refreshing = $state(false);
	/** The card the last question made: marked as new. */
	fresh = $state<string | null>(null);
	#stop: () => void;

	constructor(
		readonly store: WorkspaceMonitors,
		readonly id: string,
		private readonly toast: (text: string, tone?: "error") => void,
	) {
		this.#stop = store.useBoard(id);
	}

	destroy(): void {
		this.#stop();
	}

	get board(): InsightBoard | null | undefined {
		return this.store.boardDetails.get(this.id);
	}

	async ask(): Promise<void> {
		const question = this.question.trim();
		if (question.length < 3 || this.asking) return;
		this.asking = true;
		this.askError = null;
		try {
			const card = (await unwrap(api.POST("/v1/insights/boards/{id}/ask", { params: { path: { id: this.id } }, body: { question } }))) as InsightCard;
			this.fresh = card.id;
			this.question = "";
			const board = this.board;
			if (board) this.store.boardDetails.set(this.id, { ...board, cards: [...board.cards.filter((c) => c.id !== card.id), card] });
		} catch (err) {
			this.askError = askError(err);
		} finally {
			this.asking = false;
		}
	}

	async refresh(): Promise<void> {
		this.refreshing = true;
		try {
			this.store.boardDetails.set(this.id, (await unwrap(api.POST("/v1/insights/boards/{id}/refresh", { params: { path: { id: this.id } } }))) as InsightBoard);
		} catch (err) {
			this.toast(`The board could not be refreshed: ${(err as Error).message}`, "error");
		} finally {
			this.refreshing = false;
		}
	}

	async setViz(card: InsightCard, viz: InsightViz): Promise<void> {
		await this.#patchCard(card, { viz });
	}

	async move(card: InsightCard, by: -1 | 1): Promise<void> {
		await this.#patchCard(card, { position: Math.max(0, card.position + by) });
		await this.store.loadBoard(this.id);
	}

	async #patchCard(card: InsightCard, body: { viz?: InsightViz; position?: number; title?: string }): Promise<void> {
		try {
			const next = (await unwrap(api.PATCH("/v1/insights/cards/{id}", { params: { path: { id: card.id } }, body }))) as InsightCard;
			const board = this.board;
			if (board) this.store.boardDetails.set(this.id, { ...board, cards: board.cards.map((c) => (c.id === card.id ? next : c)) });
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async removeCard(card: InsightCard): Promise<void> {
		try {
			await unwrap(api.DELETE("/v1/insights/cards/{id}", { params: { path: { id: card.id } } }));
			const board = this.board;
			if (board) this.store.boardDetails.set(this.id, { ...board, cards: board.cards.filter((c) => c.id !== card.id) });
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async setRefresh(minutes: number | null): Promise<void> {
		try {
			await unwrap(api.PATCH("/v1/insights/boards/{id}", { params: { path: { id: this.id } }, body: { refreshMinutes: minutes } }));
			await this.store.loadBoard(this.id);
		} catch (err) {
			this.toast((err as Error).message, "error");
		}
	}

	async remove(): Promise<boolean> {
		try {
			await this.store.deleteBoard(this.id);
			return true;
		} catch (err) {
			this.toast((err as Error).message, "error");
			return false;
		}
	}
}
