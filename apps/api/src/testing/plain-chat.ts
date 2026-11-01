import type { TestUser } from "./harness.ts";

const canvases = new Map<string, Promise<string>>();

/** A canvas of the workspace for tests that only need a chat in its box: the workspace has no chat of its own. */
export function testCanvas(who: TestUser, wsId: string): Promise<string> {
	let made = canvases.get(wsId);
	if (!made) {
		made = who.post(`/v1/workspaces/${wsId}/sheets`, { name: "Chats" }).then(async (res) => ((await res.json()) as { id: string }).id);
		canvases.set(wsId, made);
	}
	return made;
}

/** Where that person's chat on that canvas is read (`GET`), made when they have none. */
export const plainChatPath = async (who: TestUser, wsId: string): Promise<string> => `/v1/workspaces/${wsId}/chat?canvas=${await testCanvas(who, wsId)}`;
