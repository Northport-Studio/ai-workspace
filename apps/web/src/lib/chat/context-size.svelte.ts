/**
 * How big the next message's context is, before it is sent: each chip's tokens and the total against the model's
 * budget, from `POST /v1/workspaces/{ws}/context/preview`. The request is the same `sendContext` a send makes, so
 * the numbers are of what would go; asked again (once the chips settle) whenever the chips or the model change.
 */
import type { ContextPreview, ContextPreviewItem } from "@yard/shared/contract";
import { formatTokens, type FlatRef } from "@yard/shared/entity";
import type { ComposerChip } from "@yard/shared/ui";
import { api } from "#lib/api.ts";
import { sendContext, type SendContext } from "./send-context.ts";

/** A chip and the ref a send gives for it. */
export interface SizedRef {
	chip: string;
	ref: FlatRef;
}

/** The parts of a chat's next message that are given as context, as `send` gives them; each with its chip's id. */
export function chatContextRefs(next: { context: readonly { id: string; label: string; sheetId?: string | null }[]; monitors: readonly { id: string }[]; dropped: readonly { kind: string; id: string; label: string; range?: FlatRef["range"] }[] }): SizedRef[] {
	return [
		...next.context.map((block) => ({ chip: block.id, ref: { kind: "block", id: block.id, label: block.label, ...(block.sheetId !== undefined ? { sheetId: block.sheetId } : {}) } })),
		...next.monitors.map((monitor) => ({ chip: monitor.id, ref: { kind: "monitor", id: monitor.id } })),
		...next.dropped.map((d) => ({ chip: d.id, ref: { kind: d.kind, id: d.id, label: d.label, ...(d.kind === "repo" ? { repoId: d.id } : {}), ...(d.range ? { range: d.range } : {}) } })),
	];
}

/**
 * The preview request of some chips, and which answer key (`context[i]`, `path:<path>`) is whose chip. Each chip is
 * given as a send gives it; two chips of one thing ask once.
 */
export function previewRequest(items: readonly SizedRef[]): { body: SendContext; keyOf: Map<string, string> } {
	const body: SendContext = { context: [], contextPaths: [] };
	const keyOf = new Map<string, string>();
	const seen = new Map<string, string>();
	for (const { chip, ref } of items) {
		const one = sendContext([ref]);
		const entity = one.context[0];
		const path = one.contextPaths[0];
		// The same thing under another label is the same thing.
		const id = entity ? JSON.stringify({ ...entity, label: undefined }) : path !== undefined ? `path:${path}` : null;
		if (id === null) continue;
		let key = seen.get(id);
		if (!key) {
			if (entity) {
				key = `context[${body.context.length}]`;
				body.context.push(entity);
			} else {
				key = `path:${path}`;
				body.contextPaths.push(path!);
			}
			seen.set(id, key);
		}
		keyOf.set(chip, key);
	}
	return { body, keyOf };
}

const WHY: Record<NonNullable<ContextPreviewItem["hidden"]>, string> = { "no access": "you may not open it", missing: "it is gone, or not yours to read", "not context": "it is set not to be context" };

/** What a chip says of its size: "3.2k", with why it says 0 when the agent would get none of it. */
export function chipSize(item: ContextPreviewItem): NonNullable<ComposerChip["size"]> {
	if (item.hidden) return { label: "0", hidden: true, title: `Not given to the agent: ${WHY[item.hidden]}` };
	const fields = item.hiddenFields ? `; ${item.hiddenFields} personal ${item.hiddenFields === 1 ? "field" : "fields"} left out` : "";
	return { label: `${formatTokens(item.tokens)}${item.partial ? "+" : ""}`, title: `About ${item.tokens.toLocaleString("en")} tokens${item.partial ? " or more (some files could not be read now)" : ""}${fields}` };
}

/** Waits this long after the last change before asking: dropping several things asks once. */
const SETTLE_MS = 350;

export class ContextSize {
	#preview = $state.raw<{ answer: ContextPreview; keyOf: Map<string, string> } | null>(null);
	#asked = "";
	#timer: ReturnType<typeof setTimeout> | undefined;

	constructor(private readonly workspaceId: () => string) {}

	/** Sizes these chips for `agent` in `chatId` (the personal fields allowed there count); nothing to ask clears it. */
	request(items: readonly SizedRef[], agent: { provider?: string | null; model?: string | null }, chatId: string | null): void {
		const { body, keyOf } = previewRequest(items);
		const ask = { ...body, ...(agent.provider ? { provider: agent.provider } : {}), ...(agent.model ? { model: agent.model } : {}), ...(chatId ? { chatId } : {}) };
		const signature = JSON.stringify(ask);
		if (signature === this.#asked) return;
		this.#asked = signature;
		clearTimeout(this.#timer);
		if (!body.context.length && !body.contextPaths.length) return void (this.#preview = null);
		const workspaceId = this.workspaceId();
		this.#timer = setTimeout(async () => {
			const { data } = await api.POST("/v1/workspaces/{ws}/context/preview", { params: { path: { ws: workspaceId } }, body: ask }).catch(() => ({ data: undefined }));
			// An answer to what was asked before the chips changed again is not shown.
			if (data && this.#asked === signature) this.#preview = { answer: data, keyOf };
		}, SETTLE_MS);
	}

	/** A chip's size, once it is known. */
	sizeOf(chip: string): ComposerChip["size"] {
		const preview = this.#preview;
		const key = preview?.keyOf.get(chip);
		const item = key ? preview!.answer.items.find((one) => one.key === key) : undefined;
		return item ? chipSize(item) : undefined;
	}

	/** The budget bar's numbers, once known. */
	get budget(): { used: number; limit: number; partial: boolean } | null {
		const answer = this.#preview?.answer;
		return answer ? { used: answer.total, limit: answer.budget, partial: answer.partial } : null;
	}

	stop(): void {
		clearTimeout(this.#timer);
	}
}
