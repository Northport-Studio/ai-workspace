import type { TestUser } from "./harness.ts";

/** The doc the tests' plain chats are started from: the workspace has no chat of its own, so a test that only needs a chat in its box uses a doc's. */
const TEST_DOC = "doc_testchats01";
const made = new WeakMap<TestUser, Map<string, Promise<string>>>();

/** Where that person's chat on that doc is read (`GET`), made the first time it is asked for. */
export const plainChatPath = async (who: TestUser, wsId: string): Promise<string> => {
	let mine = made.get(who);
	if (!mine) made.set(who, (mine = new Map()));
	let id = mine.get(wsId);
	if (!id) {
		id = who.post(`/v1/workspaces/${wsId}/chats`, { docId: TEST_DOC }).then(async (res) => ((await res.json()) as { id: string }).id);
		mine.set(wsId, id);
	}
	return `/v1/chats/${await id}`;
};
