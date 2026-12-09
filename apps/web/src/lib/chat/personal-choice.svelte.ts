/**
 * The personal-data popover of a chat's composer: which dropped thing it is open for, what the member chose there,
 * and saving a new choice (Ask each time, This chat, Never) on the thing's `PersonalData`. Replaces the old
 * `confirm()` that allowed the fields for one chat only.
 */
import type { PersonalChoice } from "@yard/shared/ui";
import { feedback } from "#lib/feedback/feedback.svelte.ts";
import { choosePersonal, leakReport, personalState, type PersonalState } from "./personal-context.ts";

export interface PersonalChoiceOptions {
	workspaceId: () => string;
	me: () => string;
	toast: (text: string) => void;
}

export class PersonalChoices {
	/** Per dropped entity key: its fields, how many are hidden in this chat, and the member's choice. */
	known = $state.raw<Record<string, PersonalState>>({});
	/** The entity the popover is open for, and the chip it hangs from. */
	open = $state.raw<{ key: string; label: string; chat: string | null; anchor: HTMLElement | null } | null>(null);
	busy = $state(false);

	constructor(private readonly options: PersonalChoiceOptions) {}

	/** Reads a dropped entity's personal fields; the hidden count, or 0 when it has none. */
	async load(key: string, chat: string | null): Promise<number> {
		const state = await personalState(this.options.workspaceId(), key, chat, this.options.me());
		if (!state) return 0;
		this.known = { ...this.known, [key]: state };
		return state.hidden;
	}

	/** The chip's word: "2 personal hidden ·", or "Personal allowed ·" once this chat may read them. */
	chipKind(key: string, hidden: number | undefined): string | null {
		const state = this.known[key];
		if (state?.choice === "chat" && state.hidden === 0) return "Personal allowed ·";
		const count = state?.hidden ?? hidden ?? 0;
		return count ? `${count} personal hidden ·` : null;
	}

	show(key: string, label: string, chat: string | null, anchor: HTMLElement | null): void {
		this.open = { key, label, chat, anchor };
	}

	close(): void {
		this.open = null;
	}

	/** Saves `choice` for the open thing. This chat needs the chat to exist; the others are saved per member. */
	async choose(choice: PersonalChoice): Promise<PersonalState | null> {
		const open = this.open;
		if (!open || this.busy) return null;
		if (!open.chat) {
			this.options.toast("Send a message first: personal data choices are saved for a chat that exists.");
			return null;
		}
		this.busy = true;
		try {
			const state = await choosePersonal(this.options.workspaceId(), open.key, open.chat, this.options.me(), choice);
			if (!state) {
				this.options.toast("Couldn't save that: you may not be able to change this thing.");
				return null;
			}
			this.known = { ...this.known, [open.key]: state };
			return state;
		} finally {
			this.busy = false;
		}
	}

	/** "Report a leak": the feedback dialog, filled in with what leaked and where. */
	report(): void {
		const open = this.open;
		if (!open) return;
		this.close();
		feedback.show({ workspaceId: this.options.workspaceId() });
		feedback.change(leakReport(open.label, open.chat));
	}

	/** What `PersonalDataPopover` takes while it is open; null when closed. */
	get props() {
		const open = this.open;
		if (!open) return null;
		const state = this.known[open.key];
		return {
			anchor: open.anchor,
			label: open.label,
			fields: state?.fields ?? [],
			choice: state?.choice ?? ("ask" as PersonalChoice),
			busy: this.busy,
			unavailable: open.chat ? {} : { chat: "Send a message first: this chat does not exist yet" },
			onchoose: (choice: PersonalChoice) => void this.choose(choice),
			onreport: () => this.report(),
			onclose: () => this.close(),
		};
	}
}
