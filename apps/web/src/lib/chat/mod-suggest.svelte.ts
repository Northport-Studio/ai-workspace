/**
 * "This could be a mod" (prototype "mod-suggest"), the system behind `ModSuggestCard.svelte`: whom the mod would be
 * for and whose key it uses, Not now (a week) and Never kept per member by topic on the account
 * (`Preferences.modSuggest`, which the chat's agent is told about), and Make the mod opening Make a mod in place.
 */
import type { Preferences } from "@yard/shared/contract";
import type { ChatAction } from "./chat-actions.svelte.ts";
import { MakeModState, type MakeFor } from "#lib/mods/make-mod-dialog.svelte.ts";

export type ModAction = Extract<ChatAction, { kind: "mod" }>;
type Owner = "org" | "workspace" | "user";

/** Not now hides a topic for this long. */
export const NOT_NOW_MS = 7 * 24 * 60 * 60 * 1000;

export interface ModSuggestHost {
	workspaceId(): string;
	/** The org's name, for "For <org>". */
	orgName(): string | null;
	/** Org admins may make an org mod. */
	canOrg(): boolean;
	/** The member's account settings: read, and changed (saved to the account shortly after). */
	preferences(): Preferences;
	updatePreferences(change: Preferences): void;
	/** Starts the mod's project with its first message (`session.askNewProject`). */
	startChat(text: string, title: string): Promise<unknown>;
	/** Opens the mod's editor once it is made. */
	openMod(id: string): Promise<unknown> | void;
	now?(): number;
}

/** The topic a card's Never and Not now are kept for: the one the agent named, else the mod's name. Lowercase. */
export function topicOf(action: Pick<ModAction, "name" | "topic">): string {
	return (action.topic ?? action.name).trim().toLowerCase().slice(0, 40);
}

/** "3rd time this week"; null for the first time or none said. */
export function countText(count: number | undefined): string | null {
	if (!count || count < 2) return null;
	const tens = count % 100;
	const suffix = tens >= 11 && tens <= 13 ? "th" : ({ 1: "st", 2: "nd", 3: "rd" } as Record<number, string>)[count % 10] ?? "th";
	return `${count}${suffix} time this week`;
}

const whose = (owner: Owner): string => (owner === "org" ? "the org's" : owner === "workspace" ? "the workspace's" : "yours");

/** The card's who-and-key line: who gets it ("Northport Studio") and the rest ("the Stripe key stays the org's, nobody sees it"). */
export function forLine(action: Pick<ModAction, "for" | "key">, orgName: string | null): { who: string; rest: string | null } {
	const owner: Owner = action.for ?? "workspace";
	const who = owner === "org" ? (orgName ?? "the org") : owner === "workspace" ? "this workspace" : "you only";
	const rest = action.key ? `the ${action.key.name} stays ${whose(action.key.owner)}, nobody sees it` : null;
	return { who, rest };
}

export class ModSuggestions {
	/** The Make a mod dialog, open in place over the chat. */
	making = $state<MakeModState | null>(null);
	/** The card it was opened from (its action key): only that card's message draws the dialog. */
	from = $state<string | null>(null);

	constructor(private readonly host: ModSuggestHost) {}

	get canOrg(): boolean {
		return this.host.canOrg();
	}

	#prefs(): NonNullable<Preferences["modSuggest"]> {
		return this.host.preferences().modSuggest ?? {};
	}

	/** The member said Never to this topic, or Not now within the last week. */
	hidden(action: Pick<ModAction, "name" | "topic">): boolean {
		const topic = topicOf(action);
		const prefs = this.#prefs();
		if (prefs.never?.includes(topic)) return true;
		const until = prefs.later?.[topic];
		return !!until && Date.parse(until) > this.#now();
	}

	notNow(action: Pick<ModAction, "name" | "topic">): void {
		const now = this.#now();
		// Ended ones are dropped as a new one is kept.
		const later = Object.fromEntries(Object.entries(this.#prefs().later ?? {}).filter(([, until]) => Date.parse(until) > now));
		later[topicOf(action)] = new Date(now + NOT_NOW_MS).toISOString();
		this.host.updatePreferences({ modSuggest: { later } });
	}

	never(action: Pick<ModAction, "name" | "topic">): void {
		const topic = topicOf(action);
		const never = this.#prefs().never ?? [];
		if (!never.includes(topic)) this.host.updatePreferences({ modSuggest: { never: [...never, topic].slice(-200) } });
	}

	/** Make the mod (for whom the card says) or Just for me: the Make a mod dialog, filled in, over the chat. */
	make(action: ModAction, forWhom: MakeFor, from: string | null = null): void {
		const model = new MakeModState(
			{
				workspaceId: this.host.workspaceId(),
				startChat: (text, title) => this.host.startChat(text, title),
				open: (id) => this.host.openMod(id),
			},
			action.what,
		);
		model.name = action.name;
		model.forWhom = forWhom === "org" && !this.host.canOrg() ? "workspace" : forWhom;
		this.making = model;
		this.from = from;
	}

	close(): void {
		this.making = null;
		this.from = null;
	}

	#now(): number {
		return this.host.now?.() ?? Date.now();
	}
}
