/*
 * The monitor cards under an agent's reply (`monitor` chat actions): a flow, a cron monitor or an environment the
 * agent proposes. Nothing exists until the person presses Create; what was created or skipped comes back on the
 * message (`monitorsCreated`, `monitorsSkipped`), so a card says so after a reload and for everyone watching.
 */
import type { ChatActionButton, ChatActionItem } from "./ActionCard.svelte";
import { api, unwrap } from "#lib/api.ts";
import { errorText } from "#lib/format/nav.ts";
import type { ChatMessageDto } from "./chat.svelte.ts";

export type MonitorAction = Extract<ChatMessageDto["actions"][number], { kind: "monitor" }>;
type Created = ChatMessageDto["monitorsCreated"][number];

export interface MonitorProposalsHost {
	/** Where the workspace's Monitors view is (`/<org>/w/<workspace>/monitors`). */
	monitorsBase(): string;
	open(href: string): void;
}

const keyOf = (messageId: string, index: number) => `${messageId}:${index}`;
const LABEL: Record<MonitorAction["monitor"], string> = { flow: "Flow", cron: "Cron monitor", environment: "Environment" };

export class MonitorProposals {
	/** The card being created or skipped. */
	busy = $state<string | null>(null);
	errors = $state.raw<Record<string, string>>({});
	/** Created from this tab, before the message comes back with it. */
	local = $state.raw<Record<string, Created>>({});
	skippedHere = $state.raw<Record<string, true>>({});

	constructor(private readonly host: MonitorProposalsHost) {}

	created(message: ChatMessageDto, index: number): Created | null {
		return message.monitorsCreated.find((m) => m.index === index) ?? this.local[keyOf(message.id, index)] ?? null;
	}

	skipped(message: ChatMessageDto, index: number): boolean {
		return message.monitorsSkipped.includes(index) || !!this.skippedHere[keyOf(message.id, index)];
	}

	eyebrow(action: MonitorAction, done: Created | null, skipped: boolean): string {
		return done ? `${LABEL[action.monitor]} created` : skipped ? `${LABEL[action.monitor]} skipped` : `Create a ${LABEL[action.monitor].toLowerCase()}`;
	}

	/** One line on what the monitor does: its schedule and environment, or its variables. */
	text(action: MonitorAction): string {
		const lines: string[] = [];
		if (action.why) lines.push(action.why);
		if (action.monitor === "flow") lines.push([action.schedule ? `Runs every ${action.schedule}` : "Runs on demand", action.environment ? `with ${action.environment}` : ""].filter(Boolean).join(" "));
		if (action.monitor === "cron") lines.push(`Expects a ping on ${action.schedule ?? "its schedule"}${action.graceSeconds ? `, ${Math.round(action.graceSeconds / 60)} min of grace` : ""}`);
		if (action.monitor === "environment" && action.secrets?.length) lines.push(`Set after creating: ${action.secrets.join(", ")} (secret)`);
		return lines.join("\n");
	}

	/** The steps of a flow, or the variables of an environment, as labels. */
	items(action: MonitorAction): ChatActionItem[] {
		if (action.monitor === "flow") return (action.steps ?? []).map((s, i) => ({ id: `${i}`, label: `${s.method} ${s.url}` }));
		if (action.monitor === "environment") return (action.variables ?? []).map((v) => ({ id: v.name, label: `${v.name}=${v.value}` }));
		return [];
	}

	buttons(message: ChatMessageDto, index: number, canAct: boolean): ChatActionButton[] {
		const done = this.created(message, index);
		if (done) return [{ id: "open", label: "Open", primary: true }];
		if (!canAct || this.skipped(message, index)) return [];
		return [
			{ id: "create", label: "Create", primary: true },
			{ id: "skip", label: "Skip" },
		];
	}

	href(created: Created): string {
		const base = this.host.monitorsBase();
		if (created.monitor === "flow") return `${base}/flows/${created.id}`;
		if (created.monitor === "cron") return `${base}/cron/${created.id}`;
		return `${base}?section=environments`;
	}

	async act(message: ChatMessageDto, index: number, id: string): Promise<void> {
		const key = keyOf(message.id, index);
		const done = this.created(message, index);
		if (id === "open" && done) return this.host.open(this.href(done));
		this.busy = key;
		this.setError(key, null);
		const path = { id: message.chatId, messageId: message.id, index };
		try {
			if (id === "create") {
				const answer = await unwrap(api.POST("/v1/chats/{id}/messages/{messageId}/monitors/{index}", { params: { path }, body: {} }));
				this.local = { ...this.local, [key]: answer.message.monitorsCreated.find((m) => m.index === index)! };
			} else if (id === "skip") {
				await unwrap(api.POST("/v1/chats/{id}/messages/{messageId}/monitors/{index}/skip", { params: { path } }));
				this.skippedHere = { ...this.skippedHere, [key]: true };
			}
		} catch (err) {
			this.setError(key, errorText(err));
		} finally {
			this.busy = null;
		}
	}

	error(message: ChatMessageDto, index: number): string | null {
		return this.errors[keyOf(message.id, index)] ?? null;
	}

	private setError(key: string, error: string | null): void {
		const next = { ...this.errors };
		if (error) next[key] = error;
		else delete next[key];
		this.errors = next;
	}
}
