import type { AgentEvent, AgentTodo } from "../contract/agent-events.ts";
import type { ChatAction, ChatActivity, ChatDelta } from "../contract/agent.ts";
import { redact } from "../redact.ts";
import { parseChatActions } from "./actions.ts";
import { type ChatQuestion, parseChatQuestions } from "./questions.ts";

/** Steps one turn keeps. */
export const MAX_ACTIVITY = 300;
/** Characters of tool input and output one turn keeps, in all; past it, steps are kept without them. */
export const MAX_TOOL_TEXT = 200_000;

/** What an agent's reply is, once its turn ends. */
export interface TurnReply {
	text: string;
	activity: ChatActivity[];
	questions: ChatQuestion[];
	actions: ChatAction[];
}

/**
 * The content of one turn as it streams: the reply's text, its steps and its plan. The API keeps one for a turn of an
 * ordinary workspace; a private runner keeps it instead (docs/security.md → Private mode), so the same events make the
 * same reply wherever it is kept. `apply` takes an agent event and answers with what browsers are sent (`chat.delta`),
 * or null when the event is not content.
 */
export class TurnTranscript {
	/** Finished blocks of the reply, and the block being written. */
	blocks: string[] = [];
	partial = "";
	/** Everything published so far, exactly as a browser accumulating deltas has it. */
	text = "";
	activity: ChatActivity[] = [];
	/** Characters of tool input and output kept so far, against `MAX_TOOL_TEXT`. */
	toolText = 0;
	todos: AgentTodo[] = [];

	constructor(readonly ids: { chatId: string; turnId: string }) {}

	apply(event: AgentEvent): ChatDelta[] | null {
		const ids = this.ids;
		switch (event.type) {
			case "text.delta": {
				const out: ChatDelta[] = [];
				// A new block of the reply starts on its own paragraph.
				if (!this.partial && this.blocks.length) out.push(this.append("\n\n"));
				this.partial += event.text;
				out.push(this.append(event.text));
				return out;
			}
			case "message": {
				const out: ChatDelta[] = [];
				// When the block was streamed, its text is already out; the finished block is the authoritative copy.
				if (!this.partial) out.push(this.append(`${this.blocks.length ? "\n\n" : ""}${event.text}`));
				this.blocks.push(event.text);
				this.partial = "";
				return out;
			}
			case "tool": {
				// What the step is opened to show, while the turn has room for it.
				const kept = (text: string | undefined) => {
					if (!text || this.toolText + text.length > MAX_TOOL_TEXT) return undefined;
					this.toolText += text.length;
					return text;
				};
				let entry = this.activity.find((a) => a.id === event.id);
				if (!entry) {
					if (this.activity.length >= MAX_ACTIVITY) return [];
					entry = { id: event.id, kind: event.kind, label: event.label, detail: event.detail, done: false };
					const input = kept(event.input);
					if (input) entry.input = input;
					this.activity.push(entry);
				}
				if (event.phase === "end") {
					Object.assign(entry, { done: true, ok: event.ok ?? true, label: event.label || entry.label });
					const output = kept(event.output);
					if (output) entry.output = output;
				}
				return [{ ...ids, kind: "tool", activity: entry }];
			}
			case "todos":
				this.todos = event.items;
				return [{ ...ids, kind: "todos", todos: event.items }];
			default:
				return null;
		}
	}

	/** The step an event changed (after `apply`), for whoever follows a project's live activity. */
	step(id: string): ChatActivity | undefined {
		return this.activity.find((a) => a.id === id);
	}

	private append(text: string): ChatDelta {
		this.text += text;
		return { ...this.ids, kind: "text", text };
	}

	/** The reply as it is kept: credentials redacted, unfinished steps marked failed, questions and actions read from it. */
	reply(cancelled: boolean): TurnReply {
		if (this.partial) this.blocks.push(this.partial);
		this.partial = "";
		const text = redact(this.blocks.join("\n\n")).trim();
		for (const a of this.activity) if (!a.done) Object.assign(a, { done: true, ok: false });
		return { text, activity: this.activity, questions: cancelled ? [] : parseChatQuestions(text), actions: cancelled ? [] : parseChatActions(text) };
	}
}
