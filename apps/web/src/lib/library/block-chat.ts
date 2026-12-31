/** A block's own chat (a prototype's). */
import { api, unwrap } from "#lib/api.ts";

/** The id of a block's own chat: the API answers the same chat every time, made on the first ask. */
export async function blockChatId(ws: string, blockId: string, sheetId: string | null, title: string): Promise<string> {
	return (await unwrap(api.POST("/v1/workspaces/{ws}/block-chats", { params: { path: { ws } }, body: { blockId, sheetId, title: title.slice(0, 200) } }))).id;
}
