/**
 * `chat_message.meta` → versioned meta. The full type (`ChatMessageMeta`) lives with the API's schema and grows with
 * every feature, so this reads it structurally: an object whose list fields are lists and whose `error`, when set, has
 * a `message`. Unknown keys are kept. Callers pass the type they hold: `normalizeChatMeta<ChatMessageMeta>(row.meta)`.
 */
import { NormalizeError, isRecord, unwrap, type V1 } from "./version.ts";

const SHAPE = "chat-meta";

/** Keys that are arrays whenever they are present. */
const LIST_KEYS = [
	"context",
	"monitorIds",
	"statIds",
	"attachments",
	"activity",
	"subagents",
	"questions",
	"actions",
	"feedbackSent",
	"specsCreated",
	"appsSaved",
	"appsSkipped",
	"monitorsCreated",
	"monitorsSkipped",
	"steps",
	"findings",
] as const;

export type ChatMetaV1<T extends object = Record<string, unknown>> = V1<T>;

/** Null reads as `{}`, the column's default. */
export function normalizeChatMeta<T extends object = Record<string, unknown>>(x: unknown): ChatMetaV1<T> {
	const { body } = unwrap(SHAPE, x);
	if (body === null || body === undefined) return { v: 1 } as ChatMetaV1<T>;
	if (!isRecord(body)) throw new NormalizeError(SHAPE, "not an object");
	for (const key of LIST_KEYS) {
		const value = body[key];
		if (value !== undefined && value !== null && !Array.isArray(value)) throw new NormalizeError(SHAPE, `${key} is not a list`);
	}
	const error = body.error;
	if (error !== undefined && error !== null && !(isRecord(error) && typeof error.message === "string")) {
		throw new NormalizeError(SHAPE, "error has no message");
	}
	return { ...body, v: 1 } as ChatMetaV1<T>;
}
