/**
 * Personal data of a thing dropped in a chat (its `PersonalData` component): the fields the AI does not read until
 * someone allows them, everywhere (`allowed`) or in one chat (`allowedIn`). The chip of such a thing says how many are
 * hidden; choosing it allows them for that chat only.
 */
import { api, unwrap } from "#lib/api.ts";

export interface PersonalDataValue {
	fields: string[];
	allowed?: string[];
	allowedIn?: { chat: string; fields: string[] }[];
}

/** The fields still hidden from `chat`. */
export function hiddenIn(data: PersonalDataValue | null | undefined, chat: string | null): string[] {
	if (!data) return [];
	const allowed = new Set([...(data.allowed ?? []), ...(chat ? (data.allowedIn ?? []).filter((one) => one.chat === chat).flatMap((one) => one.fields) : [])]);
	return data.fields.filter((field) => !allowed.has(field));
}

/** The component with every field allowed in `chat`, the other chats' as they were. */
export function allowingIn(data: PersonalDataValue, chat: string): PersonalDataValue {
	const others = (data.allowedIn ?? []).filter((one) => one.chat !== chat);
	return { fields: data.fields, allowed: data.allowed ?? [], allowedIn: [...others, { chat, fields: [...data.fields] }] };
}

const personalOf = (entity: { components: Record<string, { data?: unknown }> }): PersonalDataValue | null => (entity.components.PersonalData?.data as PersonalDataValue | undefined) ?? null;

/** How many fields of a store entity (`kind:id`) `chat` does not read; 0 when it cannot be read. */
export async function hiddenCount(ws: string, key: string, chat: string | null): Promise<number> {
	try {
		const entity = await unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws, entity: key } } }));
		return hiddenIn(personalOf(entity), chat).length;
	} catch {
		return 0;
	}
}

/** Lets `chat` read the entity's personal fields. False when it could not be saved. */
export async function allowInChat(ws: string, key: string, chat: string): Promise<boolean> {
	try {
		const entity = await unwrap(api.GET("/v1/workspaces/{ws}/entities/{entity}", { params: { path: { ws, entity: key } } }));
		const data = personalOf(entity);
		if (!data) return true;
		await unwrap(api.PATCH("/v1/workspaces/{ws}/entities/{entity}/components/{type}", { params: { path: { ws, entity: key, type: "PersonalData" } }, body: { data: allowingIn(data, chat) } }));
		return true;
	} catch {
		return false;
	}
}
