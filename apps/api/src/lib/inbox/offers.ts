/**
 * Inline actions a thread's source offers (plan W, W27): approve a diff, answer an agent's question, confirm a
 * proposal, retry a run. The source registers what doing it means (`registerOfferHandler`); the inbox records who
 * did it and when, so an offer is done once, and the thread settles when nothing is left to do.
 */
import { RequestError } from "@yard/shared";
import { eq } from "drizzle-orm";
import type { InboxOfferRow } from "../../db/schema/inbox.ts";
import { inboxThread } from "../../db/schema/index.ts";
import { announceThread, type InboxDeps } from "./deliver.ts";
import type { ThreadRow } from "./query.ts";

export type OfferHandler = (ctx: { deps: InboxDeps; thread: ThreadRow; offer: InboxOfferRow; userId: string; answer?: string }) => Promise<string | null | void>;

const handlers = new Map<string, OfferHandler>();

/**
 * A source says what one of its offers does. The last registration wins (tests replace them). With `refPrefix`
 * (`remote_run`), the handler only takes offers whose `ref` starts with `remote_run:`; it is tried before the kind's.
 */
export function registerOfferHandler(kind: InboxOfferRow["kind"], handler: OfferHandler, refPrefix?: string): void {
	handlers.set(refPrefix ? `${kind}:${refPrefix}` : kind, handler);
}

const handlerOf = (offer: InboxOfferRow): OfferHandler | undefined => {
	const prefix = offer.ref?.includes(":") ? offer.ref.slice(0, offer.ref.indexOf(":")) : null;
	return (prefix ? handlers.get(`${offer.kind}:${prefix}`) : undefined) ?? handlers.get(offer.kind);
};

export async function takeOffer(deps: InboxDeps, thread: ThreadRow, offerId: string, userId: string, answer?: string, now = new Date()): Promise<{ thread: ThreadRow; offer: InboxOfferRow }> {
	const offer = thread.offers.find((o) => o.id === offerId);
	if (!offer) throw new RequestError(404, "offer_not_found", "That action is not offered here.");
	if (offer.doneAt) throw new RequestError(409, "offer_done", "Someone already did this.");
	if (offer.kind === "answer" && offer.options?.length && (!answer || !offer.options.includes(answer))) throw new RequestError(400, "invalid_answer", `Answer one of: ${offer.options.join(", ")}.`);
	if (offer.kind === "answer" && !answer) throw new RequestError(400, "answer_required", "Write an answer.");
	const handler = handlerOf(offer);
	// An offer nobody handles (its source is not on this instance yet) is recorded as done, without effect.
	const result = handler ? await handler({ deps, thread, offer, userId, answer }) : null;
	const done: InboxOfferRow = { ...offer, doneAt: now.toISOString(), doneBy: userId, result: (result ?? answer ?? null) || null };
	const offers = thread.offers.map((o) => (o.id === offerId ? done : o));
	const settled = offers.every((o) => o.doneAt || o.kind === "open");
	const [next] = await deps.db
		.update(inboxThread)
		.set({ offers, updatedAt: now, lastActivityAt: now, ...(settled && !thread.settledAt && { settledAt: now }) })
		.where(eq(inboxThread.id, thread.id))
		.returning();
	await announceThread(deps, next!);
	return { thread: next!, offer: done };
}
