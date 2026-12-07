/**
 * Personal data of a thing dropped in a chat (its `PersonalData` component): the fields the AI does not read until
 * someone allows them, everywhere (`allowed`) or in one chat (`allowedIn`). A member may also say Never (`never`):
 * their chats never read them and they are not asked again. The chip of such a thing says how many are hidden;
 * choosing it opens the popover with the three choices: Ask each time, This chat, Never.
 */
import type { PersonalChoice } from "@yard/shared/ui";
import { api, unwrap } from "#lib/api.ts";

export interface PersonalDataValue {
	fields: string[];
	allowed?: string[];
	allowedIn?: { chat: string; fields: string[] }[];
	never?: string[];
}

/** The fields still hidden from `chat`; all of them for a member who chose Never. */
export function hiddenIn(data: PersonalDataValue | null | undefined, chat: string | null, member?: string | null): string[] {
	if (!data) return [];
	if (member && data.never?.includes(member)) return [...data.fields];
	const allowed = new Set([...(data.allowed ?? []), ...(chat ? (data.allowedIn ?? []).filter((one) => one.chat === chat).flatMap((one) => one.fields) : [])]);
	return data.fields.filter((field) => !allowed.has(field));
}

/** What `member` chose for the thing in `chat`: Never, allowed in this chat, or (the default) ask each time. */
export function choiceOf(data: PersonalDataValue | null | undefined, chat: string | null, member: string): PersonalChoice {
	if (!data) return "ask";
	if (data.never?.includes(member)) return "never";
	return chat && (data.allowedIn ?? []).some((one) => one.chat === chat && one.fields.length) ? "chat" : "ask";
}

/**
 * The component after `member` chose `choice` in `chat`. This chat: every field allowed there, and Never taken back.
 * Ask each time and Never: this chat's allowance taken back (so the agent stops reading them here), and the member
 * taken off or put on `never`. Other chats and other members stay as they were.
 */
export function choosing(data: PersonalDataValue, chat: string, member: string, choice: PersonalChoice): PersonalDataValue {
	const others = (data.allowedIn ?? []).filter((one) => one.chat !== chat);
	const never = (data.never ?? []).filter((one) => one !== member);
	return {
		fields: data.fields,
		allowed: data.allowed ?? [],
		allowedIn: choice === "chat" ? [...others, { chat, fields: [...data.fields] }] : others,
		never: choice === "never" ? [...never, member] : never,
	};
}

/** The component with every field allowed in `chat`, the other chats' as they were. */
export function allowingIn(data: PersonalDataValue, chat: string): PersonalDataValue {
	const others = (data.allowedIn ?? []).filter((one) => one.chat !== chat);
	return { ...data, allowed: data.allowed ?? [], allowedIn: [...others, { chat, fields: [...data.fields] }] };
}

const personalOf = (entity: { components: Record<string, { data?: unknown }> }): PersonalDataValue | null => (entity.components.PersonalData?.data as PersonalDataValue | undefined) ?? null;

const getEntity = (ws: string, key: string) => unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws, entity: key } } }));

/** A thing's personal fields as `member` sees them in `chat`: how many, which are hidden, and what they chose. */
export interface PersonalState {
	fields: string[];
	hidden: number;
	choice: PersonalChoice;
}

/** The personal state of a store entity (`kind:id`); null when it has none or cannot be read. */
export async function personalState(ws: string, key: string, chat: string | null, member: string): Promise<PersonalState | null> {
	try {
		const data = personalOf(await getEntity(ws, key));
		if (!data?.fields.length) return null;
		return { fields: data.fields, hidden: hiddenIn(data, chat, member).length, choice: choiceOf(data, chat, member) };
	} catch {
		return null;
	}
}


/** Saves what `member` chose for the entity's personal fields in `chat`. The new state, or null when it could not be saved. */
export async function choosePersonal(ws: string, key: string, chat: string, member: string, choice: PersonalChoice): Promise<PersonalState | null> {
	try {
		const data = personalOf(await getEntity(ws, key));
		if (!data) return { fields: [], hidden: 0, choice };
		const next = choosing(data, chat, member, choice);
		await unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws, entity: key, type: "PersonalData" } }, body: { data: next } }));
		return { fields: next.fields, hidden: hiddenIn(next, chat, member).length, choice };
	} catch {
		return null;
	}
}


/** The feedback draft "Report a leak" opens with: what leaked, where, for the people who build Yard. */
export function leakReport(label: string, chat: string | null): { kind: "bug"; title: string; body: string } {
	return {
		kind: "bug",
		title: `Personal data reached the AI: ${label}`.slice(0, 140),
		body: [`Personal data of "${label}" reached the agent${chat ? ` in chat ${chat}` : ""} although it should have been hidden.`, "", "What leaked (which field or value, and where it showed):", ""].join("\n"),
	};
}
